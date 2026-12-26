import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import {
  joinActionParticipation,
  loadJoinableActions,
  loadPublicRegistrationOpportunityPage,
  loadUserParticipationHistory,
} from "@/lib/actions/participation/group-participation";
import {
  getCurrentUserIdentity,
  requireAuthenticatedAccess,
} from "@/lib/authz";
import { refreshProgressionProfile } from "@/lib/gamification/reconciliation/progression-tracking";
import { rebuildUserGamificationBadges } from "@/lib/gamification/badges/rebuild";
import { readOrganization } from "@/lib/organizations/service";
import { OrganizationServiceError } from "@/lib/organizations/service";

export const runtime = "nodejs";
// Justification Vercel: l'adhesion a un groupe depend de la requete courante et du contexte Clerk.
export const dynamic = "force-dynamic";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(8),
  view: z.enum(["future", "registration_opportunities"]).default("future"),
  cursor: z.string().regex(/^(0|[1-9]\d{0,8}):(0|[1-9]\d{0,5})$/).optional(),
  historyLimit: z.coerce.number().int().min(1).max(200).default(8),
  actionId: z.string().trim().min(1).optional(),
  actionIds: z.string().max(3699).transform((value) => value.split(",")).pipe(z.array(z.string().uuid()).min(1).max(100)).optional(),
  organizationId: z.string().uuid().optional(),
}).refine((query) => !(query.actionId && query.actionIds), "Use either actionId or actionIds")
  .refine((query) => !query.organizationId || (!query.actionId && !query.actionIds), "Organization requests resolve action IDs from the authorized workspace")
  .refine((query) => query.view === "registration_opportunities" || !query.cursor, "Cursor is only available for registration opportunities")
  .refine((query) => query.view !== "registration_opportunities" || (!query.organizationId && !query.actionId && !query.actionIds), "Registration opportunities are public and unfiltered")
  .refine((query) => query.view === "registration_opportunities" || Boolean(query.actionIds) || Boolean(query.organizationId) || query.limit <= 24, "Unfiltered action lists are limited to 24");

const joinSchema = z.object({
  actionId: z.string().trim().min(1),
  organizationId: z.string().uuid().optional(),
});
type GroupJoinListQuery = z.infer<typeof listQuerySchema>;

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

async function loadRegistrationOpportunityPage(query: GroupJoinListQuery) {
  try {
    const page = await loadPublicRegistrationOpportunityPage(getSupabaseServerClient(true), {
      limit: query.limit,
      cursor: query.cursor,
    });
    return NextResponse.json({ status: "ok", count: page.items.length, ...page });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/group-join registration opportunities");
  }
}

async function loadGroupJoinList(query: GroupJoinListQuery) {
  try {
    const userId = await resolveUserIdForGroupJoin();
    let organizationActionIds: string[] | null = null;
    if (query.organizationId) {
      if (!userId) return unauthorizedJsonResponse();
      const workspace = await readOrganization(userId, query.organizationId, 0);
      organizationActionIds = workspace.actions.map(({ id }) => id);
    }
    if (query.organizationId && organizationActionIds?.length === 0) {
      return NextResponse.json({ status: "ok", authenticated: Boolean(userId), count: 0, items: [], history: [] });
    }
    const scopedActionIds = query.organizationId ? organizationActionIds : query.actionIds;
    const supabase = getSupabaseServerClient(true);
    const items = await loadJoinableActions(supabase, {
      limit: query.limit,
      userId: userId ?? null,
      actionId: query.actionId ?? null,
      actionIds: scopedActionIds ?? null,
      accessScope: query.organizationId ? "organization" : "public",
    });
    const history = userId
      ? await loadUserParticipationHistory(supabase, {
          userId,
          limit: query.historyLimit,
          actionIds: query.organizationId ? organizationActionIds : query.actionIds,
        })
      : [];
    return NextResponse.json({ status: "ok", authenticated: Boolean(userId), count: items.length, items, history });
  } catch (error) {
    if (error instanceof OrganizationServiceError) return NextResponse.json({ error: "Organization access denied." }, { status: error.status });
    return handleApiError(error, "GET /api/actions/group-join");
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = listQuerySchema.safeParse({
    limit: url.searchParams.get("limit") ?? undefined,
    view: url.searchParams.get("view") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    historyLimit: url.searchParams.get("historyLimit") ?? undefined,
    actionId: url.searchParams.get("actionId") ?? undefined,
    actionIds: url.searchParams.get("actionIds") ?? undefined,
    organizationId: url.searchParams.get("organizationId") ?? undefined,
  });

  if (!parsed.success) {
    return validationErrorResponse(parsed.error.flatten().fieldErrors);
  }
  return parsed.data.view === "registration_opportunities"
    ? await loadRegistrationOpportunityPage(parsed.data)
    : await loadGroupJoinList(parsed.data);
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
    let accessScope: "public" | "organization" = "public";
    if (parsed.data.organizationId) {
      const workspace = await readOrganization(userId, parsed.data.organizationId, 0);
      if (!workspace.actions.some(({ id }) => id === parsed.data.actionId)) {
        return NextResponse.json({ error: "Action introuvable." }, { status: 404 });
      }
      accessScope = "organization";
    }
    const joined = await joinActionParticipation(supabase, {
      actionId: parsed.data.actionId,
      userId,
      isAdminLike: false,
      accessScope,
      organizationId: parsed.data.organizationId,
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
    if (error instanceof OrganizationServiceError) return NextResponse.json({ error: "Organization access denied." }, { status: error.status });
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
