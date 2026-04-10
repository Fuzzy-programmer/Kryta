import { useState } from "react";
import { useRouter } from "next/router";
import toast from "react-hot-toast";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import Head from "next/head";

export default function Home() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();

    if (!username.trim() || !password.trim()) {
      toast.error("Please enter username and password");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/users", {
        method: "PUT", // Login uses PUT
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();

      if (res.ok) {
        // Derive password-based wrapping key for IndexedDB
        const encoder = new TextEncoder();
        const dataBuf = encoder.encode(`${password}:${data.username}`);
        const hashBuffer = await crypto.subtle.digest("SHA-256", dataBuf);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const derivedKey = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

        // Store session info & password-derived key
        sessionStorage.setItem("token", data.token);
        sessionStorage.setItem("username", data.username);
        sessionStorage.setItem("derivedKey", derivedKey);

        toast.success("Login successful!");

        // Redirect to chat page
        router.push("/chat");
      } else {

        toast.error(data.message || "Invalid credentials");
      }
    } catch (err) {
      console.error("Login error:", err);
      toast.error("Server error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = () => router.push("/register");
  const handleResetPassword = () => router.push("/forgot_password");

  return (
    <>
    <Head>
      {/* Primary SEO */}
      <title>Kryta – Quantum Secure Chat Platform</title>
      <meta
        name="description"
        content="A privacy first, quantum-secure realtime chat platform that is end-to-end encrypted using post-quantum cryptography, WebAssembly, and modern web technologies."
      />
      <meta
        name="keywords"content="
        end to end encrypted chat,
        post quantum cryptography chat,
        secure messaging app,
        quantum safe messaging,
        privacy first chat application,
        next.js chat app,
        socket.io secure chat,
        webassembly encryption,
        real time secure messaging,
        client side encrypted chat
      "
      />
      <meta name="author" content="Kryta" />

      {/* Mobile / responsiveness */}
      <meta name="viewport" content="width=device-width, initial-scale=1" />

      {/* Open Graph (social sharing) */}
      <meta property="og:title" content="Kryta – Quantum Secure Chat Platform" />
      <meta
        property="og:description"
        content="Secure chats with post quantum algorithms. End to end encrypted, privacy first."
      />
      <meta property="og:type" content="website" />

      {/* Favicon */}
      <link rel="icon" href="/favicon.ico" />
    </Head>

    <div className="flex items-center justify-center h-screen bg-gray-100">
      <div className="bg-white p-8 rounded-2xl shadow-md w-96 border border-gray-200">
        <h1 className="text-2xl font-bold mb-6 text-center text-gray-800">
          Welcome Back <span className="text-blue-500">:)</span>
          {/* Subtitle / Tagline */}
          <p className="mt-3 text-sm text-gray-500">
            Chat freely. <span className="font-bold text-gray-700">Kryta</span> keeps it encrypted.
          </p>
        </h1>

        <form className="flex flex-col" onSubmit={handleLogin}>
          <input
            type="text"
            placeholder="Username"
            className="border border-gray-400 p-2 mb-4 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />

          <div className="relative mb-4">
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              className="w-full border border-gray-400 p-2 pr-10 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <span
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 transform -translate-y-1/2 cursor-pointer text-gray-500"
            >
              {showPassword ? <FaEyeSlash /> : <FaEye />}
            </span>
          </div>

          <p
            onClick={handleResetPassword}
            className="mb-4 text-xs text-gray-600 text-right hover:text-blue-600 transition cursor-pointer"
          >
            Reset Password?
          </p>

          <button
            type="submit"
            disabled={loading}
            className={`${
              loading ? "bg-blue-400" : "bg-blue-500 hover:bg-blue-600"
            } text-white p-2 rounded-md font-semibold transition duration-200`}
          >
            {loading ? "Logging in..." : "Login"}
          </button>

          <p
            onClick={handleRegister}
            className="mt-4 text-sm text-gray-700 text-center cursor-pointer"
          >
            Don&apos;t have an account?{" "}
            <span className="text-blue-500 hover:underline">Sign Up</span>
          </p>
        </form>
      </div>
    </div>
    </>
  );
}
