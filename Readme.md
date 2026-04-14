# 💬 Kryta – Post-Quantum Secure Real-Time Chat Platform

🔐 **Live Demo:** [Kryta](https://kryta.onrender.com/)

Kryta is a modern one-to-one real-time chat application engineered with **post-quantum security** at its core. It combines **NIST-selected CRYSTALS-Kyber-512 (PQC)**, **AES-256-GCM**, and a **WebAssembly-based crypto runtime** to deliver end-to-end encrypted messaging resistant to both classical and quantum attacks.

---

## 🧭 Project Overview

Kryta demonstrates a zero-trust, post-quantum secure chat flow:
- **Stateless JWT Authorization**: All REST API routes and Socket.IO connection handshakes are cryptographically verified via JWT.
- **Client-Side WASM Cryptography**: Public-key operations (Kyber-512 KEM) execute in a WebAssembly sandbox inside the browser.
- **Password-Derived Local Wrapping**: Kyber private keys stored in IndexedDB are encrypted at rest using PBKDF2 (100,000 iterations + SHA-256 + 16-byte random salt) derived from user passwords.
- **WASM Heap Safety & RAM Zeroization**: Bounds-checked linear heap writes eliminate buffer overflows, while WASM RAM zeroization (`wipeWasmIdentity()`) cleanses private key bytes from memory.
- **Dynamic Key Rotation**: Session master keys automatically rotate every 5 minutes tagged with dynamic `keyVersion` tracking.
- **Real-Time Synchronization**: Instant message delivery, online presence, and typing indicators powered by Socket.IO.
- **Production Node Server**: Unified entry point (`server.js`) attaching WebSockets to the HTTP server at boot.

---

## 🏗️ System Architecture

```mermaid
graph TD
    ClientA["Client A (Browser)"] <-->|WebSocket Real-Time| SocketServer["Socket.IO Server (Node.js / server.js)"]
    ClientB["Client B (Browser)"] <-->|WebSocket Real-Time| SocketServer
    
    ClientA <-->|REST API + Bearer JWT| NextAPI["Next.js API Routes (/api)"]
    ClientB <-->|REST API + Bearer JWT| NextAPI
    
    NextAPI <-->|Mongoose ODM| MongoDB[(MongoDB Database)]
    
    subgraph ClientCrypto ["Client-Side Security Sandbox (Browser)"]
        WASM["WebAssembly Runtime (Kyber-512 KEM)"]
        WebCrypto["Web Crypto API (AES-256-GCM & PBKDF2)"]
        IndexedDB[("Encrypted Local Key Store (IndexedDB)")]
        RAMZero["RAM Memory Zeroization (wipeWasmIdentity)"]
    end
    
    ClientA --- ClientCrypto
    ClientB --- ClientCrypto
```

---

## 🧰 Technologies & Cryptographic Stack

| Layer | Technology / Algorithm | Purpose |
|---|---|---|
| **Frontend** | Next.js (React + SSR), Tailwind CSS | UI rendering, responsive routing, state management |
| **Backend** | Node.js (Next.js API Routes + Custom Server) | REST endpoints, authentication, and database queries |
| **Database** | MongoDB + Mongoose ODM | Persistent storage for users, encrypted sessions, and message metadata |
| **Real-Time** | Socket.IO (Authenticated Handshakes) | Real-time message relay, presence events, and typing indicators |
| **Auth Engine** | JWT (JSON Web Tokens) + Bcrypt | Stateless user authentication and route authorization |
| **Post-Quantum Crypto** | **CRYSTALS-Kyber (Kyber-512)** | Quantum-resistant Key Encapsulation Mechanism (KEM) |
| **Symmetric Cipher** | **AES-256-GCM** | Authenticated Encryption with Associated Data (AEAD) |
| **Key Derivation** | **HKDF (SHA-256) & PBKDF2** | Master key expansion and local private key wrapping |
| **WASM Engine** | Emscripten + C Bridge | Running compiled liboqs PQC cryptography in browser WebAssembly |
| **Local Storage** | Browser IndexedDB | Encrypted at-rest storage of PQC private keys |

---

## 🛡️ Security Highlights & Design Principles

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      KRYTA SECURITY HARDENING                           │
├───────────────────────────────────┬─────────────────────────────────────┤
│ ⚛️ Post-Quantum Kyber-512 KEM     │ 🛡️ Strict JWT Bearer Auth on APIs   │
│ 🔐 PBKDF2 Password Key Wrapping   │ 🚫 WASM Heap Buffer Bounds Checks   │
│ 🧹 RAM Memory Zeroization         │ ⚡ Dynamic Key Versioning (v1, v2)  │
│ 🚀 Unified Production `server.js` │ 🔒 Anti-XSS & HTTP Security Headers │
└───────────────────────────────────┴─────────────────────────────────────┘
```

1. **Zero-Knowledge Private Keys**: The backend server *never* sees or receives unencrypted private keys. Private keys stay inside client-side IndexedDB encrypted with user password hashes.
2. **Memory Hygiene (RAM Zeroization)**: `wipeWasmIdentity()` fills WASM linear memory heap buffers with zeros immediately after key generation and upon user logout/unmount.
3. **Canonical Session IDs**: Session IDs are deterministically ordered (`[userA, userB].sort().join(":")`) to prevent split session states between participants.
4. **Defense-in-Depth against XSS**: HTTP security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-XSS-Protection: 1; mode=block`) and React string escaping block script injection.

