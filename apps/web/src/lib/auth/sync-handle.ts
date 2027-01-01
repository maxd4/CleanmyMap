import type { User } from "@clerk/nextjs/server";
import { createHash } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { buildFallbackHandle } from "@/lib/domain/auth/identity-handle";

const MAX_HANDLE_LENGTH = 30;
const HANDLE_CANDIDATE_ATTEMPTS = 8;
const RESERVED_PUBLIC_HANDLES = new Set([
  "admin", "api", "auth", "cleanmymap", "support", "system", "user",
]);

function normalizeHandleSegment(value: string): string {
  let normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    ;
  while (normalized.includes("__")) normalized = normalized.replaceAll("__", "_");
  while (normalized.startsWith("_")) normalized = normalized.slice(1);
  while (normalized.endsWith("_")) normalized = normalized.slice(0, -1);
  return normalized.slice(0, MAX_HANDLE_LENGTH);
}

function isValidHandleCandidate(handle: string): boolean {
  return handle.length >= 3
    && handle.length <= MAX_HANDLE_LENGTH
    && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(handle)
    && !RESERVED_PUBLIC_HANDLES.has(handle);
}

async function isHandleAvailable(
  supabase: ReturnType<typeof getSupabaseAdminClient>,
  handle: string,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("handle", handle)
    .neq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (data) return false;

  const { data: reservedData, error: reservedError } = await supabase
    .from("profiles")
    .select("id")
    .eq("previous_handle", handle)
    .gt("previous_handle_expires_at", new Date().toISOString())
    .neq("id", userId)
    .maybeSingle();
  if (reservedError) throw reservedError;
  return !reservedData;
}

export async function resolveUniqueHandle(
  supabase: ReturnType<typeof getSupabaseAdminClient>,
  user: Pick<User, "id" | "username">,
  existingHandle: string | null,
): Promise<string> {
  const preservedHandle = existingHandle?.trim() ?? "";
  if (preservedHandle.length > 0) return preservedHandle;
  const baseHandleSource = user.username?.trim() || buildFallbackHandle(user.id);
  const normalizedBaseHandle = normalizeHandleSegment(baseHandleSource);
  const fallbackHandle = buildFallbackHandle(user.id);
  const baseHandle = isValidHandleCandidate(normalizedBaseHandle)
    ? normalizedBaseHandle
    : fallbackHandle;
  if (await isHandleAvailable(supabase, baseHandle, user.id)) return baseHandle;

  // Clerk user IDs are the stable identity input; names, email addresses and
  // usernames can change or collide. A digest keeps the suffix within the
  // public handle limit without truncating the identity input first.
  const identitySuffix = createHash("sha256").update(user.id).digest("hex").slice(0, 16);
  const compactBase = baseHandle.slice(0, MAX_HANDLE_LENGTH - identitySuffix.length - 1);
  for (let attempt = 0; attempt < HANDLE_CANDIDATE_ATTEMPTS; attempt += 1) {
    const attemptSuffix = attempt === 0 ? identitySuffix : `${identitySuffix}${attempt}`;
    const candidate = normalizeHandleSegment(
      `${compactBase.slice(0, MAX_HANDLE_LENGTH - attemptSuffix.length - 1)}_${attemptSuffix}`,
    );
    if (await isHandleAvailable(supabase, candidate, user.id)) return candidate;
  }

  throw new Error("Unable to resolve an available handle for the authenticated Clerk user");
}
