import db from "../../lib/db";
import Message from "../../models/Message";
import User from "../../models/Users";
import { getIO, getSocketIdByUsername, getPresenceSnapshot } from "../../lib/socket";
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
    console.error("❌ Database connection failed:", err);
    return res.status(500).json({ message: "Database connection failed" });
  }

  const { method } = req;

  switch (method) {
    case "POST": {
      try {
        // Derived from authenticated payload to prevent identity spoofing
        const senderUsername = auth.username;

        const {
          receiverUsername,
          sessionId,
          messageIndex,
          keyVersion,
          iv,
          ciphertext,
          text,
        } = req.body;

        if (!receiverUsername || (!ciphertext && !text)) {
          return res.status(400).json({ message: "Missing required fields" });
        }

        const [sender, receiver] = await Promise.all([
          User.findOne({ username: senderUsername }),
          User.findOne({ username: receiverUsername }),
        ]);

        if (!sender || !receiver) {
          return res.status(404).json({ message: "User not found" });
        }

        const newMessage = await Message.create({
          sender: sender._id,
          receiver: receiver._id,
          text: text?.trim() || "",
          sessionId: sessionId || null,
          messageIndex: messageIndex || Date.now(),
          keyVersion: keyVersion || 1,
          iv: iv || null,
          ciphertext: ciphertext || null,
          seen: false,
        });

        const populated = await Message.findById(newMessage._id)
          .populate("sender", "username")
          .populate("receiver", "username")
          .lean();

        try {
          const io = getIO();
          const receiverSid = getSocketIdByUsername(receiverUsername);

          const payload = {
            id: populated._id.toString(),
            sender: populated.sender.username,
            receiver: populated.receiver.username,
            sessionId: populated.sessionId,
            messageIndex: populated.messageIndex,
            keyVersion: populated.keyVersion,
            iv: populated.iv,
            ciphertext: populated.ciphertext,
            text: populated.text,
            createdAt: populated.createdAt,
            seen: populated.seen,
          };

          if (receiverSid) {
            io.to(receiverSid).emit("message:new", payload);
          }
        } catch (err) {
          console.warn("⚠️ Socket.IO emit skipped:", err.message);
        }

        return res.status(201).json({
          message: "Message stored",
          data: populated,
        });
      } catch (error) {
        console.error("Error saving message:", error);
        return res.status(500).json({ message: "Server error" });
      }
    }

    case "GET": {
      try {
        const { user1, user2, recent } = req.query;

        if (recent && user1) {
          if (auth.username !== user1) {
            return res.status(403).json({ message: "Forbidden: Cannot fetch recent chats for another user" });
          }

          const user = await User.findOne({ username: user1 });
          if (!user) return res.status(404).json({ message: "User not found" });

          const recentMessages = await Message.find({
            $or: [{ sender: user._id }, { receiver: user._id }],
          })
            .populate("sender", "username")
            .populate("receiver", "username")
            .sort({ updatedAt: -1 })
            .lean();

          const partners = new Map();
          for (const msg of recentMessages) {
            const partner = msg.sender.username === user1 ? msg.receiver : msg.sender;
            if (!partners.has(partner.username)) {
              partners.set(partner.username, partner);
            }
          }

          const partnerUsernames = Array.from(partners.keys());

          // Batch query all partner User documents at once (M8 fix: eliminates N+1 query loop)
          const partnerUsers = await User.find({ username: { $in: partnerUsernames } }).lean();
          const partnerUserMap = new Map(partnerUsers.map((u) => [u.username, u]));

          const unseenCounts = await Message.aggregate([
            { $match: { receiver: user._id, seen: false } },
            { $group: { _id: "$sender", count: { $sum: 1 } } },
          ]);

          const countMap = new Map(unseenCounts.map((c) => [String(c._id), c.count]));
          const presence = getPresenceSnapshot();

          const partnerList = partnerUsernames.map((uname) => {
            const partnerUser = partnerUserMap.get(uname);
            return {
              username: uname,
              unseen: partnerUser ? countMap.get(String(partnerUser._id)) || 0 : 0,
              online: !!presence[uname],
              socketId: presence[uname] || null,
            };
          });

          return res.status(200).json(partnerList);
        }

        if (!user1 || !user2) {
          return res.status(400).json({ message: "Missing user parameters" });
        }

        if (auth.username !== user1 && auth.username !== user2) {
          return res.status(403).json({ message: "Forbidden: Access denied to conversation" });
        }

        const [userA, userB] = await Promise.all([
          User.findOne({ username: user1 }),
          User.findOne({ username: user2 }),
        ]);

        if (!userA || !userB) {
          return res.status(404).json({ message: "User not found" });
        }

        // Side-effect free GET handler (H5 fix: removed Message.updateMany side effect)
        const messages = await Message.find({
          $or: [
            { sender: userA._id, receiver: userB._id },
            { sender: userB._id, receiver: userA._id },
          ],
        })
          .populate("sender", "username")
          .populate("receiver", "username")
          .sort({ createdAt: 1 })
          .lean();

        return res.status(200).json(messages);
      } catch (error) {
        console.error("Error fetching chat history:", error);
        return res.status(500).json({ message: "Server error" });
      }
    }

    default:
      res.setHeader("Allow", ["POST", "GET"]);
      return res.status(405).end(`Method ${method} Not Allowed`);
  }
}