---

## ⚙️ Installation & Running Locally

### 🧩 Prerequisites
- **Node.js**: `>= 18.x`
- **MongoDB**: Local MongoDB instance or MongoDB Atlas connection string

---

### 1️⃣ Clone the repository
```bash
git clone https://github.com/Fuzzy-programmer/Kryta.git
cd Kryta
```

---

### 2️⃣ Install dependencies
```bash
npm install
```

---

### 3️⃣ Configure Environment Variables
Create a `.env.local` file in the project root:

```env
MONGO_URI=mongodb://localhost:27017/kryta
USE_ONLINE_DB=false
PORT=3000
JWT_SECRET=your_super_secret_jwt_key_here
```

---

### 4️⃣ Run in Development Mode
```bash
npm run dev
```

Visit:
👉 `http://localhost:3000`

---

### 5️⃣ Run in Production Mode
To build and start the standalone production server (`server.js`):

```bash
# Build the optimized production application
npm run build

# Start the production server
npm start
```

---

## 🖼️ Screenshots

| Interface | Screenshot |
|---|---|
| **Login** | ![login](./public/screenshots/login.png) |
| **Register** | ![register](./public/screenshots/register.png) |
| **Forgot / Change Password** | ![forgotpwd](./public/screenshots/forgotpassword.png) |
| **Real-Time Chat Window** | ![Chat](./public/screenshots/chat.png) |

---

## 🤝 How to Contribute

We welcome community contributions! Here are areas where you can help enhance Kryta:

### 🌟 Contribution Ideas & Roadmap
1. 🚀 **Redis Adapter for Socket.IO**:
   - Implement `@socket.io/redis-adapter` in `lib/socket.js` to enable horizontal scaling across multiple server instances behind a load balancer.
2. 🧪 **Automated E2E Test Suite**:
   - Add Playwright or Cypress integration tests covering user registration, login, message encryption, and read receipts.
3. 📧 **Out-of-Band Email OTP Password Reset**:
   - Integrate Nodemailer / SendGrid to support self-service email OTP password resets alongside the current password identity proof flow.
4. 📦 **Base64 Public Key Storage Migration**:
   - Optimize database storage in `models/Users.js` by migrating `publicKey` from `[Number]` arrays to base64 strings.

---

### 📥 Submitting a Pull Request (PR)

1. **Fork the Repository**: Click the **Fork** button on GitHub.
2. **Create a Feature Branch**:
   ```bash
   git checkout -b feature/amazing-feature
   ```
3. **Commit your changes**:
   ```bash
   git commit -m "feat: add Redis adapter for multi-instance socket scaling"
   ```
4. **Push to the branch**:
   ```bash
   git push origin feature/amazing-feature
   ```
5. **Open a Pull Request**: Submit your PR on GitHub with a description of your changes.

---

## 📜 License
This project is licensed under the **MIT License**. See the [LICENSE](LICENSE) file for details.