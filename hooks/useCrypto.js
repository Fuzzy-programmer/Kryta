// hooks/useCrypto.js
import { useState, useEffect, useRef } from 'react';

const DB_NAME = 'KrytaSecureDB';
const STORE_NAME = 'keys';            // <–– dynamic store name

export default function useCrypto(username="sk_key", key="default_password") {
  const [isReady, setIsReady] = useState(false);
  const dbRef = useRef(null);

  async function encryptData(text, password) {
      const encoder = new TextEncoder();
      const data = encoder.encode(text);

      // Convert password to key
      const keyMaterial = await crypto.subtle.importKey(
          "raw",
          encoder.encode(password),
          { name: "PBKDF2" },
          false,
          ["deriveKey"]
      );

      const key = await crypto.subtle.deriveKey(
          {
              name: "PBKDF2",
              salt: encoder.encode("some_salt"), // Use random salt in production
              iterations: 100000,
              hash: "SHA-256"
          },
          keyMaterial,
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"]
      );

      // Generate random IV
      const iv = crypto.getRandomValues(new Uint8Array(12));

      // Encrypt
      const encrypted = await crypto.subtle.encrypt(
          { name: "AES-GCM", iv: iv },
          key,
          data
      );

      // Return base64 string
      return {
          iv: btoa(String.fromCharCode(...iv)),
          ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted)))
      };
  }

  async function decryptData(encrypted, password) {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      encoder.encode(password),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );

    const key = await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: encoder.encode("some_salt"), // same salt as encryption
        iterations: 100000,
        hash: "SHA-256"
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );

    const iv = Uint8Array.from(atob(encrypted.iv), c => c.charCodeAt(0));
    const ciphertext = Uint8Array.from(atob(encrypted.ciphertext), c => c.charCodeAt(0));

    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv },
      key,
      ciphertext
    );

    return decoder.decode(decryptedBuffer);
  }

  // -------------------------
  // 1️⃣ Load WASM
  // -------------------------
  useEffect(() => {
    const loadWasm = async () => {
      // If already loaded, don't reinitialize
      if (window.Module && window.Module.onRuntimeInitialized) {
        if (!isReady) init();
        return;
      }

      window.Module = {
        onRuntimeInitialized: () => init()
      };

      const script = document.createElement('script');
      script.src = "/kyber.js";
      script.async = true;
      document.body.appendChild(script);
    };

    loadWasm();
  }, []);

  const init = () => {
    try {
      if (typeof window.Module._init_kyber === 'function') {
        window.Module._init_kyber();
      } else if (typeof window.Module.ccall === 'function') {
        window.Module.ccall('init_kyber', 'number', [], []);
      } else {
        console.error("❌ init_kyber not found");
        return;
      }

      setIsReady(true);
      console.log("🔐 Crypto Core Ready");
    } catch (e) {
      console.error("Crypto init failed", e);
    }
  };

  // -------------------------
  // 2️⃣ IndexedDB Helper
  // -------------------------
  const getDB = () => {
    if (dbRef.current) return Promise.resolve(dbRef.current);

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => {
        dbRef.current = request.result;
        resolve(dbRef.current);
      };
      request.onerror = reject;
    });
  };

  const saveLocalKey = async (keyType, data) => {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(data, keyType);

      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e);
    });
  };

  const getLocalKey = async (keyType) => {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(keyType);

      req.onsuccess = () => resolve(req.result);
      req.onerror = reject;
    });
  };

  // -------------------------
  // 3️⃣ WASM Memory Helpers
  // -------------------------
  const getWasmData = (ptrFn, lenFn) => {
    const ptr = window.Module.ccall(ptrFn, 'number', [], []);
    const len = window.Module.ccall(lenFn, 'number', [], []);
    return new Uint8Array(window.Module.HEAPU8.subarray(ptr, ptr + len));
  };

  // -------------------------
  // 4️⃣ Identity Management
  // -------------------------
  const generateIdentity = async () => {
    if (!isReady) throw new Error("Wasm not ready");

    window.Module.ccall('generate_keypair', 'number', [], []);

    const pkBytes = getWasmData('get_pk_ptr', 'get_pk_len');
    const skBytes = getWasmData('get_sk_ptr', 'get_sk_len');

    const encryptedSk = await encryptData(String.fromCharCode(...skBytes), key);

    await saveLocalKey(username, encryptedSk);

    return Array.from(pkBytes);
  };

  const loadIdentity = async () => {
    if (!isReady) return false;

    const encryptedSk = await getLocalKey(username);
    if (!encryptedSk) return false;

    // Decrypt the secret key
    const skString = await decryptData(encryptedSk, key);
    const skBytes = Uint8Array.from(skString, c => c.charCodeAt(0));

    const skPtr = window.Module.ccall('get_sk_ptr', 'number', [], []);
    window.Module.HEAPU8.set(skBytes, skPtr);
    window.Module.ccall('set_secret_key', null, ['number'], [skPtr]);

    return true;
  };

  // -------------------------
  // 5️⃣ Sessions
  // -------------------------
  const createSession = async (recipientPkArray) => {
    if (!isReady) throw new Error("Wasm not ready");

    const targetPk = new Uint8Array(recipientPkArray);
    const pkPtr = window.Module._malloc(targetPk.length);

    window.Module.HEAPU8.set(targetPk, pkPtr);

    const res = window.Module.ccall('encapsulate_for', 'number', ['number'], [pkPtr]);
    window.Module._free(pkPtr);

    if (res !== 1) throw new Error("Encapsulation failed");

    return {
      ciphertext: Array.from(getWasmData('get_ct_ptr', 'get_ct_len')),
      sharedSecret: getWasmData('get_ss_ptr', 'get_ss_len')
    };
  };

  const decryptSession = async (ciphertextArray) => {
    if (!isReady) throw new Error("Wasm not ready");

    const ct = new Uint8Array(ciphertextArray);
    const ctPtr = window.Module.ccall('get_ct_ptr', 'number', [], []);

    window.Module.HEAPU8.set(ct, ctPtr);

    const res = window.Module.ccall('decapsulate', 'number', ['number'], [ctPtr]);
    if (res !== 1) throw new Error("Decapsulation failed");

    return getWasmData('get_ss_ptr', 'get_ss_len');
  };

  return {
    isReady,
    generateIdentity,
    loadIdentity,
    createSession,
    decryptSession
  };
}
