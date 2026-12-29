import { auth } from "@clerk/nextjs/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildClerkSupabaseAccessTokenProvider } from "@/lib/clerk-supabase-token";
import { env } from "@/lib/env";
import { hasHttpsProtocol } from "@/lib/security/validation";

export async function getSupabaseClerkRlsClient(): Promise<SupabaseClient | null> {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!isAllowedSupabaseUrl(url) || !anonKey || anonKey.length < 20) {
    return null;
  }

  let getToken: Awaited<ReturnType<typeof auth>>["getToken"];
  try {
    ({ getToken } = await auth());
  } catch {
    throw new SupabaseClerkRlsUnavailableError("CLERK_AUTH_CONTEXT_ERROR");
  }
  const token = await buildClerkSupabaseAccessTokenProvider(getToken)();

  if (!token) {
    if (process.env.NODE_ENV !== "test") {
      console.warn(
        "[Supabase RLS] Clerk session token unavailable; native Clerk/Supabase access is not ready.",
      );
    }
    return null;
  }

  return createSupabaseClerkRlsClient(token);
}

/** Builds the same RLS client for a previously verified native Clerk JWT. */
export function createSupabaseClerkRlsClient(token: string): SupabaseClient | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!isAllowedSupabaseUrl(url) || !anonKey || anonKey.length < 20 || !token.trim()) return null;
  return createClient(url!, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    accessToken: async () => token,
  });
}

export async function requireSupabaseClerkRlsClient(): Promise<SupabaseClient> {
  const client = await getSupabaseClerkRlsClient();

  if (!client) {
    if (!isAllowedSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL)) {
      throw new SupabaseClerkRlsUnavailableError("SUPABASE_URL_REJECTED");
    }
    if (!env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY.length < 20) {
      throw new SupabaseClerkRlsUnavailableError("SUPABASE_ANON_KEY_UNAVAILABLE");
    }
    throw new SupabaseClerkRlsUnavailableError("CLERK_SESSION_TOKEN_UNAVAILABLE");
  }

  return client;
}

class SupabaseClerkRlsUnavailableError extends Error {
  constructor(readonly code: string) {
    super("Clerk/Supabase RLS client is unavailable.");
    this.name = "SupabaseClerkRlsUnavailableError";
  }
}

function isAllowedSupabaseUrl(value: string | undefined): boolean {
  if (hasHttpsProtocol(value)) return true;
  if (
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
    process.env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY"
  ) return false;
  try {
    const url = new URL(value ?? "");
    return url.protocol === "http:" && url.port === "54321" && ["127.0.0.1", "localhost"].includes(url.hostname);
  } catch {
    return false;
  }
}
