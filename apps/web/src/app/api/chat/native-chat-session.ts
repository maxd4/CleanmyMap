import { NextResponse } from "next/server";
import { getCurrentUserIdentity } from "@/lib/authz";
import { requireMobileAuthenticatedAccess } from "@/lib/auth/mobile-bearer";
import { createSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";

export function isNativeChatRequest(request: Request): boolean {
  return /^Bearer\b/i.test(request.headers.get("authorization")?.trim() ?? "");
}

export type AuthenticatedChatIdentity = {
  userId: string;
  identity: NonNullable<Awaited<ReturnType<typeof getCurrentUserIdentity>>>;
};

type NativeChatSession =
  | ({ ok: true } & AuthenticatedChatIdentity & {
      supabase: NonNullable<ReturnType<typeof createSupabaseClerkRlsClient>>;
    })
  | { ok: false; response: Response };

export async function resolveNativeChatSession(
  request: Request,
): Promise<NativeChatSession> {
  const access = await requireMobileAuthenticatedAccess(request);
  if (!access.ok) return { ok: false, response: unauthorizedJsonResponse() };
  const token =
    request.headers
      .get("authorization")
      ?.trim()
      .replace(/^Bearer\s+/i, "") ?? "";
  const supabase = createSupabaseClerkRlsClient(token);
  if (!supabase)
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Connexion sécurisée indisponible" },
        { status: 503 },
      ),
    };
  const identity = await getCurrentUserIdentity({
    userId: access.userId,
    syncActiveRole: true,
  });
  if (!identity || identity.userId !== access.userId)
    return { ok: false, response: unauthorizedJsonResponse() };
  return { ok: true, userId: access.userId, identity, supabase };
}

const NATIVE_TOPICS = new Set([
  "relais_associatif",
  "appel_aux_benevoles",
  "demande_diffusion",
  "besoin_ressources",
  "coordination_secteur",
  "evenements_associatifs",
]);

export function nativeChatScopeSupported(
  channel: string,
  topic: string | null | undefined,
): boolean {
  return channel === "community"
    ? typeof topic === "string" && NATIVE_TOPICS.has(topic)
    : (channel === "dm" || channel === "action") && !topic;
}

export function unsupportedNativeChatScope() {
  return NextResponse.json(
    { error: "Ce canal n’est pas encore disponible sur mobile." },
    { status: 422 },
  );
}
