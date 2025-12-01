// hooks/useSessionManager.js
import { useRef, useEffect } from "react";
import useCrypto from "./useCrypto"; // your wasm kyber wrapper
import {
  hkdf,
  aesGcmEncrypt,
  aesGcmDecrypt,
  uint8ArrayToB64,
  b64ToUint8Array,
  stringToU8,
  u8ToString,
} from "../pages/helpers/crypto-utils";

// debug helpers
function u8ToHexPrefix(u8, len = 8) {
  if (!u8) return "<null>";
  const arr = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8 || []);
  const slice = arr.slice(0, Math.min(len, arr.length));
  return Array.from(slice).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

// Simple session manager: create session (hybrid), cache masterKey, derive per-message key.
export default function useSessionManager({ username }) {
  const { isReady, createSession, decryptSession, generateIdentity } = useCrypto(username, ""); // ensure hook signature matches
  const cacheRef = useRef(new Map()); // key: `${sessionId}:${keyVersion}` -> Uint8Array masterKey
  const rotationTimers = useRef(new Map());

  // Helper: upsert session record on server
  const uploadSession = async ({ sessionId, participants, encMap, keyVersion = 1 }) => {
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, participants, enc: encMap, keyVersion }),
      });
      if (!res.ok) {
        console.warn("[useSessionManager] uploadSession failed", res.status);
        throw new Error(`upload session failed ${res.status}`);
      }
      console.log("[useSessionManager] uploaded session", sessionId);
      return true;
    } catch (err) {
      console.error("[useSessionManager] uploadSession error", err);
      return false;
    }
  };

  // Create a new hybrid session for participants: generates masterKey, encapsulates to each participant,
  // encrypts masterKey with KEM-derived key and uploads session.
  const createAndUploadSession = async ({ sessionId, participants, keyVersion = 1 }) => {
    if (!isReady) throw new Error("crypto not ready");
    if (!participants || participants.length === 0) throw new Error("participants required");

    try {
      const masterKey = crypto.getRandomValues(new Uint8Array(32));

      const encMap = {};
      for (const p of participants) {
        // fetch public key for participant
        const res = await fetch(`/api/users?username=${encodeURIComponent(p)}`);
        if (!res.ok) throw new Error("failed to fetch public key for " + p);
        const data = await res.json();
        const pkArray = new Uint8Array(data.publicKey || []);

        // createSession -> returns object with ciphertext and shared secret (names vary)
        const kt = await createSession(pkArray);

        // normalize ciphertext (could be Array or Uint8Array or string)
        let kemCtArr;
        if (kt && kt.ciphertext instanceof Uint8Array) kemCtArr = kt.ciphertext;
        else if (kt && Array.isArray(kt.ciphertext)) kemCtArr = new Uint8Array(kt.ciphertext);
        else if (kt && typeof kt.ciphertext === "string") {
          kemCtArr = new Uint8Array(Array.from(kt.ciphertext).map((c) => c.charCodeAt(0)));
        } else kemCtArr = new Uint8Array([]);

        // normalize shared secret (names differ across implementations)
        const kemSharedRaw = kt?.sharedSecret ?? kt?.sessionKey ?? kt?.shared_secret ?? kt?.shared;
        let kemSharedU8;
        if (kemSharedRaw instanceof Uint8Array) kemSharedU8 = kemSharedRaw;
        else if (Array.isArray(kemSharedRaw)) kemSharedU8 = new Uint8Array(kemSharedRaw);
        else if (kemSharedRaw) kemSharedU8 = new Uint8Array(kemSharedRaw);
        else kemSharedU8 = new Uint8Array([]);

        console.log(`[session:create] p=${p} pkLen=${pkArray.length} kemCtLen=${kemCtArr.length} kemSharedLen=${kemSharedU8.length}`);
        console.log(`[session:create] p=${p} kemCtPrefix=${u8ToHexPrefix(kemCtArr)} kemSharedPrefix=${u8ToHexPrefix(kemSharedU8)}`);

        const encKey = await hkdf(kemSharedU8, null, `${sessionId}|master|v${keyVersion}`, 32);
        console.log(`[session:create] derived encKeyPrefix=${u8ToHexPrefix(encKey)}`);

        const encMaster = await aesGcmEncrypt(encKey, masterKey, `${sessionId}|master|v${keyVersion}`);
        console.log(`[session:create] enc_master.iv len=${encMaster.iv?.length}, ciphertext len=${encMaster.ciphertext?.length}`);

        encMap[p] = {
          kem_ct: uint8ArrayToB64(kemCtArr),
          enc_master: encMaster,
          keyVersion,
          createdAt: new Date(),
        };
      }

      // upload session
      const ok = await uploadSession({ sessionId, participants, encMap, keyVersion });
      if (ok) {
        cacheRef.current.set(`${sessionId}:${keyVersion}`, masterKey);
      }
      return ok;
    } catch (err) {
      console.error("[useSessionManager] createAndUploadSession error", err);
      return false;
    }
  };

  // Ensure masterKey exists in cache for sessionId:keyVersion. If not, fetch session and decapsulate.
  const ensureMasterKey = async (sessionId, keyVersion = 1) => {
    const cacheKey = `${sessionId}:${keyVersion}`;
    console.log(`[ensureMasterKey] Checking cache for ${cacheKey}`);
    if (cacheRef.current.has(cacheKey)) {
      console.log(`[ensureMasterKey] Cache hit for ${cacheKey}`);
      return cacheRef.current.get(cacheKey);
    }
    console.log(`[ensureMasterKey] Cache miss for ${cacheKey}, fetching from server`);

    try {
      console.log(`[ensureMasterKey] Fetching session ${sessionId} from API`);
      const res = await fetch(`/api/session?sessionId=${encodeURIComponent(sessionId)}`);
      if (res.status === 404) {
        console.warn(`[useSessionManager] session not found: ${sessionId}`);
        console.warn(`[ensureMasterKey] Session ${sessionId} does not exist in database`);
        return null;
      }
      if (!res.ok) {
        console.warn(`[useSessionManager] session fetch failed: ${res.status}`);
        console.warn(`[ensureMasterKey] API request failed with status ${res.status}`);
        return null;
      }

      const s = await res.json();
      console.log(`[ensureMasterKey] Session data received:`, {
        sessionId: s.sessionId,
        keyVersion: s.keyVersion,
        participants: s.participants,
        hasEnc: !!s.enc,
        encType: typeof s.enc,
        encKeys: s.enc ? Object.keys(s.enc) : []
      });

      if (!s || !s.enc || typeof s.enc !== "object") {
        console.warn("[useSessionManager] session payload malformed", s);
        console.warn(`[ensureMasterKey] Session data is malformed - missing or invalid enc field`);
        return null;
      }

      // enc might be a plain object or a Map-like object
      const encEntry = s.enc[username] || (s.enc.get && s.enc.get(username));
      console.log(`[session:fetch] sessionId=${sessionId} encEntryExists=${!!encEntry} for user ${username}`);

      if (!encEntry) {
        console.warn(`[useSessionManager] no enc entry for user ${username} in session ${sessionId}`);
        console.warn(`[ensureMasterKey] No encryption entry found for current user ${username}. Available users:`, Object.keys(s.enc));
        return null;
      }

      console.log(`[session:fetch] encEntry.kem_ct (b64 len)=${(encEntry.kem_ct || "").length}  enc_master.iv len=${encEntry.enc_master?.iv?.length} enc_master.ct len=${encEntry.enc_master?.ciphertext?.length}`);

      if (!encEntry.kem_ct || !encEntry.enc_master?.iv || !encEntry.enc_master?.ciphertext) {
        console.warn(`[ensureMasterKey] Missing required fields in encEntry:`, {
          hasKemCt: !!encEntry.kem_ct,
          hasEncMaster: !!encEntry.enc_master,
          hasIv: !!encEntry.enc_master?.iv,
          hasCiphertext: !!encEntry.enc_master?.ciphertext
        });
        return null;
      }

      const kemCt = b64ToUint8Array(encEntry.kem_ct);
      console.log(`[session:fetch] kemCtLen=${kemCt.length} kemCtPrefix=${u8ToHexPrefix(kemCt)}`);

      // run decapsulation via WASM
      console.log(`[ensureMasterKey] Calling decryptSession with kemCt`);
      const kemSharedRaw = await decryptSession(Array.from(kemCt));
      console.log(`[session:fetch] decryptSession returned type=${typeof kemSharedRaw} length=${(kemSharedRaw && kemSharedRaw.length) || 0} prefix=${u8ToHexPrefix(kemSharedRaw)}`);

      if (!kemSharedRaw || kemSharedRaw.length === 0) {
        console.warn("[useSessionManager] decryptSession returned empty/invalid shared secret");
        console.warn(`[ensureMasterKey] Kyber decapsulation failed - possibly wrong private key or corrupted kem_ct`);
        return null;
      }

      // normalize
      let kemSharedU8 = kemSharedRaw instanceof Uint8Array ? kemSharedRaw : new Uint8Array(kemSharedRaw);

      console.log(`[ensureMasterKey] Deriving encKey from kemShared for master key decryption`);
      const encKey = await hkdf(kemSharedU8, null, `${sessionId}|master|v${keyVersion}`, 32);
      console.log(`[session:fetch] derived encKeyPrefix=${u8ToHexPrefix(encKey)}`);
      const encMeta = encEntry.enc_master;
      console.log(`[session:fetch] enc_master.iv base64=${encMeta.iv} enc_master.ct base64Len=${encMeta.ciphertext?.length}`);

      console.log(`[ensureMasterKey] Attempting to decrypt master key with AES-GCM`);
      const masterKeyU8 = await aesGcmDecrypt(encKey, encMeta.iv, encMeta.ciphertext, `${sessionId}|master|v${keyVersion}`);
      if (!masterKeyU8) {
        console.warn("[session:fetch] failed to decrypt enc_master using derived encKey");
        console.warn(`[ensureMasterKey] AES-GCM decryption of master key failed. Possible issues:`);
        console.warn(`  - Wrong HKDF derivation`);
        console.warn(`  - Corrupted enc_master data`);
        console.warn(`  - Wrong AAD for master key encryption`);
        return null;
      }

      console.log(`[session:fetch] recovered masterKeyLen=${masterKeyU8.length} masterKeyPrefix=${u8ToHexPrefix(masterKeyU8)}`);
      console.log(`[ensureMasterKey] Successfully recovered master key, caching it`);

      cacheRef.current.set(cacheKey, masterKeyU8);
      return masterKeyU8;
    } catch (err) {
      console.error("[useSessionManager] ensureMasterKey error", err);
      console.error(`[ensureMasterKey] Exception during master key recovery:`, err?.message || err);
      return null;
    }
  };

  // Derive per-message key, encrypt plaintext and return payload ready to POST
  const encryptMessagePayload = async ({ sessionId, keyVersion = 1, messageIndex, plaintext, participants = [] }) => {
    // Try to ensure masterKey exists
    let masterKey = await ensureMasterKey(sessionId, keyVersion);
    if (!masterKey) {
      // Attempt to create a session (only the sender should do this).
      // participants must be provided (caller should pass [username, partner])
      if (!participants || participants.length < 2) {
        throw new Error("masterKey unavailable and participants list not provided to create session");
      }

      console.log(`[useSessionManager] session ${sessionId} missing — creating new session before encrypting`);
      const created = await createAndUploadSession({ sessionId, participants, keyVersion });
      if (!created) {
        throw new Error("failed to create session on server");
      }

      // Try again to get the masterKey
      masterKey = await ensureMasterKey(sessionId, keyVersion);
      if (!masterKey) {
        throw new Error("masterKey unavailable after session creation");
      }
    }

    const info = `${sessionId}|v${keyVersion}|idx${messageIndex}`;
    const msgKey = await hkdf(masterKey, null, info, 32);
    const enc = await aesGcmEncrypt(msgKey, stringToU8(plaintext), `${sessionId}|${messageIndex}`);

    return {
      sessionId,
      messageIndex,
      keyVersion,
      iv: enc.iv,
      ciphertext: enc.ciphertext,
    };
  };

  // Decrypt an incoming message object (expects fields: sessionId, keyVersion, messageIndex, iv, ciphertext)
  const decryptMessagePayload = async (msg) => {
    try {
      console.log(`[decryptMessagePayload] Starting decryption for message:`, {
        sessionId: msg.sessionId,
        keyVersion: msg.keyVersion,
        messageIndex: msg.messageIndex,
        hasIv: !!msg.iv,
        hasCiphertext: !!msg.ciphertext,
        ivLength: msg.iv?.length,
        ciphertextLength: msg.ciphertext?.length
      });

      const { sessionId, keyVersion = 1, messageIndex, iv, ciphertext } = msg;

      console.log(`[decryptMessagePayload] Calling ensureMasterKey for ${sessionId}:v${keyVersion}`);
      const masterKey = await ensureMasterKey(sessionId, keyVersion);
      if (!masterKey) {
        console.warn(`[useSessionManager] masterKey unavailable for ${sessionId}:v${keyVersion}`);
        console.warn(`[decryptMessagePayload] ensureMasterKey returned null - session may not exist or decryption failed`);
        return null;
      }
      console.log(`[decryptMessagePayload] masterKey retrieved successfully, length: ${masterKey.length}, prefix: ${u8ToHexPrefix(masterKey)}`);

      const info = `${sessionId}|v${keyVersion}|idx${messageIndex}`;
      console.log(`[decryptMessagePayload] Deriving message key with info: "${info}"`);
      const msgKey = await hkdf(masterKey, null, info, 32);
      console.log(`[decryptMessagePayload] msgKey derived, length: ${msgKey.length}, prefix: ${u8ToHexPrefix(msgKey)}`);

      console.log(`[decryptMessagePayload] Attempting AES-GCM decrypt with iv: ${iv?.substring(0, 10)}..., ciphertext length: ${ciphertext?.length}`);
      const plainU8 = await aesGcmDecrypt(msgKey, iv, ciphertext, `${sessionId}|${messageIndex}`);
      if (!plainU8) {
        console.warn("[useSessionManager] message aes decrypt returned null");
        console.warn(`[decryptMessagePayload] AES-GCM decryption failed. Possible issues:`);
        console.warn(`  - Wrong key derivation`);
        console.warn(`  - Corrupted ciphertext or IV`);
        console.warn(`  - Wrong AAD (additional authenticated data)`);
        console.warn(`  - Session key mismatch`);
        return null;
      }
      console.log(`[decryptMessagePayload] AES-GCM decrypt successful, plaintext length: ${plainU8.length}`);

      const result = u8ToString(plainU8);
      console.log(`[decryptMessagePayload] Decryption complete, result: "${result}"`);
      return result;
    } catch (err) {
      console.error("[useSessionManager] decryptMessagePayload error", err);
      console.error(`[decryptMessagePayload] Exception details:`, err?.message || err);
      return null;
    }
  };

  // optional: start periodic rotation for a given sessionId (intervalMs default 5min = 300000)
  const startRotation = (sessionId, participants, intervalMs = 300000) => {
    stopRotation(sessionId);
    const timer = setInterval(() => {
      (async () => {
        try {
          const res = await fetch(`/api/session?sessionId=${encodeURIComponent(sessionId)}`);
          let current = 1;
          if (res.ok) {
            const s = await res.json();
            current = (s.keyVersion || 1) + 1;
          }
          await createAndUploadSession({ sessionId, participants, keyVersion: current });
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
    createAndUploadSession,
    ensureMasterKey,
    encryptMessagePayload,
    decryptMessagePayload,
    startRotation,
    stopRotation,
    _cache: cacheRef,
  };
}
