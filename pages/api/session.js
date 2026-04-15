import db from "../../lib/db";
import Session from "../../models/Session";
import { requireAuth } from "../../lib/auth";

export default async function handler(req, res) {
  let auth;
  try {
    auth = requireAuth(req);
  } catch (err) {
    return res.status(err.statusCode || 401).json({ message: err.message });
  }

  try {
    await db();
  } catch (err) {
    console.error("❌ MongoDB connection error:", err);
    return res.status(500).json({ message: "Database connection failed" });
  }

  const { method } = req;

  if (method === "POST") {
    try {
      const payload = req.body;
      if (!payload?.sessionId || !payload?.participants || !payload?.enc) {
        return res.status(400).json({ message: "Missing fields" });
      }

      // Ensure the requesting user is a participant in the session
      if (!payload.participants.includes(auth.username)) {
        return res.status(403).json({ message: "Forbidden: Not a participant in this session" });
      }

      const keyVersion = payload.keyVersion || 1;
      const isRotation = payload.isRotation === true || keyVersion > 1;

      if (isRotation) {
        // BUG-03 FIX: Store enc entries with versioned keys (e.g., "alice:v2") so that
        // previous key versions are preserved and historical messages remain decryptable.
        // The enc map key format is: `{participant}:v{keyVersion}`.
        const setOps = { keyVersion, participants: payload.participants };
        for (const [participant, entry] of Object.entries(payload.enc)) {
          setOps[`enc.${participant}:v${keyVersion}`] = entry;
        }
        const s = await Session.findOneAndUpdate(
          { sessionId: payload.sessionId },
          { $set: setOps },
          { new: true, upsert: true }
        );
        return res.status(200).json({ ok: true, session: s, rotated: true });
      }



      // Initial creation: try to create exclusively to prevent race condition overwrites (H6 fix)
      try {
        const s = await Session.create({
          sessionId: payload.sessionId,
          participants: payload.participants,
          enc: payload.enc,
          keyVersion: 1,
        });
        return res.status(201).json({ ok: true, session: s, created: true });
      } catch (err) {
        if (err.code === 11000) {
          // Session was already created concurrently by partner. Return existing session.
          const existing = await Session.findOne({ sessionId: payload.sessionId }).lean();
          return res.status(200).json({ ok: true, session: existing, created: false });
        }
        throw err;
      }
    } catch (err) {
      console.error("POST /api/session error:", err);
      return res.status(500).json({ message: "Server error" });
    }
  }

  if (method === "GET") {
    try {
      const { sessionId } = req.query;
      if (!sessionId) return res.status(400).json({ message: "sessionId required" });

      const s = await Session.findOne({ sessionId }).lean();
      if (!s) return res.status(404).json({ message: "Session not found" });

      // Verify user is part of the session
      if (!s.participants.includes(auth.username)) {
        return res.status(403).json({ message: "Forbidden: Access denied to session" });
      }

      return res.status(200).json(s);
    } catch (err) {
      console.error("GET /api/session error:", err);
      return res.status(500).json({ message: "Server error" });
    }
  }

  res.setHeader("Allow", ["GET", "POST"]);
  res.status(405).end(`Method ${method} Not Allowed`);
}