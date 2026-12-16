import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { OrganizationServiceError } from "@/lib/organizations/service";
import { InvalidReportGenerationIdError, type ReportGenerationSnapshotRecord } from "@/lib/reports/report-generation-history-store";
import { getAccessibleReportGenerationSnapshot, revalidateOrganizationReportScope } from "@/lib/reports/organization-report-history-access";
import { InvalidReportGenerationSnapshotError } from "@/lib/reports/report-generation-payload";

type ReportGeneration = ReportGenerationSnapshotRecord | null;

export function buildReportGenerationExportHeaders(
  generation: NonNullable<ReportGeneration>,
  format: "csv" | "json",
): Record<string, string> {
  const contentType = format === "csv" ? "text/csv" : "application/json";
  return {
    "Content-Type": `${contentType}; charset=utf-8`,
    "Content-Disposition": `attachment; filename="${generation.filename.replace(/\.pdf$/i, `.${format}`)}"`,
    "Cache-Control": "private, no-store",
  };
}

export async function requireReportGenerationAccess(): Promise<
  { ok: true; userId: string } | Response
> {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse({ hint: access.error });
  return { ok: true, userId: access.userId };
}

export async function executeReportGenerationRoute(
  id: string,
  userId: string,
  render: (generation: NonNullable<ReportGeneration>) => Response,
): Promise<Response> {
  try {
    const generation = await getAccessibleReportGenerationSnapshot(userId, id);
    if (!generation) {
      return NextResponse.json(
        { error: "Rapport historique introuvable." },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const response = render(generation);
    if (generation.scopeKind === "organization" && generation.organizationScope) {
      await revalidateOrganizationReportScope(userId, generation.organizationScope);
    }
    return response;
  } catch (error) {
    if (error instanceof OrganizationServiceError && (error.status === 403 || error.status === 409)) {
      return NextResponse.json(
        { error: error.status === 403 ? "Le périmètre n'est plus autorisé." : "Le périmètre a changé pendant la lecture du rapport." },
        { status: error.status, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof InvalidReportGenerationIdError) {
      return NextResponse.json(
        { error: "Identifiant de rapport invalide." },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof InvalidReportGenerationSnapshotError) {
      return NextResponse.json(
        { error: "Le snapshot historique est invalide ou incompatible." },
        { status: 422, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json(
      { error: "Impossible d'exporter le rapport historique." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
