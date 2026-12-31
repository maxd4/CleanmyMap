import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { organizationReportScopeSchema } from "@/lib/organizations/contracts";
import { OrganizationServiceError, readOrganization } from "@/lib/organizations/service";
import { loadOrganizationReport } from "@/lib/organizations/report";
import { summarizeOrganizationReport } from "@/lib/organizations/report-summary";
import { buildOrganizationLongitudinalSeries } from "@/lib/organizations/longitudinal-series";
import { buildOrganizationReportComparison, type OrganizationReportComparison } from "@/lib/organizations/report-comparison";
import { escapeCsvCell } from "@/lib/reports/csv";

// Justification: private organization reports depend on the verified session and must never be cached.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({ scope: organizationReportScopeSchema, comparisonScope: organizationReportScopeSchema.optional(), format: z.enum(["summary","csv"]) }).strict();
type OrganizationReportRequest = z.infer<typeof schema>;
type OrganizationReportRows = Awaited<ReturnType<typeof loadOrganizationReport>>;

function json(body: unknown,status=200) { return NextResponse.json(body,{status,headers}); }

function assertComparisonScopeCompatible(request: OrganizationReportRequest): void {
  const { scope, comparisonScope } = request;
  if (!comparisonScope) return;
  if (comparisonScope.organizationId !== scope.organizationId || comparisonScope.campaignId !== scope.campaignId) {
    throw new OrganizationServiceError(403);
  }
  const siteChanged = comparisonScope.siteId !== scope.siteId;
  const periodChanged = comparisonScope.from !== scope.from || comparisonScope.to !== scope.to;
  if (siteChanged && periodChanged) throw new OrganizationServiceError(403);
}

function assertComparisonRoleAllowed(request: OrganizationReportRequest, role: string): void {
  const siteChanged = request.comparisonScope?.siteId !== request.scope.siteId;
  if (request.format === "csv" && role === "member") throw new OrganizationServiceError(403);
  if (request.comparisonScope && siteChanged && (role === "member" || role === "site_manager")) {
    throw new OrganizationServiceError(403);
  }
}

function resolveRoleScopedRequest(request: OrganizationReportRequest, authorization: { role: string; site_id?: string | null }): OrganizationReportRequest {
  if (authorization.role !== "site_manager") return request;
  const siteId = authorization.site_id;
  if (!siteId) throw new OrganizationServiceError(403);
  if (request.scope.siteId && request.scope.siteId !== siteId) throw new OrganizationServiceError(403);
  if (request.comparisonScope?.siteId && request.comparisonScope.siteId !== siteId) throw new OrganizationServiceError(403);
  return {
    ...request,
    scope: { ...request.scope, siteId },
    ...(request.comparisonScope ? { comparisonScope: { ...request.comparisonScope, siteId } } : {}),
  };
}

function buildSummaryResponse(
  rows: OrganizationReportRows,
  comparison: OrganizationReportComparison | null,
  role: string,
): NextResponse {
  const summary = summarizeOrganizationReport(rows);
  return json({
    ...summary,
    longitudinalSeries: buildOrganizationLongitudinalSeries(rows),
    ...(role === "member" ? {} : {
      eligibleCollections: rows.map((row) => ({ actionId: row.actionId, date: row.date })),
    }),
    ...(comparison ? { comparison } : {}),
  });
}

function buildCsvResponse(rows: OrganizationReportRows, comparisonRows: OrganizationReportRows | null): Response {
  const columns = ["period","date","massKg","impactMassKg","massCalculatedKg","massSource","butts","participations","durationMinutes","collectorsCount","collectorsCountProvenance","wasteCategories","wasteBreakdown","wasteMeasurementMethod","placeType","individualHours"] as const;
  const exportRows = [
    ...rows.map(row => ({ ...row, period: "current" })),
    ...(comparisonRows ?? []).map(row => ({ ...row, period: "comparison" })),
  ];
  const csv = [columns.join(","),...exportRows.map(row=>columns.map(key=>escapeCsvCell(typeof row[key] === "object" && row[key] !== null ? JSON.stringify(row[key]) : String(row[key] ?? ""))).join(","))].join("\r\n");
  return new Response(csv,{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=cleanmymap-bilan-entreprise.csv"}});
}

function errorResponse(error: unknown): NextResponse {
  const status = error instanceof OrganizationServiceError ? error.status : 503;
  return json({error:status===403?"Périmètre non autorisé.":status===409?"Périmètre trop large ou modifié. Réduisez la période ou actualisez.":"Bilan indisponible."},status);
}

export async function POST(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return json({error:"Connexion requise."},401);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request,access.userId,{limit:10,window:60});
  if (rate) { rate.headers.set("Cache-Control","private, no-store"); return rate; }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({error:"Périmètre invalide."},400);
  try {
    assertComparisonScopeCompatible(parsed.data);
    const currentAuthorization = await readOrganization(access.userId, parsed.data.scope.organizationId, 0);
    const resolvedRequest = resolveRoleScopedRequest(parsed.data, currentAuthorization);
    assertComparisonScopeCompatible(resolvedRequest);
    assertComparisonRoleAllowed(resolvedRequest, currentAuthorization.role);
    const rows = await loadOrganizationReport(access.userId,resolvedRequest.scope);
    const comparisonRows = resolvedRequest.comparisonScope
      ? await loadOrganizationReport(access.userId, resolvedRequest.comparisonScope)
      : null;
    const comparison = comparisonRows && resolvedRequest.comparisonScope
      ? buildOrganizationReportComparison(
          resolvedRequest.scope,
          resolvedRequest.comparisonScope,
          summarizeOrganizationReport(rows),
          summarizeOrganizationReport(comparisonRows),
        )
      : null;
    // Revalidate active membership, role and local scope immediately before any private result is returned.
    const finalAuthorization = await readOrganization(access.userId, parsed.data.scope.organizationId, 0);
    if (currentAuthorization.role !== finalAuthorization.role || currentAuthorization.site_id !== finalAuthorization.site_id) {
      throw new OrganizationServiceError(409);
    }
    if (resolvedRequest.format === "summary") {
      return buildSummaryResponse(rows, comparison, currentAuthorization.role);
    }
    if (comparison?.status === "unavailable") {
      const reasons = [...new Set(Object.values(comparison.metrics).flatMap((metric) => metric.assessment.reasons))];
      return json({ error: "Comparaison non disponible.", reasons }, 409);
    }
    return buildCsvResponse(rows, comparisonRows);
  } catch (error) {
    return errorResponse(error);
  }
}
