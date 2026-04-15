import { useState } from "react";
import toast from "react-hot-toast";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import { useRouter } from "next/router";

export default function ForgotPassword() {
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const handleReset = async (e) => {
    e.preventDefault();

    if (!username.trim() || !currentPassword.trim() || !newPassword.trim() || !confirm.trim()) {
      toast.error("Please fill in all fields!");
      return;
    }

    if (newPassword !== confirm) {
      toast.error("New passwords do not match!");
      return;
    }

    if (newPassword.length < 6) {
      toast.error("New password must be at least 6 characters long");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          currentPassword,
          newPassword,
        }),
      });

      const data = await res.json();

      if (res.ok) {
        // Method 1: Re-wrap local Kyber private key in IndexedDB using newPassword
        try {
          const deriveKey = async (pass, uname) => {
            const encoder = new TextEncoder();
            const dataBuf = encoder.encode(`${pass}:${uname}`);
            const hashBuffer = await crypto.subtle.digest("SHA-256", dataBuf);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
          };

          const oldKey = await deriveKey(currentPassword, username.trim());
          const newKey = await deriveKey(newPassword, username.trim());

          const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open("KrytaSecureDB", 1);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });

          const tx = db.transaction("keys", "readwrite");
          const store = tx.objectStore("keys");
          const record = await new Promise((resolve) => {
            const r = store.get(username.trim());
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => resolve(null);
          });

          if (record && record.ciphertext) {
            // BUG-01 FIX: Actually decrypt the private key with the old password
            // and re-encrypt it with the new password.

            // --- Decrypt with old key ---
            const oldSalt = record.salt
              ? Uint8Array.from(atob(record.salt), (c) => c.charCodeAt(0))
              : new TextEncoder().encode("some_salt"); // backward compat fallback

            const oldKeyMaterial = await crypto.subtle.importKey(
              "raw",
              new TextEncoder().encode(oldKey),
              { name: "PBKDF2" },
              false,
              ["deriveKey"]
            );
            const oldDerivedKey = await crypto.subtle.deriveKey(
              { name: "PBKDF2", salt: oldSalt, iterations: 100000, hash: "SHA-256" },
              oldKeyMaterial,
              { name: "AES-GCM", length: 256 },
              false,
              ["decrypt"]
            );
            const oldIv = Uint8Array.from(atob(record.iv), (c) => c.charCodeAt(0));
            const oldCt = Uint8Array.from(atob(record.ciphertext), (c) => c.charCodeAt(0));
            const plainSkBuf = await crypto.subtle.decrypt(
              { name: "AES-GCM", iv: oldIv },
              oldDerivedKey,
              oldCt
            );
            const plainSkString = new TextDecoder().decode(plainSkBuf);

            // --- Re-encrypt with new key ---
            const newSalt = crypto.getRandomValues(new Uint8Array(16));
            const newKeyMaterial = await crypto.subtle.importKey(
              "raw",
              new TextEncoder().encode(newKey),
              { name: "PBKDF2" },
              false,
              ["deriveKey"]
            );
            const newDerivedKey = await crypto.subtle.deriveKey(
              { name: "PBKDF2", salt: newSalt, iterations: 100000, hash: "SHA-256" },
              newKeyMaterial,
              { name: "AES-GCM", length: 256 },
              false,
              ["encrypt"]
            );
            const newIv = crypto.getRandomValues(new Uint8Array(12));
            const reEncrypted = await crypto.subtle.encrypt(
              { name: "AES-GCM", iv: newIv },
              newDerivedKey,
              new TextEncoder().encode(plainSkString)
            );

            // Store re-encrypted record back into IndexedDB
            const reWrapped = {
              iv: btoa(String.fromCharCode(...newIv)),
              ciphertext: btoa(String.fromCharCode(...new Uint8Array(reEncrypted))),
              salt: btoa(String.fromCharCode(...newSalt)),
            };

            await new Promise((resolve, reject) => {
              const writeTx = db.transaction("keys", "readwrite");
              const writeStore = writeTx.objectStore("keys");
              const putReq = writeStore.put(reWrapped, username.trim());
              putReq.onsuccess = () => resolve();
              putReq.onerror = () => reject(putReq.error);
            });

            sessionStorage.setItem("derivedKey", newKey);
            console.log("🔐 Local private key re-wrapped with new password!");
          }
        } catch (e) {
          console.warn("Local key re-wrapping skipped:", e.message);
        }

        toast.success("Password updated successfully!");
        setUsername("");
        setCurrentPassword("");
        setNewPassword("");
        setConfirm("");
        setTimeout(() => router.replace("/"), 1500);
      } else {
        toast.error(data.message || "Password update failed!");
      }
    } catch (error) {
      console.error("Error updating password:", error);
      toast.error("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }

  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100">
      <form
        onSubmit={handleReset}
        className="bg-white p-8 rounded-2xl shadow-md w-96 border border-gray-200"
      >
        <h2 className="text-2xl font-bold mb-4 text-center text-gray-800">
          Change Password
        </h2>

        {/* Username */}
        <input
          type="text"
          placeholder="Username"
          className="w-full border border-gray-400 p-2 mb-4 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-800"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />

        {/* Current Password */}
        <div className="relative mb-4">
          <input
            type={showCurrent ? "text" : "password"}
            placeholder="Current Password"
            className="w-full border border-gray-400 p-2 pr-10 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-800"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <span
            onClick={() => setShowCurrent(!showCurrent)}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 cursor-pointer text-gray-500"
          >
            {showCurrent ? <FaEyeSlash /> : <FaEye />}
          </span>
        </div>

        {/* New Password */}
        <div className="relative mb-4">
          <input
            type={showPassword ? "text" : "password"}
            placeholder="New Password"
            className="w-full border border-gray-400 p-2 pr-10 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-800"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <span
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 cursor-pointer text-gray-500"
          >
            {showPassword ? <FaEyeSlash /> : <FaEye />}
          </span>
        </div>

        {/* Confirm New Password */}
        <div className="relative mb-6">
          <input
            type={showConfirm ? "text" : "password"}
            placeholder="Confirm New Password"
            className="w-full border border-gray-400 p-2 pr-10 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-800"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <span
            onClick={() => setShowConfirm(!showConfirm)}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 cursor-pointer text-gray-500"
          >
            {showConfirm ? <FaEyeSlash /> : <FaEye />}
          </span>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading}
          className={`w-full py-2 rounded-md text-white font-semibold transition ${
            loading
              ? "bg-blue-400 cursor-not-allowed"
              : "bg-blue-500 hover:bg-blue-600"
          }`}
        >
          {loading ? "Updating..." : "Update Password"}
        </button>

        {/* Back to login */}
        <p
          onClick={() => router.push("/")}
          className="mt-4 text-sm text-gray-700 text-center cursor-pointer"
        >
          Remember your password?{" "}
          <span className="text-blue-500 hover:underline">Log In</span>
        </p>
      </form>
    </div>
  );
}

