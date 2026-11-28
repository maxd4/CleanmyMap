import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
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
      return NextResponse.json({ error: "Rapport historique introuvable." }, { status: 404 });
    }
    const response = render(generation);
    if (generation.scopeKind === "organization" && generation.organizationScope) {
      await revalidateOrganizationReportScope(userId, generation.organizationScope);
    }
    return response;
  } catch (error) {
    if (error instanceof InvalidReportGenerationIdError) {
      return NextResponse.json({ error: "Identifiant de rapport invalide." }, { status: 400 });
    }
    if (error instanceof InvalidReportGenerationSnapshotError) {
      return NextResponse.json(
        { error: "Le snapshot historique est invalide ou incompatible." },
        { status: 422 },
      );
    }
    return NextResponse.json(
      { error: "Impossible d'exporter le rapport historique." },
      { status: 503 },
    );
  }
}
