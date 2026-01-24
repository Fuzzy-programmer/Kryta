# 💬 Kryta – Post-Quantum Secure Real-Time Chat Web App

🔐 **Live Demo:** [Kryta](https://kryta.onrender.com/)

Kryta is a modern one-to-one real-time chat application designed with **post-quantum security** in mind.  
It combines **CRYSTALS-Kyber (PQC)**, **AES-256-GCM**, and **WebAssembly-based cryptography** to deliver end-to-end encrypted messaging that is resistant to both classical and quantum attacks.

## 🧭 Project Overview

Kryta demonstrates a secure, real-time chat flow:
- Register and login users (JWT auth).
- Store user profiles and message history in MongoDB.
- Deliver messages instantly via Socket.IO with presence & typing indicators.
- Use a hybrid post-quantum KEM (WASM Kyber wrapper) + AES-GCM to protect session keys and messages.
- The app combines REST APIs for persistence and Socket.io for real-time bi-directional communication.




## 🏗️ Architecture Overview
``` text
``` text
Assignment_5/
├── package.json              # Project metadata and dependencies
├── next.config.mjs           # Next.js configuration
├── .env.local                # Environment variables (MongoDB URI, PORT, secrets)
├── styles/                   # CSS or global styles
│   └── globals.css
├── lib/                      # Helper modules
│   ├── db.js                 # MongoDB connection logic
|   ├── crypto-utils.js
|   ├── wasmLoader.js
│   └── socket.js             # Socket.io server logic
├── models/
|   ├─  Session.js
│   ├── User.js               # UserSchema from mongodb
│   └── Message.js 	          # MessageSchema from mongodb
├── pages/                    # Next.js pages (frontend + backend API)
|   ├── _app.js		          # Apply global css to all the pages
│   ├── index.js              # Homepage / login page
│   ├── chat.js               # Chat UI page (frontend)
|   ├── register.js	          # Register a new user
|   ├── forgot_password.js    # Forgot Password
│   └── api/                  # Backend API routes
|       ├─ messages/          # Message Seen/Unseen feature
|       |    └─ mark-seen.js
|       ├── session.js
│       ├── users.js          # User signup/login API
│       ├── messages.js       # Fetch/save chat messages API
│       └── socket.js         # API route for Socket.io server (development)
├── components/               # Reusable React components
│   ├── MessageBubble.js
│   ├── ChatInput.js
│   └── UserList.js
├── hooks/                    # React custom hooks
|   ├── useSessionManager.js
|   ├── useCrypto.js
│   └── useSocket.js          # Hook for Socket.io client connection
├── public/                   # Public module for app interface images
|   ├── kyber.js
|   ├── kyber.wasm
│   └── screenshots/
|       ├── MessageBubble.js
│       ├── ChatInput.js
│       └── UserList.js
├── server.js
├── package-lock.json
├── postcss.config.cjs
├── tailwind.config.cjs
└── README.md                 # Project description
```


## 🧰 Technologies Used
| Category                    | Technology                     | Purpose                                             |
| --------------------------- | ------------------------------ | --------------------------------------------------- |
| **Frontend**                | Next.js (React + SSR)          | UI rendering, routing, and API integration          |
| **Backend**                 | Node.js (Next.js API Routes)   | REST APIs, session handling, and business logic     |
| **Database**                | MongoDB + Mongoose             | Persistent storage for users, messages, sessions    |
| **Real-time**               | Socket.IO                      | Real-time messaging, typing indicators, presence    |
| **Auth**                    | JWT (JSON Web Tokens)          | Stateless user authentication                       |
| **Styling**                 | Tailwind CSS                   | Responsive, modern UI styling                       |
| **Cryptography (PQC)**      | **liboqs (Open Quantum Safe)** | Post-quantum secure Key Encapsulation Mechanisms    |
| **PQC Algorithm**           | **CRYSTALS-Kyber (Kyber-512)** | Quantum-resistant key exchange (KEM)                |
| **Symmetric Crypto**        | **AES-256-GCM**                | Message encryption with confidentiality + integrity |
| **Key Derivation**          | **HKDF (SHA-256)**             | Deriving master keys and per-message AES keys       |
| **Web Crypto API**          | Browser SubtleCrypto           | AES-GCM, HKDF, random IV generation                 |
| **WASM Engine**             | Emscripten                     | Compiling liboqs C code → WebAssembly               |
| **Client Crypto Runtime**   | WebAssembly (WASM)             | Running PQC cryptography securely in-browser        |
| **Secure Storage (Client)** | IndexedDB (Encrypted)          | Encrypted storage of PQC private keys locally       |
| **Build Toolchain**         | Emscripten + Clang             | Cross-compiling C PQC code for web environments     |

---

## 🧠 Why This Matters

This application uses **post-quantum cryptography (PQC)** via **liboqs** and the **CRYSTALS-Kyber** algorithm to ensure secure communication even against future quantum-capable adversaries.

Traditional public-key systems such as RSA and ECC are vulnerable to quantum attacks. By adopting Kyber, a NIST-selected post-quantum key encapsulation mechanism, this project demonstrates a **future-proof encryption design**.

Public-key cryptographic operations are executed using **WebAssembly (WASM)** compiled from optimized C implementations, while high-performance symmetric encryption is handled using the browser’s **Web Crypto API (AES-256-GCM)**.  
This **hybrid encryption model** follows modern security standards used in systems like TLS, Signal, and WhatsApp.

---

## 🔐 Cryptography Stack Summary
| Layer                  | Algorithm          | Role                                         |
| ---------------------- | ------------------ | -------------------------------------------- |
| **Key Exchange**       | Kyber-512 (liboqs) | Establish shared secrets securely (PQC-safe) |
| **Session Key**        | HKDF-SHA256        | Derive master session key                    |
| **Message Encryption** | AES-256-GCM        | Encrypt individual messages                  |
| **Integrity**          | AES-GCM Auth Tag   | Prevent tampering                            |
| **Randomness**         | WebCrypto RNG      | Secure IV and key generation                 |

---

## ⚙️ Installation & Running Locally

### 🧩 Prerequisites
| Tool                                                      | Description                               | Version |
| --------------------------------------------------------- | ----------------------------------------- | ------- |
| [Node.js](https://nodejs.org/)                            | JavaScript runtime for backend            | >= 18.x |
| [MongoDB](https://www.mongodb.com/try/download/community) | Database for storing user data & messages | Latest  |
| **WASM Engine**  | Emscripten                       | Latest |
| [Open Quantum Safe (liboqs)](https://openquantumsafe.org/liboqs/) | Liboqs library | Latest |


### 1️⃣ Clone the repository
```bash
git clone https://github.com/Fuzzy-programmer/Kryta.git
cd Kryta
```
### 2️⃣ Install dependencies

```bash
npm install
```
### 3️⃣ Configure environment variables
Create a .env.local file in the project root:
```bash
MONGO_URI={mongodblink}

# For offline (organization LAN) set USE_ONLINE_DB=false

# For online
USE_ONLINE_DB=true
PORT=3000
JWT_SECRET={your-very-secure-secret}
```

### 4️⃣ Run in development
```bash
npm run build
npm start
```

### 5️⃣ Open in browser
Visit:
👉 http://localhost:3000


## 🖼️ Screenshots
### 📸 Login Interface
![login](./public/screenshots/login.png)
### 📸 Register Interface
![register](./public/screenshots/register.png)
### 📸 Forgot Password Interface
![forgotpwd](./public/screenshots/forgotpassword.png)
### 📸 Chat Interface
![Chat](./public/screenshots/chat.png)
### 📸 Mongodb
![mongo](./public/screenshots/mongo.png)

---

## 🌐 Deployment

The application is deployed on a production environment with:

- Server-side rendering via Next.js
- MongoDB for persistent encrypted message storage
- WebSocket-based real-time communication
- Client-side WebAssembly for post-quantum cryptography

The hosted version demonstrates real-world feasibility of **post-quantum secure messaging in the browser**.

---

## 📚 Learning Outcomes

Through this project, we gained practical experience and deep understanding of:

- Implementing **end-to-end encryption (E2EE)** in a real-time web application.
- Using **post-quantum cryptography (PQC)** with CRYSTALS-Kyber via **liboqs** to protect against future quantum attacks.
- Building a **hybrid encryption system** combining PQC key exchange and AES-GCM symmetric encryption.
- Compiling C cryptographic libraries to **WebAssembly (WASM)** using Emscripten and integrating them into a Next.js frontend.
- Understanding the separation of concerns between **Server-Side Rendering (SSR)** and **client-side cryptographic execution**.
- Designing secure key lifecycles where **private keys never leave the client device**.
- Managing real-time communication using **Socket.IO** while preserving encrypted message confidentiality.
- Structuring scalable backend APIs with **Next.js API routes and MongoDB**.
- Applying modern frontend practices using **React, Tailwind CSS**, and efficient state management.
- Deploying a full-stack, security-focused web application in a production environment.

This project strengthened our understanding of modern cryptographic design principles and secure web application architecture.


## 📜 License
This project is licensed under the MIT License.  
See the [LICENSE](LICENSE) file for details.

---