import { useState } from 'react';
import useCrypto from '../hooks/useCrypto'; 

export default function TestCrypto() {
  const { isReady, generateIdentity, loadIdentity, createSession, decryptSession } = useCrypto();
  
  const [logs, setLogs] = useState([]);
  const [myPublicKey, setMyPublicKey] = useState(null);
  const [testCiphertext, setTestCiphertext] = useState(null);
  const [senderSecret, setSenderSecret] = useState(null);
  const [receiverSecret, setReceiverSecret] = useState(null);

  // Helper to make logs readable
  const addLog = (msg, data = null) => {
    let displayData = "";
    if (data) {
      // Handle both Array and Uint8Array
      const arr = Array.isArray(data) ? data : Array.from(data);
      displayData = `[${arr.slice(0, 5).join(', ')}...] (Len: ${arr.length})`;
    }
    setLogs(prev => [...prev, `${new Date().toLocaleTimeString()} - ${msg} ${displayData}`]);
  };

  // --- TEST 1: Generate & Save ---
  const handleGenerate = async () => {
    try {
      addLog("⏳ Generating Identity...");
      const pk = await generateIdentity("key", "username");
      setMyPublicKey(pk);
      addLog("✅ Identity Generated & Saved to DB.", pk);
    } catch (e) {
      addLog("❌ Generation Failed: " + e.message);
    }
  };

  // --- TEST 2: Load from DB ---
  const handleLoad = async () => {
    try {
      addLog("⏳ Loading Identity from IndexedDB...");
      const success = await loadIdentity();
      if (success) {
        addLog("✅ Identity Loaded into WASM Memory.");
      } else {
        addLog("⚠️ No Identity found in DB. Generate one first.");
      }
    } catch (e) {
      addLog("❌ Load Failed: " + e.message);
    }
  };

  // --- TEST 3: Encapsulate (Send to Self) ---
  const handleEncapsulate = async () => {
    if (!myPublicKey) return addLog("⚠️ Error: No Public Key. Generate first.");
    
    try {
      addLog("⏳ Encapsulating (Creating Session)...");
      // We use our OWN public key to test the loop
      const result = await createSession(myPublicKey);
      
      setTestCiphertext(result.ciphertext);
      setSenderSecret(result.sharedSecret); // This is what Alice has
      
      addLog("✅ Encapsulation Complete.");
      addLog("📤 Ciphertext (to send):", result.ciphertext);
      addLog("🔑 Shared Secret (Sender):", result.sharedSecret);
    } catch (e) {
      addLog("❌ Encapsulation Failed: " + e.message);
    }
  };

  // --- TEST 4: Decapsulate (Receive) ---
  const handleDecapsulate = async () => {
    if (!testCiphertext) return addLog("⚠️ Error: No Ciphertext. Encapsulate first.");
    
    try {
      addLog("⏳ Decapsulating...");
      // We decrypt the ciphertext we just made
      const recoveredSecret = await decryptSession(testCiphertext);
      setReceiverSecret(recoveredSecret);
      
      addLog("✅ Decapsulation Complete.");
      addLog("🔑 Shared Secret (Receiver):", recoveredSecret);
    } catch (e) {
      addLog("❌ Decapsulation Failed: " + e.message);
    }
  };

  // --- TEST 5: The Final Verification ---
  const verifyMatch = () => {
    if (!senderSecret || !receiverSecret) return;
    
    // Compare byte by byte
    const isMatch = senderSecret.every((val, index) => val === receiverSecret[index]);
    
    if (isMatch) {
      alert("🎉 SUCCESS! The Sender Key and Receiver Key match perfectly.");
      addLog("✅ VERIFIED: Crypto Engine is working correctly.");
    } else {
      alert("💀 FAILURE! Keys do not match.");
      addLog("❌ FATAL: Sender/Receiver mismatch.");
    }
  };

  return (
    <div className="p-6 max-w-2xl mx-auto bg-gray-50 rounded-xl shadow-md space-y-4 font-sans">
      <h2 className="text-xl font-bold text-gray-800 border-b pb-2">PQC Crypto Test Bench</h2>
      
      <div className="flex items-center space-x-2">
        <span className={`h-3 w-3 rounded-full ${isReady ? 'bg-green-500' : 'bg-red-500'}`}></span>
        <span className="text-sm font-medium">WASM Engine: {isReady ? "Ready" : "Loading..."}</span>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <button onClick={handleGenerate} className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 transition">
          1. Generate Identity
        </button>
        <button onClick={handleLoad} className="bg-indigo-600 text-white px-4 py-2 rounded hover:bg-indigo-700 transition">
          2. Load from DB
        </button>
        <button onClick={handleEncapsulate} disabled={!myPublicKey} className="bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:bg-gray-400 transition">
          3. Encapsulate (Send)
        </button>
        <button onClick={handleDecapsulate} disabled={!testCiphertext} className="bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700 disabled:bg-gray-400 transition">
          4. Decapsulate (Receive)
        </button>
      </div>

      <div className="mt-6 border-t pt-4">
        <h3 className="font-semibold text-gray-700 mb-2">Comparison Check</h3>
        <div className="grid grid-cols-2 gap-2 text-xs font-mono">
            <div className="p-2 bg-gray-200 rounded">
                <div className="font-bold text-gray-500">Sender's Secret:</div>
                {senderSecret ? `[${senderSecret.slice(0, 10).join(', ')}...]` : "Waiting..."}
            </div>
            <div className={`p-2 rounded ${senderSecret && receiverSecret && senderSecret.toString() === receiverSecret.toString() ? 'bg-green-100 border-green-500 border' : 'bg-gray-200'}`}>
                <div className="font-bold text-gray-500">Receiver's Secret:</div>
                {receiverSecret ? `[${receiverSecret.slice(0, 10).join(', ')}...]` : "Waiting..."}
            </div>
        </div>
        <button onClick={verifyMatch} className="mt-4 w-full bg-gray-800 text-white py-2 rounded font-bold">
            Verify Keys Match
        </button>
      </div>

      <div className="mt-6 bg-black text-green-400 p-4 rounded h-64 overflow-y-auto text-xs font-mono">
        {logs.map((log, i) => <div key={i}>{log}</div>)}
      </div>
    </div>
  );
}