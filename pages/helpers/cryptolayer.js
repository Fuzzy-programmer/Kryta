// pages/helpers/cryptolayer.js
import useCrypto from '../../hooks/useCrypto';
import { useEffect, useState } from 'react';

export default function useCryptoHelper(username, hashhex) {
  const { isReady, createSession, decryptSession } = useCrypto(username, hashhex);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (isReady) setReady(true);
  }, [isReady]);

  // Fetch public key from API
  const fetchUserPublicKey = async (username) => {
    try {
      const res = await fetch(`/api/users?username=${encodeURIComponent(username)}`);
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      const data = await res.json();
      return data.publicKey;
    } catch (err) {
      console.error("fetchUserPublicKey error:", err);
    }
  };

  // Create session key using recipient and users public key 
  const getSessionKey = async (PkArray) => {
    if (!ready) throw new Error("Crypto engine not ready");
    try {
      const { ciphertext, sharedSecret } = await createSession(PkArray);
      return { sessionKey: sharedSecret, ciphertext };
    } catch (err) {
      console.error("getSessionKey error:", err);
    }
  };

  // Decrypt session key from ciphertext
  const decryptSessionKey = async (ciphertextArray) => {
    if (!ready) throw new Error("Crypto engine not ready");
    try {
      const sessionKey = await decryptSession(ciphertextArray);
      return sessionKey;
    } catch (err) {
      console.error("decryptSessionKey error:", err);
    }
  };

  // Encrypt a message with session key
  const encryptMessage = async (message, sessionKey) => {
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encoder = new TextEncoder();
      const messageBytes = encoder.encode(message);

      const key = await crypto.subtle.importKey(
        "raw",
        sessionKey,
        "AES-GCM",
        false,
        ["encrypt"]
      );

      const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        messageBytes
      );

      return {
        iv: btoa(String.fromCharCode(...iv)),
        ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
      };
    } catch (err) {
      console.error("encryptMessage error:", err);
    }
  };

  // Decrypt a message with session key
  const decryptMessage = async (encryptedMessage, sessionKey) => {
    try {
      const iv = Uint8Array.from(atob(encryptedMessage.iv), c => c.charCodeAt(0));
      const ciphertext = Uint8Array.from(atob(encryptedMessage.ciphertext), c => c.charCodeAt(0));

      const key = await crypto.subtle.importKey(
        "raw",
        sessionKey,
        "AES-GCM",
        false,
        ["decrypt"]
      );

      const decrypted = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        ciphertext
      );

      const decoder = new TextDecoder();
      return decoder.decode(decrypted);
    } catch (err) {
      console.error("decryptMessage error:", err);
    }
  };

  return {
    ready,
    fetchUserPublicKey,
    getSessionKey,
    decryptSessionKey,
    encryptMessage,
    decryptMessage,
  };
}
