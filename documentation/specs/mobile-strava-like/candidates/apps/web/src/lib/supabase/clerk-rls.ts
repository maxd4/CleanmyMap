import { auth } from "@clerk/nextjs/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildClerkSupabaseAccessTokenProvider } from "@/lib/clerk-supabase-token";
import { env } from "@/lib/env";
import { hasHttpsProtocol } from "@/lib/security/validation";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";

export async function getSupabaseClerkRlsClient(): Promise<SupabaseClient | null> {
  const { getToken } = await auth();
  const token = await buildClerkSupabaseAccessTokenProvider(getToken)();

  return createRlsClient(token);
}

function createRlsClient(token: string | null): SupabaseClient | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!hasHttpsProtocol(url) || !anonKey || anonKey.length < 20) {
    return null;
  }

  if (!token) {
    if (process.env.NODE_ENV !== "test") {
      console.warn(
        "[Supabase RLS] Clerk session token unavailable; native Clerk/Supabase access is not ready.",
      );
    }
    return null;
  }

  return createClient(url!, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    accessToken: async () => token,
  });
}

/** Only a verified Clerk session JWT can be forwarded as the RLS token. */
export async function getVerifiedNativeClerkRlsSession(request: Request): Promise<
  { ok: true; userId: string; supabase: SupabaseClient } | { ok: false; status: 401 | 503 }
> {
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  const token = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1];
  if (!token) return { ok: false, status: 401 };
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return { ok: false, status: 401 };
  const supabase = createRlsClient(token);
  return supabase ? { ok: true, userId: access.userId, supabase } : { ok: false, status: 503 };
}

export async function requireSupabaseClerkRlsClient(): Promise<SupabaseClient> {
  const client = await getSupabaseClerkRlsClient();

  if (!client) {
    throw new Error(
      "Clerk/Supabase JWT accessToken unavailable for a required RLS flow.",
    );
  }

  return client;
}
