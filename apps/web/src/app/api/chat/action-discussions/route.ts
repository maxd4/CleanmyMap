import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { getSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseLimit(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return 50;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) return null;
  return parsed;
}

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return unauthorizedJsonResponse();

  const url = new URL(request.url);
  const beforeUpdatedAt = url.searchParams.get("beforeUpdatedAt");
  const beforeId = url.searchParams.get("beforeId");
  const limit = parseLimit(url.searchParams.get("limit"));

  if (limit === null) {
    return NextResponse.json({ error: "Paramètre limit invalide." }, { status: 400 });
  }
  if ((beforeUpdatedAt !== null) !== (beforeId !== null)) {
    return NextResponse.json({ error: "Curseur de pagination incomplet." }, { status: 400 });
  }
  if (beforeUpdatedAt !== null && Number.isNaN(Date.parse(beforeUpdatedAt))) {
    return NextResponse.json({ error: "Date de curseur invalide." }, { status: 400 });
  }
  if (beforeId !== null && !UUID_REGEX.test(beforeId)) {
    return NextResponse.json({ error: "Identifiant de curseur invalide." }, { status: 400 });
  }

  const identity = await getCurrentUserIdentity({ userId, readOnly: true });
  if (!identity) return unauthorizedJsonResponse();
  const isPrivilegedAdmin = identity.activeRole === "admin" || identity.activeRole === "max";

  if (isPrivilegedAdmin) {
    const serviceSupabase = getSupabaseServerClient(true);
    const { data, error } = await serviceSupabase.rpc("list_admin_action_discussions", {
      p_actor_user_id: userId,
      p_before_updated_at: beforeUpdatedAt,
      p_before_id: beforeId,
      p_limit: limit,
    });
    if (error) {
      return NextResponse.json({ error: "Impossible de charger les discussions." }, { status: 500 });
    }
    return NextResponse.json(data ?? { items: [], nextCursor: null });
  }

  const rlsSupabase = await getSupabaseClerkRlsClient();
  if (!rlsSupabase) return unauthorizedJsonResponse();
  const { data, error } = await rlsSupabase.rpc("list_authorized_action_discussions", {
    p_before_updated_at: beforeUpdatedAt,
    p_before_id: beforeId,
    p_limit: limit,
  });
  if (error) {
    return NextResponse.json({ error: "Impossible de charger les discussions." }, { status: 500 });
  }
  return NextResponse.json(data ?? { items: [], nextCursor: null });
}
