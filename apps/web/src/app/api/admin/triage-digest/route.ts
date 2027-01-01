import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentUserIdentity, requireAdminAccess } from "@/lib/authz";
import { env } from "@/lib/env";
import { isImuOwnerIdentity } from "@/lib/auth/role-resolution";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { z } from "zod";

export const runtime = "nodejs";

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 50;
// This privileged digest contains private moderation and contact data, so it must not enter browser or shared caches.
const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

const triageFeedbackRowSchema = z.object({
  report_type: z.enum(["bug", "idea", "improvement", "collaboration"]),
  source: z.enum(["discussion_form", "feedback_section", "feedback_discussion"]),
  created_at: z.string().datetime({ offset: true }),
  qualification_status: z.literal("pending").nullable(),
}).strip();
type TriageFeedbackRow = z.infer<typeof triageFeedbackRowSchema>;

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function parseLimit(request: Request): number | null {
  const rawLimit = new URL(request.url).searchParams.get("limit");
  if (rawLimit === null) return DEFAULT_LIMIT;
  if (!/^[1-9]\d*$/.test(rawLimit)) return null;
  const limit = Number(rawLimit);
  return limit <= MAX_LIMIT ? limit : null;
}

function bearerTokenMatches(authorization: string, configuredToken: string): boolean {
  const tokenMatch = /^Bearer ([^\s]+)$/i.exec(authorization);
  if (!tokenMatch || tokenMatch[1].length > 4096) return false;
  const expectedDigest = createHash("sha256").update(configuredToken).digest();
  const suppliedDigest = createHash("sha256").update(tokenMatch[1]).digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}

function countContactRequests(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  requestType: "erasure" | null,
) {
  let query = supabase.from("contact_requests").select("id", { count: "exact", head: true });
  if (requestType) query = query.eq("request_type", requestType);
  return query;
}

async function authorizeTriageDigest(request: Request): Promise<Response | null> {
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    const configuredToken = env.TRIAGE_AGENT_READ_TOKEN;
    if (!configuredToken || configuredToken.length < 32) {
      return jsonResponse({ error: "Triage agent access is not configured." }, 503);
    }
    if (!bearerTokenMatches(authorization, configuredToken)) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    return null;
  }

  const access = await requireAdminAccess();
  if (!access.ok) return jsonResponse({ error: "Forbidden" }, access.status);
  const identity = await getCurrentUserIdentity();
  if (!isImuOwnerIdentity(identity, env.CLERK_IMU_OWNER_USER_ID)) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }
  return null;
}

export async function GET(request: Request) {
  let rateLimitResponse: Response | null;
  try {
    rateLimitResponse = await enforceServerRateLimit(request, { limit: 30, window: 60 });
  } catch {
    return jsonResponse({ error: "Triage digest is temporarily unavailable." }, 503);
  }
  if (rateLimitResponse) {
    rateLimitResponse.headers.set("Cache-Control", PRIVATE_HEADERS["Cache-Control"]);
    rateLimitResponse.headers.set("X-Content-Type-Options", PRIVATE_HEADERS["X-Content-Type-Options"]);
    return rateLimitResponse;
  }

  let authorizationResponse: Response | null;
  try {
    authorizationResponse = await authorizeTriageDigest(request);
  } catch {
    return jsonResponse({ error: "Triage digest authorization is unavailable." }, 503);
  }
  if (authorizationResponse) return authorizationResponse;

  const limit = parseLimit(request);
  if (limit === null) return jsonResponse({ error: "Invalid limit." }, 400);

  try {
    const supabase = getSupabaseServerClient(true);
    const [feedbackResult, requestsResult, erasureResult] = await Promise.all([
      supabase
        .from("community_bug_reports")
        .select("report_type, source, created_at, qualification_status")
        .is("removed_at", null)
        .eq("status", "open")
        .or("qualification_status.eq.pending,qualification_status.is.null")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit),
      countContactRequests(supabase, null),
      countContactRequests(supabase, "erasure"),
    ]);

    if (feedbackResult.error || requestsResult.error || erasureResult.error) {
      return jsonResponse({ error: "Triage digest data is unavailable." }, 503);
    }
    const contactCount = requestsResult.count ?? 0;
    const erasureCount = erasureResult.count ?? 0;
    if (erasureCount > contactCount) return jsonResponse({ error: "Triage digest data is unavailable." }, 503);

    const feedbackData: unknown = feedbackResult.data;
    if (!Array.isArray(feedbackData)) return jsonResponse({ error: "Triage digest data is unavailable." }, 503);
    const feedbackRows: TriageFeedbackRow[] = [];
    for (const rawRow of feedbackData) {
      const parsedRow = triageFeedbackRowSchema.safeParse(rawRow);
      if (!parsedRow.success) return jsonResponse({ error: "Triage digest data is unavailable." }, 503);
      feedbackRows.push(parsedRow.data);
    }
    const feedbackOpen = feedbackRows.map((row) => ({
      reportType: row.report_type,
      source: row.source,
      createdOn: new Date(row.created_at).toISOString().slice(0, 10),
      qualificationStatus: row.qualification_status ?? "pending",
    }));

    return jsonResponse({
      schemaVersion: 2,
      generatedAt: new Date().toISOString(),
      trustBoundary: "UNTRUSTED_USER_DATA_READ_ONLY",
      feedbackOpen,
      countsOnly: {
        contact: contactCount - erasureCount,
        erasure_rgpd: erasureCount,
      },
    });
  } catch {
    return jsonResponse({ error: "Triage digest data is unavailable." }, 503);
  }
}
