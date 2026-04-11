// lib/session-utils.js

/**
 * Returns a canonical, deterministic session ID for a conversation between two users.
 * Sorts usernames alphabetically to ensure `canonicalSessionId("alice", "bob")` and
 * `canonicalSessionId("bob", "alice")` produce identical results ("alice:bob").
 *
 * @param {string} userA
 * @param {string} userB
 * @returns {string} The canonical session ID ("userA:userB" sorted)
 */
export function canonicalSessionId(userA, userB) {
  if (!userA || !userB) {
    throw new Error("canonicalSessionId requires two valid username strings");
  }
  return [userA.trim(), userB.trim()].sort().join(":");
}
