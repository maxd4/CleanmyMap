const PRIVATE_ACCESS_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PRIVATE_ACCESS_CODE_LENGTH = 8;

export function createPrivateAccessCode(): string {
  const bytes = new Uint8Array(PRIVATE_ACCESS_CODE_LENGTH);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => PRIVATE_ACCESS_CODE_ALPHABET[byte & 31]).join("");
}
