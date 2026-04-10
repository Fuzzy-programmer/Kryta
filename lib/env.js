// lib/env.js

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      "FATAL: JWT_SECRET environment variable is missing. Provide JWT_SECRET in environment or .env file."
    );
  }
  return secret;
}
