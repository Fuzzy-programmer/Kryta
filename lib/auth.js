// lib/auth.js
import jwt from "jsonwebtoken";
import { getJwtSecret } from "./env.js";

/**
 * Extracts and verifies the Bearer JWT token from an HTTP request header.
 * Throws an Error with a `statusCode` property if verification fails.
 * @param {import("next").NextApiRequest} req 
 * @returns {{ id: string, username: string }} The decoded token payload.
 */
export function requireAuth(req) {
  const authHeader = req.headers.authorization || req.headers.Authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.substring(7) : null;

  if (!token) {
    const error = new Error("Authentication required: No token provided");
    error.statusCode = 401;
    throw error;
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    return decoded;
  } catch (err) {
    const error = new Error("Authentication failed: Invalid or expired token");
    error.statusCode = 401;
    throw error;
  }
}
