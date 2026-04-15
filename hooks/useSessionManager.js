// hooks/useSessionManager.js
import { useRef, useEffect, useCallback } from "react";
import useCrypto from "./useCrypto";
import {
  hkdf,
  aesGcmEncrypt,
  aesGcmDecrypt,
  uint8ArrayToB64,
  b64ToUint8Array,
  stringToU8,
  u8ToString,
} from "../lib/crypto-utils";

function u8ToHexPrefix(u8, len = 8) {
  if (!u8) return "<null>";
  const arr = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8 || []);
  const slice = arr.slice(0, Math.min(len, arr.length));
  return Array.from(slice).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function getAuthHeader() {
  if (typeof window === "undefined") return {};
  const token = sessionStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function useSessionManager({ username }) {
  const { isReady, createSession, decryptSession } = useCrypto(username, "");
  const cacheRef = useRef(new Map()); // key: `${sessionId}:${keyVersion}` -> Uint8Array masterKey
  const currentVersions = useRef(new Map()); // key: sessionId -> active keyVersion
  const rotationTimers = useRef(new Map());

  const getCurrentKeyVersion = (sessionId) => {
    return currentVersions.current.get(sessionId) || 1;
  };

  const uploadSession = async ({ sessionId, participants, encMap, keyVersion = 1, isRotation = false }) => {
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeader(),
        },
        body: JSON.stringify({ sessionId, participants, enc: encMap, keyVersion, isRotation }),
      });
      if (!res.ok) {
        console.warn("[useSessionManager] uploadSession failed", res.status);
        throw new Error(`upload session failed ${res.status}`);
      }
      currentVersions.current.set(sessionId, keyVersion);
      console.log("[useSessionManager] uploaded session", sessionId, "v", keyVersion);
      return true;
    } catch (err) {
      console.error("[useSessionManager] uploadSession error", err);
      return false;
    }
  };

  const createAndUploadSession = async ({ sessionId, participants, keyVersion = 1, isRotation = false }) => {
    if (!isReady) throw new Error("crypto not ready");
    if (!participants || participants.length === 0) throw new Error("participants required");

    try {
      const masterKey = crypto.getRandomValues(new Uint8Array(32));

      const encMap = {};
      for (const p of participants) {
        const res = await fetch(`/api/users?username=${encodeURIComponent(p)}`, {
          headers: getAuthHeader(),
        });
        if (!res.ok) throw new Error("failed to fetch public key for " + p);
        const data = await res.json();
        const pkArray = new Uint8Array(data.publicKey || []);

        const kt = await createSession(pkArray);

        let kemCtArr;
        if (kt && kt.ciphertext instanceof Uint8Array) kemCtArr = kt.ciphertext;
        else if (kt && Array.isArray(kt.ciphertext)) kemCtArr = new Uint8Array(kt.ciphertext);
        else if (kt && typeof kt.ciphertext === "string") {
          kemCtArr = new Uint8Array(Array.from(kt.ciphertext).map((c) => c.charCodeAt(0)));
        } else kemCtArr = new Uint8Array([]);

        const kemSharedRaw = kt?.sharedSecret ?? kt?.sessionKey ?? kt?.shared_secret ?? kt?.shared;
        let kemSharedU8;
        if (kemSharedRaw instanceof Uint8Array) kemSharedU8 = kemSharedRaw;
        else if (Array.isArray(kemSharedRaw)) kemSharedU8 = new Uint8Array(kemSharedRaw);
        else if (kemSharedRaw) kemSharedU8 = new Uint8Array(kemSharedRaw);
        else kemSharedU8 = new Uint8Array([]);

        const encKey = await hkdf(kemSharedU8, null, `${sessionId}|master|v${keyVersion}`, 32);
        const encMaster = await aesGcmEncrypt(encKey, masterKey, `${sessionId}|master|v${keyVersion}`);

        encMap[p] = {
          kem_ct: uint8ArrayToB64(kemCtArr),
          enc_master: encMaster,
          keyVersion,
          createdAt: new Date().toISOString(),
        };
      }

      const ok = await uploadSession({ sessionId, participants, encMap, keyVersion, isRotation });
      if (ok) {
        cacheRef.current.set(`${sessionId}:${keyVersion}`, masterKey);
      }
      return ok;
    } catch (err) {
      console.error("[useSessionManager] createAndUploadSession error", err);
      return false;
    }
  };

  const ensureMasterKey = async (sessionId, keyVersion = 1) => {
    const cacheKey = `${sessionId}:${keyVersion}`;
    if (cacheRef.current.has(cacheKey)) {
      return cacheRef.current.get(cacheKey);
    }

    try {
      const res = await fetch(`/api/session?sessionId=${encodeURIComponent(sessionId)}`, {
        headers: getAuthHeader(),
      });
      if (res.status === 404) {
        console.warn(`[useSessionManager] session not found: ${sessionId}`);
        return null;
      }
      if (!res.ok) {
        console.warn(`[useSessionManager] session fetch failed: ${res.status}`);
        return null;
      }

      const s = await res.json();
      if (!s || !s.enc || typeof s.enc !== "object") {
        return null;
      }

      if (s.keyVersion) {
        currentVersions.current.set(sessionId, s.keyVersion);
      }

      // BUG-03 FIX: Look up enc entry using versioned key format first (e.g., "alice:v2"),
      // then fall back to unversioned key (e.g., "alice") for backward compatibility
      // with sessions created before rotation.
      const encMap = s.enc instanceof Map ? Object.fromEntries(s.enc) : s.enc;
      const versionedKey = `${username}:v${keyVersion}`;
      const encEntry = encMap[versionedKey] || encMap[username] || null;
      if (!encEntry) return null;



      if (!encEntry.kem_ct || !encEntry.enc_master?.iv || !encEntry.enc_master?.ciphertext) {
        return null;
      }

      const kemCt = b64ToUint8Array(encEntry.kem_ct);
      const kemSharedRaw = await decryptSession(Array.from(kemCt));

      if (!kemSharedRaw || kemSharedRaw.length === 0) {
        return null;
      }

      let kemSharedU8 = kemSharedRaw instanceof Uint8Array ? kemSharedRaw : new Uint8Array(kemSharedRaw);
      const encKey = await hkdf(kemSharedU8, null, `${sessionId}|master|v${keyVersion}`, 32);
      const encMeta = encEntry.enc_master;

      const masterKeyU8 = await aesGcmDecrypt(encKey, encMeta.iv, encMeta.ciphertext, `${sessionId}|master|v${keyVersion}`);
      if (!masterKeyU8) return null;

      cacheRef.current.set(cacheKey, masterKeyU8);
      return masterKeyU8;
    } catch (err) {
      console.error("[useSessionManager] ensureMasterKey error", err);
      return null;
    }
  };

  const encryptMessagePayload = async ({ sessionId, keyVersion, messageIndex, plaintext, participants = [] }) => {
    const activeVersion = keyVersion || getCurrentKeyVersion(sessionId);
    let masterKey = await ensureMasterKey(sessionId, activeVersion);

    if (!masterKey) {
      if (!participants || participants.length < 2) {
        throw new Error("masterKey unavailable and participants list not provided");
      }

      const created = await createAndUploadSession({ sessionId, participants, keyVersion: activeVersion });
      if (!created) throw new Error("failed to create session on server");

      masterKey = await ensureMasterKey(sessionId, activeVersion);
      if (!masterKey) throw new Error("masterKey unavailable after session creation");
    }

    const info = `${sessionId}|v${activeVersion}|idx${messageIndex}`;
    const msgKey = await hkdf(masterKey, null, info, 32);
    const enc = await aesGcmEncrypt(msgKey, stringToU8(plaintext), `${sessionId}|${messageIndex}`);

    return {
      sessionId,
      messageIndex,
      keyVersion: activeVersion,
      iv: enc.iv,
      ciphertext: enc.ciphertext,
    };
  };

  // BUG-04 FIX: Wrap decryptMessagePayload in useCallback for stable reference
  const decryptMessagePayload = useCallback(async (msg) => {
    try {
      const { sessionId, keyVersion = 1, messageIndex, iv, ciphertext } = msg;
      const masterKey = await ensureMasterKey(sessionId, keyVersion);
      if (!masterKey) return null;

      const info = `${sessionId}|v${keyVersion}|idx${messageIndex}`;
      const msgKey = await hkdf(masterKey, null, info, 32);

      const plainU8 = await aesGcmDecrypt(msgKey, iv, ciphertext, `${sessionId}|${messageIndex}`);
      return plainU8 ? u8ToString(plainU8) : null;
    } catch (err) {
      console.error("[useSessionManager] decryptMessagePayload error", err);
      return null;
    }
  }, [username]);

  const startRotation = (sessionId, participants, intervalMs = 300000) => {
    stopRotation(sessionId);
    const timer = setInterval(() => {
      (async () => {
        try {
          const res = await fetch(`/api/session?sessionId=${encodeURIComponent(sessionId)}`, {
            headers: getAuthHeader(),
          });
          let current = 1;
          if (res.ok) {
            const s = await res.json();
            current = (s.keyVersion || 1) + 1;
          }
          await createAndUploadSession({ sessionId, participants, keyVersion: current, isRotation: true });
          currentVersions.current.set(sessionId, current);
          console.log("[useSessionManager] rotated", sessionId, "to v", current);
        } catch (err) {
          console.error("[useSessionManager] rotation error", err);
        }
      })();
    }, intervalMs);
    rotationTimers.current.set(sessionId, timer);
  };

  const stopRotation = (sessionId) => {
    const t = rotationTimers.current.get(sessionId);
    if (t) {
      clearInterval(t);
      rotationTimers.current.delete(sessionId);
    }
  };

  useEffect(() => {
    return () => {
      for (const t of rotationTimers.current.values()) clearInterval(t);
      rotationTimers.current.clear();
    };
  }, []);

  return {
    isReady,
    createAndUploadSession,
    ensureMasterKey,
    encryptMessagePayload,
    decryptMessagePayload,
    getCurrentKeyVersion,
    startRotation,
    stopRotation,
  };
}

