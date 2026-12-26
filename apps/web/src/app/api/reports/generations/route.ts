import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import type { ReportGenerationHistoryFilters } from "@/lib/reports/report-generation-history-contract";
import {
  listReportGenerationHistoryPage,
} from "@/lib/reports/report-generation-history-store";
import { listAccessibleOrganizationReportHistory } from "@/lib/reports/organization-report-history-access";
import { OrganizationServiceError } from "@/lib/organizations/service";
import { createServerRateLimitResponse, verifyRateLimit } from "@/lib/rate-limit/server";
import { REPORT_API_RATE_LIMIT } from "@/lib/reports/report-export-quota-contract";
import { withPrivateNoStore } from "./route-cache";
import { generateReportGeneration } from "./route.generation";

export const runtime = "nodejs";
// Cache justification: private report history and newly generated snapshots contain confidential
// organization data and require fresh authorization checks on every request (Cache-Control: private, no-store).
const reportThemeSchema = z.enum(["impact", "scientific"]);
const periodIdSchema = z.enum([
  "thirty_days",
  "three_months",
  "six_months",
  "twelve_months",
  "current_year",
  "full_history",
  "calendar_week_v2",
  "calendar_month_v2",
  "first_half_year_v2",
  "calendar_year_v2",
  "all_time_v2",
  "custom_range",
  "custom_range_v2",
]);
const historyQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
  search: z.string().trim().max(120).default(""),
  period: z.union([periodIdSchema, z.literal("all")]).default("all"),
  theme: z.union([reportThemeSchema, z.literal("all")]).default("all"),
  sort: z.enum(["asc", "desc"]).default("desc"),
});

export async function GET(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    return withPrivateNoStore(unauthorizedJsonResponse({ hint: access.error }));
  }

  const url = new URL(request.url);
  const parsed = historyQuerySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) {
    return withPrivateNoStore(NextResponse.json({ error: "Paramètres d’historique invalides." }, { status: 400 }));
  }

  const filters: ReportGenerationHistoryFilters = {
    page: parsed.data.page,
    pageSize: parsed.data.pageSize,
    search: parsed.data.search || undefined,
    periodId: parsed.data.period === "all" ? undefined : parsed.data.period,
    theme: parsed.data.theme === "all" ? undefined : parsed.data.theme,
    sort: parsed.data.sort,
  };

  try {
    const history = parsed.data.organizationId
      ? await listAccessibleOrganizationReportHistory(access.userId, parsed.data.organizationId, filters)
      : await listReportGenerationHistoryPage(access.userId, filters);
    return withPrivateNoStore(NextResponse.json(history));
  } catch (error) {
    if (error instanceof OrganizationServiceError) {
      return withPrivateNoStore(NextResponse.json({ error: error.status === 403 ? "Périmètre non autorisé." : error.status === 409 ? "Le périmètre a changé; actualisez l’historique." : "Historique temporairement indisponible." }, { status: error.status }));
    }
    console.error("Report generation history listing failed", {
      userId: access.userId,
      error: error instanceof Error ? error.message : "unknown_error",
    });
    return withPrivateNoStore(NextResponse.json({ error: "Historique temporairement indisponible." }, { status: 503 }));
  }
}

async function checkReportGenerationRateLimit(request: Request): Promise<Response | null> {
  const rateLimit = await verifyRateLimit(request, {
    limit: REPORT_API_RATE_LIMIT.limit,
    window: REPORT_API_RATE_LIMIT.windowSeconds,
  });
  const response = createServerRateLimitResponse(rateLimit.allowed, rateLimit.retryAfter, rateLimit);
  return response ? withPrivateNoStore(response) : null;
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    return withPrivateNoStore(unauthorizedJsonResponse({ hint: access.error }));
  }

  const rateLimitResponse = await checkReportGenerationRateLimit(request);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  return withPrivateNoStore(await generateReportGeneration(access.userId, request));
}
