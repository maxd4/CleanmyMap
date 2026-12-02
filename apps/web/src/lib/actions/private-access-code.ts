import { createHmac } from "node:crypto";

export const PRIVATE_ACCESS_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PRIVATE_ACCESS_CODE_LENGTH = 8;
const PRIVATE_ACCESS_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

export function isPrivateAccessCodeFormat(code: string): boolean {
  return PRIVATE_ACCESS_CODE_PATTERN.test(code);
}

export function hashPrivateAccessCode(code: string): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("private_action_code_secret_unavailable");
  return createHmac("sha256", key).update(`cleanmymap-private-action-code:v1:${code}`, "utf8").digest("hex");
}
