import { NextResponse } from "next/server";
import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { getVerifiedNativeClerkRlsSession } from "@/lib/supabase/clerk-rls";

// Native clients share exactly the same permissions and RLS client as Web.
export function isNativeChatRequest(request: Request): boolean {
  return /^bearer\b/i.test(request.headers.get("authorization")?.trim() ?? "");
}

export async function resolveNativeChatSession(request: Request) {
  const session = await getVerifiedNativeClerkRlsSession(request);
  if (!session.ok) return session.status === 401 ? unauthorizedJsonResponse()
    : NextResponse.json({ error: "Connexion sécurisée indisponible" }, { status: 503 });
  const identity = await getCurrentUserIdentity({ userId: session.userId, syncActiveRole: true });
  if (!identity || identity.userId !== session.userId) return unauthorizedJsonResponse();
  return { userId: session.userId, identity, supabase: session.supabase };
}

const NATIVE_TOPICS = new Set(["relais_associatif", "appel_aux_benevoles", "demande_diffusion", "besoin_ressources", "coordination_secteur", "evenements_associatifs"]);

export function nativeChatScopeSupported(channel: string, topic: string | null | undefined): boolean {
  return channel === "community" ? typeof topic === "string" && NATIVE_TOPICS.has(topic)
    : (channel === "dm" || channel === "action") && !topic;
}

export function unsupportedNativeChatScope() {
  return NextResponse.json({ error: "Ce canal n’est pas encore disponible sur mobile." }, { status: 422 });
}
