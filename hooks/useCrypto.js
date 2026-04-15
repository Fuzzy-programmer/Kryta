// hooks/useCrypto.js
import { useState, useEffect, useRef, useCallback } from 'react';

const DB_NAME = 'KrytaSecureDB';
const STORE_NAME = 'keys';

export default function useCrypto(username = 'sk_key', key = 'default_password') {
  const [isReady, setIsReady] = useState(false);
  const dbRef = useRef(null);

  // ---------- WebCrypto helpers (Fixes M1: per-user random salts) ----------
  async function encryptData(text, password, customSalt) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const salt = customSalt || crypto.getRandomValues(new Uint8Array(16));

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const derivedKey = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt,
        iterations: 100000,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, derivedKey, data);

    return {
      iv: btoa(String.fromCharCode(...iv)),
      ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
      salt: btoa(String.fromCharCode(...salt))
    };
  }

  async function decryptData(encrypted, password) {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const salt = encrypted.salt
      ? Uint8Array.from(atob(encrypted.salt), c => c.charCodeAt(0))
      : encoder.encode('some_salt'); // Backward compatibility fallback

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const derivedKey = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt,
        iterations: 100000,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    const iv = Uint8Array.from(atob(encrypted.iv), c => c.charCodeAt(0));
    const ciphertext = Uint8Array.from(atob(encrypted.ciphertext), c => c.charCodeAt(0));

    const decryptedBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, derivedKey, ciphertext);
    return decoder.decode(decryptedBuffer);
  }

  // ---------- WASM bootstrap: single global promise ----------
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (window.__kyberWasmReady) {
      window.__kyberWasmReady.then(() => setIsReady(true)).catch(() => {});
      return;
    }

    window.__kyberWasmReady = new Promise((resolve, reject) => {
      let resolved = false;

      const onInitSuccess = () => {
        if (resolved) return;
        resolved = true;
        console.log('useCrypto: 🔐 Crypto Core Ready (wasm + init complete)');
        setIsReady(true);
        resolve(true);
      };

      const onInitFailure = (err) => {
        if (resolved) return;
        resolved = true;
        console.error('useCrypto: Crypto init failed', err);
        setIsReady(false);
        reject(err);
      };

      const callInitIfPresent = () => {
        try {
          if (window.Module && typeof window.Module._init_kyber === 'function') {
            window.Module._init_kyber();
            onInitSuccess();
            return true;
          } else if (window.Module && typeof window.Module.ccall === 'function') {
            try {
              window.Module.ccall('init_kyber', 'number', [], []);
              onInitSuccess();
              return true;
            } catch (e) {
              console.warn('useCrypto: ccall(init_kyber) threw:', e);
            }
          } else {
            return false;
          }
        } catch (e) {
          onInitFailure(e);
          return false;
        }
        return false;
      };

      if (window.Module && window.Module.onRuntimeInitialized && window.Module.onRuntimeInitialized.__called) {
        if (callInitIfPresent()) return;
      }

      if (window.Module) {
        const previous = window.Module.onRuntimeInitialized;
        window.Module.onRuntimeInitialized = () => {
          window.Module.onRuntimeInitialized.__called = true;
          if (typeof previous === 'function') {
            try { previous(); } catch (e) { console.warn('previous onRuntimeInitialized threw', e); }
          }
          if (!callInitIfPresent()) {
            onInitFailure(new Error('init_kyber not found after runtime init'));
          }
        };
      } else {
        window.Module = {
          onRuntimeInitialized: () => {
            window.Module.onRuntimeInitialized.__called = true;
            if (!callInitIfPresent()) {
              onInitFailure(new Error('init_kyber not found after runtime init'));
            }
          }
        };

        const alreadyHasScript = !!document.querySelector('script[src="/kyber.js"]');
        if (!alreadyHasScript) {
          const script = document.createElement('script');
          script.src = '/kyber.js';
          script.async = true;
          script.onload = () => {
            console.log('useCrypto: wasm script loaded');
          };
          script.onerror = (e) => onInitFailure(new Error('Failed to load kyber.js: ' + e?.message));
          document.body.appendChild(script);
        } else {
          console.log('useCrypto: found existing /kyber.js script; waiting for runtime init');
        }
      }

      setTimeout(() => {
        onInitFailure(new Error('WASM init timeout'));
      }, 15000);
    }).catch((e) => {
      console.error('useCrypto: window.__kyberWasmReady rejected', e);
      throw e;
    });

    window.__kyberWasmReady.then(() => setIsReady(true)).catch(() => setIsReady(false));
  }, []);

  async function ensureWasm() {
    if (isReady) return true;
    if (typeof window === 'undefined') throw new Error('No window');
    if (!window.__kyberWasmReady) throw new Error('WASM loader not initialized');
    return window.__kyberWasmReady;
  }

  // ---------- IndexedDB helpers ----------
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

  // ---------- WASM memory helpers ----------
  const getWasmData = (ptrFn, lenFn) => {
    if (!window.Module || typeof window.Module.ccall !== 'function') {
      throw new Error('WASM Module not available');
    }
    const ptr = window.Module.ccall(ptrFn, 'number', [], []);
    const len = window.Module.ccall(lenFn, 'number', [], []);
    return new Uint8Array(window.Module.HEAPU8.subarray(ptr, ptr + len));
  };

  // ---------- Identity Management ----------
  const generateIdentity = async (overrideKey) => {
    await ensureWasm();
    const secretPass = overrideKey || key;

    if (typeof window.Module.ccall === 'function') {
      window.Module.ccall('generate_keypair', 'number', [], []);
    } else if (typeof window.Module._generate_keypair === 'function') {
      window.Module._generate_keypair();
    } else {
      throw new Error('generate_keypair not available on Module');
    }

    const pkBytes = getWasmData('get_pk_ptr', 'get_pk_len');
    const skBytes = getWasmData('get_sk_ptr', 'get_sk_len');

    const encryptedSk = await encryptData(String.fromCharCode(...skBytes), secretPass);
    await saveLocalKey(username, encryptedSk);

    // Immediately zeroize raw secret key bytes in WASM RAM after generation
    wipeWasmIdentity();

    return Array.from(pkBytes);
  };

  // BUG-04 FIX: Wrap wipeWasmIdentity in useCallback for stable reference
  const wipeWasmIdentity = useCallback(() => {
    if (typeof window !== 'undefined' && window.Module && typeof window.Module.ccall === 'function') {
      try {
        const skPtr = window.Module.ccall('get_sk_ptr', 'number', [], []);
        const skLen = window.Module.ccall('get_sk_len', 'number', [], []);
        if (skPtr && skLen && window.Module.HEAPU8) {
          window.Module.HEAPU8.fill(0, skPtr, skPtr + skLen);
        }
      } catch (e) {
        console.warn('[useCrypto] wipeWasmIdentity failed:', e);
      }
    }
  }, []);

  // BUG-04 FIX: Wrap loadIdentity in useCallback to provide stable reference
  const loadIdentity = useCallback(async (overrideKey) => {
    await ensureWasm();
    const secretPass = overrideKey || key;

    const encryptedSk = await getLocalKey(username);
    if (!encryptedSk) return false;

    let skString;
    try {
      skString = await decryptData(encryptedSk, secretPass);
    } catch (e) {
      console.warn('[useCrypto] decryptData returned null (wrong password or corrupted data)', e);
      return false;
    }


    if (!skString) return false;

    const skBytes = Uint8Array.from(skString, c => c.charCodeAt(0));

    
    // Bounds check skBytes length before writing into WASM memory
    const expectedSkLen = window.Module.ccall('get_sk_len', 'number', [], []);
    if (skBytes.length !== expectedSkLen) {
      throw new Error(`Invalid secret key length: got ${skBytes.length}, expected ${expectedSkLen}`);
    }

    const skPtr = window.Module.ccall('get_sk_ptr', 'number', [], []);
    window.Module.HEAPU8.set(skBytes, skPtr);

    if (typeof window.Module.ccall === 'function') {
      try {
        window.Module.ccall('set_secret_key', null, ['number'], [skPtr]);
      } catch (e) {
        // Ignore if set_secret_key wrapper is omitted
      }
    } else if (typeof window.Module._set_secret_key === 'function') {
      window.Module._set_secret_key(skPtr);
    }

    return true;
  }, [isReady, username]);

  // ---------- Sessions (Fixes C3: WASM memory heap bounds check) ----------
  const createSession = async (recipientPkArray) => {
    await ensureWasm();

    const targetPk = new Uint8Array(recipientPkArray);
    const pkPtr = window.Module._malloc(targetPk.length);
    window.Module.HEAPU8.set(targetPk, pkPtr);

    const res = window.Module.ccall('encapsulate_for', 'number', ['number'], [pkPtr]);
    window.Module._free(pkPtr);

    if (res !== 1) throw new Error('Encapsulation failed');

    return {
      ciphertext: Array.from(getWasmData('get_ct_ptr', 'get_ct_len')),
      sharedSecret: getWasmData('get_ss_ptr', 'get_ss_len')
    };
  };

  const decryptSession = async (ciphertextArray) => {
    await ensureWasm();

    const ct = new Uint8Array(ciphertextArray);

    // Validate length against WASM buffer size to prevent buffer overflow (C3 fix)
    const expectedCtLen = window.Module.ccall('get_ct_len', 'number', [], []);

    if (ct.length !== expectedCtLen) {
      throw new Error(`Invalid KEM ciphertext length: got ${ct.length}, expected ${expectedCtLen}`);
    }

    const ctPtr = window.Module.ccall('get_ct_ptr', 'number', [], []);
    window.Module.HEAPU8.set(ct, ctPtr);

    const res = window.Module.ccall('decapsulate', 'number', ['number'], [ctPtr]);
    if (res !== 1) throw new Error('Decapsulation failed');

    return getWasmData('get_ss_ptr', 'get_ss_len');
  };

  return {
    isReady,
    generateIdentity,
    loadIdentity,
    wipeWasmIdentity,
    createSession,
    decryptSession,
    _ensureWasm: ensureWasm
  };
}


