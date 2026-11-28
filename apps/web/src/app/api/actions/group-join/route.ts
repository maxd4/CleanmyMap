import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import {
  joinActionParticipation,
  loadJoinableActions,
  loadUserParticipationHistory,
} from "@/lib/actions/participation/group-participation";
import {
  getCurrentUserIdentity,
  requireAuthenticatedAccess,
} from "@/lib/authz";
import { refreshProgressionProfile } from "@/lib/gamification/reconciliation/progression-tracking";
import { rebuildUserGamificationBadges } from "@/lib/gamification/badges/rebuild";

export const runtime = "nodejs";
// Justification Vercel: l'adhesion a un groupe depend de la requete courante et du contexte Clerk.
export const dynamic = "force-dynamic";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(8),
  historyLimit: z.coerce.number().int().min(1).max(200).default(8),
  actionId: z.string().trim().min(1).optional(),
  actionIds: z.string().max(3699).transform((value) => value.split(",")).pipe(z.array(z.string().uuid()).min(1).max(100)).optional(),
}).refine((query) => !(query.actionId && query.actionIds), "Use either actionId or actionIds")
  .refine((query) => Boolean(query.actionIds) || query.limit <= 24, "Unfiltered action lists are limited to 24");

const joinSchema = z.object({
  actionId: z.string().trim().min(1),
});

async function resolveUserIdForGroupJoin(): Promise<string | null> {
  try {
    const identity = await getCurrentUserIdentity();
    return identity?.userId ?? null;
  } catch (error) {
    console.warn("[group-join] Clerk auth unavailable, continuing without user context", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = listQuerySchema.safeParse({
    limit: url.searchParams.get("limit") ?? undefined,
    historyLimit: url.searchParams.get("historyLimit") ?? undefined,
    actionId: url.searchParams.get("actionId") ?? undefined,
    actionIds: url.searchParams.get("actionIds") ?? undefined,
  });

  if (!parsed.success) {
    return validationErrorResponse(parsed.error.flatten().fieldErrors);
  }

  try {
    const userId = await resolveUserIdForGroupJoin();
    const supabase = getSupabaseServerClient(true);
    const items = await loadJoinableActions(supabase, {
      limit: parsed.data.limit,
      userId: userId ?? null,
      actionId: parsed.data.actionId ?? null,
      actionIds: parsed.data.actionIds ?? null,
    });
    const history = userId
      ? await loadUserParticipationHistory(supabase, {
          userId,
          limit: parsed.data.historyLimit,
        })
      : [];

    return NextResponse.json({
      status: "ok",
      authenticated: Boolean(userId),
      count: items.length,
      items,
      history,
    });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/group-join");
  }
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    return unauthorizedJsonResponse();
  }
  const { userId } = access;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 },
    );
  }

  const parsed = joinSchema.safeParse(payload);
  if (!parsed.success) {
    return validationErrorResponse(parsed.error.flatten().fieldErrors);
  }

  try {
    const supabase = getSupabaseServerClient(true);
    const joined = await joinActionParticipation(supabase, {
      actionId: parsed.data.actionId,
      userId,
      isAdminLike: false,
    });

    if (joined.participationStatus === "confirmed") {
      await rebuildUserGamificationBadges(supabase, userId).catch(() => null);
      await refreshProgressionProfile(supabase, userId).catch(() => null);
    }

    return NextResponse.json({
      status: "ok",
      actionId: parsed.data.actionId,
      alreadyJoined: joined.alreadyJoined,
      joinedAt: joined.joinedAt,
      participationStatus: joined.participationStatus,
      participationSource: joined.participationSource,
      participationUpdatedAt: joined.participationUpdatedAt,
      participantsCount: joined.participantsCount,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.name === "NotFoundError") {
        return NextResponse.json(
          { error: "Action introuvable." },
          { status: 404 },
        );
      }

      if (error.name === "ValidationError") {
        return validationErrorResponse({
          actionId: [error.message],
        });
      }
    }

    return handleApiError(error, "POST /api/actions/group-join");
  }
}
