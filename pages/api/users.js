import db from "../../lib/db";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../../models/Users";
import { getIO, getPresenceSnapshot } from "../../lib/socket";
import { getJwtSecret } from "../../lib/env";
import { requireAuth } from "../../lib/auth";

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default async function handler(req, res) {
  try {
    await db(); // ensure DB connection
  } catch (err) {
    console.error("❌ MongoDB connection error:", err);
    return res.status(500).json({ message: "Database connection failed" });
  }

  const { method } = req;

  // BUG-05 FIX: Require JWT authentication for GET (user list).
  // POST (register) and PUT (login) remain public by necessity.
  // PATCH (password change) uses currentPassword proof instead of JWT,
  // since users on /forgot_password are not logged in.
  if (method === "GET") {
    try {
      req.auth = requireAuth(req);
    } catch (err) {
      return res.status(err.statusCode || 401).json({ message: err.message });
    }
  }

  switch (method) {
    /**
     * 🧩 REGISTER (POST /api/users)
     */
    case "POST":
      try {
        const { username, password, publicKey } = req.body;
        if (!username || !password)
          return res.status(400).json({ message: "Username and password are required" });

        const existingUser = await User.findOne({ username: username.trim() });
        if (existingUser)
          return res.status(400).json({ message: "Username already exists" });

        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = new User({
          username: username.trim(),
          password: hashedPassword,
          publicKey: publicKey,
          online: false,
          socketId: null,
        });
        await newUser.save();

        // Broadcast to all connected clients (update user list)
        try {
          const io = getIO();
          io.emit("users:changed");
        } catch (err) {
          console.warn("⚠️ Socket.IO not initialized yet, skipping emit");
        }

        return res.status(201).json({ message: "User registered successfully" });
      } catch (err) {
        console.error("POST /api/users error:", err);
        return res.status(500).json({ message: "Server error" });
      }

    /**
     * 🧩 LOGIN (PUT /api/users)
     */
    case "PUT":
      try {
        const { username, password } = req.body;
        if (!username || !password)
          return res.status(400).json({ message: "Username and password are required" });

        const user = await User.findOne({ username: username.trim() });
        const isMatch = user ? await bcrypt.compare(password, user.password) : false;

        // Prevent username enumeration by returning generic 401 response
        if (!user || !isMatch) {
          return res.status(401).json({ message: "Invalid username or password" });
        }

        const token = jwt.sign(
          { id: user._id, username: user.username },
          getJwtSecret(),
          { expiresIn: "1d" }
        );

        // Mark as recently active
        await User.findByIdAndUpdate(user._id, { lastSeen: new Date() });

        return res.status(200).json({
          message: "Login successful",
          token,
          username: user.username,
        });
      } catch (err) {
        console.error("PUT /api/users error:", err);
        return res.status(500).json({ message: "Server error" });
      }

    /**
     * 🧩 CHANGE PASSWORD (PATCH /api/users)
     * Requires currentPassword proof of identity to prevent account takeover (C1 fix)
     */
    case "PATCH":
      try {
        const { username, currentPassword, newPassword } = req.body;
        if (!username || !currentPassword || !newPassword) {
          return res.status(400).json({ message: "Username, current password, and new password are required" });
        }

        const user = await User.findOne({ username: username.trim() });
        if (!user) {
          return res.status(401).json({ message: "Invalid credentials" });
        }

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
          return res.status(401).json({ message: "Invalid credentials" });
        }

        if (newPassword.length < 6) {
          return res.status(400).json({ message: "New password must be at least 6 characters" });
        }

        user.password = await bcrypt.hash(newPassword, 10);
        await user.save();

        return res.status(200).json({ message: "Password updated successfully" });
      } catch (err) {
        console.error("PATCH /api/users error:", err);
        return res.status(500).json({ message: "Server error" });
      }

    /**
     * 🧩 FETCH ALL USERS (GET /api/users or /api/users?q=search)
     */
    case "GET":
      try {
        const { q, username } = req.query;

        // If username is provided, return only the public key
        if (username) {
          const user = await User.findOne({ username: username.trim() }).select("publicKey").lean();
          if (!user) return res.status(404).json({ message: "User not found" });

          return res.status(200).json({ username: user.username, publicKey: user.publicKey });
        }

        const filter = q
          ? { username: { $regex: escapeRegex(q.trim()), $options: "i" } }
          : {};

        // Fetch all users except password
        const users = await User.find(filter).select("-password").lean();

        // Merge socket presence (check both in-memory map and MongoDB persistent status)
        const presence = getPresenceSnapshot();
        const merged = users.map((u) => ({
          ...u,
          online: !!presence[u.username] || u.online === true,
          socketId: presence[u.username] || u.socketId || null,
        }));




        // Sort online users first for better UX
        merged.sort((a, b) => b.online - a.online);

        return res.status(200).json(merged);
      } catch (err) {
        console.error("GET /api/users error:", err);
        return res.status(500).json({ message: "Server error" });
      }

    default:
      res.setHeader("Allow", ["GET", "POST", "PUT", "PATCH"]);
      return res.status(405).end(`Method ${method} Not Allowed`);
  }
}

