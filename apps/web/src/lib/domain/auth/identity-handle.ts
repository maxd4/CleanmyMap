export function buildFallbackHandle(userId: string): string {
  // Use only the stable identity input and produce a valid candidate even for
  // short, punctuation-heavy, or non-ASCII Clerk IDs. Availability is checked
  // by the caller before this value is persisted.
  let hash = 0x811c9dc5;
  for (const character of userId) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return `user_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
