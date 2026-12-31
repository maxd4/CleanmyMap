import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const NEWSLETTER_UNSUBSCRIBE_TOKEN_TTL_MS = 30 * 60 * 1000;

function emailFingerprint(email: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`newsletter-unsubscribe-email:${email}`, "utf8")
    .digest("base64url");
}

function signaturesMatch(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual, "base64url");
  const expectedBytes = Buffer.from(expected, "base64url");
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export function createNewsletterUnsubscribeToken(email: string, secret: string, now = Date.now()): string {
  const expiresAt = now + NEWSLETTER_UNSUBSCRIBE_TOKEN_TTL_MS;
  const payload = `${expiresAt}.${emailFingerprint(email, secret)}.${randomBytes(16).toString("base64url")}`;
  const signature = createHmac("sha256", secret).update(payload, "utf8").digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyNewsletterUnsubscribeToken(
  token: string,
  secret: string,
  now = Date.now(),
): { emailFingerprint: string } | null {
  if (token.length > 256) return null;
  const [expiresAtValue, fingerprint, nonce, signature, extra] = token.split(".");
  const expiresAt = Number(expiresAtValue);
  if (extra !== undefined || !Number.isSafeInteger(expiresAt) || expiresAt <= now) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(fingerprint ?? "") || !/^[A-Za-z0-9_-]{22}$/.test(nonce ?? "")) return null;

  const payload = `${expiresAtValue}.${fingerprint}.${nonce}`;
  const expectedSignature = createHmac("sha256", secret).update(payload, "utf8").digest("base64url");
  if (!signaturesMatch(signature ?? "", expectedSignature)) return null;
  return { emailFingerprint: fingerprint };
}

export function newsletterUnsubscribeTokenMatchesEmail(
  tokenFingerprint: string,
  email: string,
  secret: string,
): boolean {
  return signaturesMatch(tokenFingerprint, emailFingerprint(email, secret));
}
