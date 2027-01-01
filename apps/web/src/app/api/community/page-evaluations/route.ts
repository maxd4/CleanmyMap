import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { withServerRateLimit } from "@/lib/rate-limit/server";
import { parseJsonBodyWithSchema } from "@/lib/security/validation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { resolveFeedbackPageTarget } from "@/lib/community/feedback-page-targets";
import {
  buildPageEvaluationSummary,
  PAGE_EVALUATION_FREQUENCIES,
  PAGE_EVALUATION_PRIORITIES,
} from "@/lib/community/page-evaluation";

const pageIdSchema = z.string().trim().min(1).max(100);
const evaluationSchema = z.object({
  pageId: pageIdSchema,
  utilityScore: z.number().int().min(0).max(10).nullable(),
  requestedPriority: z.enum(PAGE_EVALUATION_PRIORITIES).nullable(),
  declaredFrequency: z.enum(PAGE_EVALUATION_FREQUENCIES).nullable(),
}).strict().refine((value) =>
  value.utilityScore !== null || value.requestedPriority !== null || value.declaredFrequency !== null,
  "At least one evaluation field is required.",
);

const removeSchema = z.object({ pageId: pageIdSchema }).strict();
const EVALUATION_COLUMNS = "page_id, submitted_by_user_id, utility_score, requested_priority, declared_frequency, created_at, updated_at";
const PUBLIC_EVALUATION_READ_LIMIT = 1000;

function parsePageId(value: unknown): string | null {
  const parsed = pageIdSchema.safeParse(value);
  return parsed.success && resolveFeedbackPageTarget(parsed.data) ? parsed.data : null;
}

function projectEvaluation(row: Record<string, unknown> | null) {
  if (!row) return null;
  return {
    utilityScore: row.utility_score,
    requestedPriority: row.requested_priority,
    declaredFrequency: row.declared_frequency,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const pageId = parsePageId(params.get("pageId"));
  if (!pageId) return validationErrorResponse({ pageId: ["La page demandée n’est pas disponible."] });
  const mine = params.get("mine");
  if (mine !== null && mine !== "true") {
    return validationErrorResponse({ mine: ["Le paramètre mine est invalide."] });
  }

  if (mine === "true") {
    const { userId } = await auth();
    if (!userId) return unauthorizedJsonResponse();
    try {
      const { data, error } = await getSupabaseServerClient(true)
        .from("community_page_evaluations")
        .select(EVALUATION_COLUMNS)
        .eq("page_id", pageId)
        .eq("submitted_by_user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return NextResponse.json({ evaluation: projectEvaluation(data) }, {
        // The current user's evaluation is personalized and must never be reused from a shared cache.
        headers: { "Cache-Control": "private, no-store" },
      });
    } catch (error) {
      return handleApiError(error, "GET /api/community/page-evaluations?mine=true");
    }
  }

  try {
    const { data, error } = await getSupabaseServerClient(true)
      .from("community_page_evaluations")
      .select("submitted_by_user_id, utility_score, requested_priority, declared_frequency")
      .eq("page_id", pageId)
      .limit(PUBLIC_EVALUATION_READ_LIMIT);
    if (error) throw error;
    const rawRows: unknown = data ?? [];
    const records = Array.isArray(rawRows)
      ? rawRows.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const row = entry as Record<string, unknown>;
          if (typeof row.submitted_by_user_id !== "string") return [];
          const utility = row.utility_score;
          const priority = row.requested_priority;
          const frequency = row.declared_frequency;
          const utilityValid = utility === null || (
            typeof utility === "number" && Number.isInteger(utility) && utility >= 0 && utility <= 10
          );
          const priorityValid = priority === null || PAGE_EVALUATION_PRIORITIES.includes(priority as (typeof PAGE_EVALUATION_PRIORITIES)[number]);
          const frequencyValid = frequency === null || PAGE_EVALUATION_FREQUENCIES.includes(frequency as (typeof PAGE_EVALUATION_FREQUENCIES)[number]);
          return utilityValid && priorityValid && frequencyValid
            ? [{
                submittedByUserId: row.submitted_by_user_id,
                utilityScore: utility as number | null,
                requestedPriority: priority as (typeof PAGE_EVALUATION_PRIORITIES)[number] | null,
                declaredFrequency: frequency as (typeof PAGE_EVALUATION_FREQUENCIES)[number] | null,
              }]
            : [];
        })
      : [];
    return NextResponse.json(buildPageEvaluationSummary(records), {
      headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" },
    });
  } catch (error) {
    return handleApiError(error, "GET /api/community/page-evaluations");
  }
}

export async function PUT(request: Request) {
  return withServerRateLimit(request, { limit: 6, window: 300 }, async () => {
    const { userId } = await auth();
    if (!userId) return unauthorizedJsonResponse();
    const parsed = await parseJsonBodyWithSchema(request, evaluationSchema);
    if (!parsed.ok) return parsed.response;
    if (!resolveFeedbackPageTarget(parsed.data.pageId)) {
      return validationErrorResponse({ pageId: ["La page demandée n’est pas disponible."] });
    }
    try {
      const { data, error } = await getSupabaseServerClient(true)
        .from("community_page_evaluations")
        .upsert({
          page_id: parsed.data.pageId,
          submitted_by_user_id: userId,
          utility_score: parsed.data.utilityScore,
          requested_priority: parsed.data.requestedPriority,
          declared_frequency: parsed.data.declaredFrequency,
          updated_at: new Date().toISOString(),
        }, { onConflict: "page_id,submitted_by_user_id" })
        .select(EVALUATION_COLUMNS)
        .single();
      if (error) throw error;
      return NextResponse.json({ evaluation: projectEvaluation(data) }, {
        status: 200,
        headers: { "Cache-Control": "private, no-store" },
      });
    } catch (error) {
      return handleApiError(error, "PUT /api/community/page-evaluations");
    }
  });
}

export async function DELETE(request: Request) {
  return withServerRateLimit(request, { limit: 6, window: 300 }, async () => {
    const { userId } = await auth();
    if (!userId) return unauthorizedJsonResponse();
    const parsed = await parseJsonBodyWithSchema(request, removeSchema);
    if (!parsed.ok) return parsed.response;
    if (!resolveFeedbackPageTarget(parsed.data.pageId)) {
      return validationErrorResponse({ pageId: ["La page demandée n’est pas disponible."] });
    }
    try {
      const { error } = await getSupabaseServerClient(true)
        .from("community_page_evaluations")
        .delete()
        .eq("page_id", parsed.data.pageId)
        .eq("submitted_by_user_id", userId);
      if (error) throw error;
      return NextResponse.json({ status: "removed" });
    } catch (error) {
      return handleApiError(error, "DELETE /api/community/page-evaluations");
    }
  });
}
