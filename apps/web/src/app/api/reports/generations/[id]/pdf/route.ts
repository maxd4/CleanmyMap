import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { appendAdminOperationAudit } from "@/lib/admin/audit/operation-audit";
import { assertReportRendererCompatibility, IncompatibleReportRendererError } from "@/lib/pdf-export/browser-report";
import { InvalidReportGenerationSnapshotError } from "@/lib/reports/report-generation-payload";
import { InvalidReportGenerationIdError, type ReportGenerationSnapshotRecord } from "@/lib/reports/report-generation-history-store";
import { getAccessibleReportGenerationSnapshot, revalidateOrganizationReportScope } from "@/lib/reports/organization-report-history-access";
import { OrganizationServiceError } from "@/lib/organizations/service";
import {
  claimReportPdfArtifact,
  downloadReportPdfArtifact,
  isConfirmedReportPdfArtifactStorageAbsence,
  markReportPdfArtifactFailed,
  markReportPdfArtifactReady,
  reclaimMissingReportPdfArtifact,
  REPORT_PDF_ARTIFACT_BUCKET,
  REPORT_PDF_ARTIFACT_MAX_BYTES,
  REPORT_PDF_ARTIFACT_RENDERER_VERSION,
  ReportPdfArtifactTooLargeError,
  type ReportPdfArtifactTheme,
  waitForReportPdfArtifact,
} from "@/lib/reports/report-generation-pdf-artifact-store";
import { renderOfficialReportPdf } from "@/lib/reports/report-pdf-renderer";

export const runtime = "nodejs";
export const maxDuration = 60;

type ReportPdfRouteContext = { params: Promise<{ id: string }> };

// Cache justification: private report PDFs contain confidential organization data
// and require fresh authorization checks on every request before delivery.
const PRIVATE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function parseTheme(value: string | null): ReportPdfArtifactTheme | null {
  return value === null || value === "impact" ? "impact" : value === "scientific" ? "scientific" : null;
}

function attachmentFilename(filename: string): string {
  const normalized = filename.replace(/[\r\n"\\]/g, "_").trim();
  return normalized.toLowerCase().endsWith(".pdf") ? normalized : `${normalized || "rapport"}.pdf`;
}

async function auditFailure(params: {
  operationId: string;
  actorUserId: string;
  targetId: string;
  code: string;
}): Promise<void> {
  try {
    await appendAdminOperationAudit({
      operationId: params.operationId,
      at: new Date().toISOString(),
      actorUserId: params.actorUserId,
      operationType: "admin_operation",
      outcome: "error",
      targetId: params.targetId,
      details: { operation: "download_report_pdf", stage: "artifact", code: params.code },
    });
  } catch (error) {
    console.error("Report PDF artifact failure audit failed", { ...params, error });
  }
}

async function renderOwnedReportPdf(params: {
  operationId: string;
  generationId: string;
  artifactId: string;
  storagePath: string;
  payload: Parameters<typeof renderOfficialReportPdf>[0]["payload"];
  theme: ReportPdfArtifactTheme;
}) {
  let storedByteSize: number;
  try {
    const bytes = await renderOfficialReportPdf({ payload: params.payload, theme: params.theme });
    if (bytes.byteLength > REPORT_PDF_ARTIFACT_MAX_BYTES) throw new ReportPdfArtifactTooLargeError();
    const supabase = (await import("@/lib/supabase/server")).getSupabaseAdminClient();
    const pdfBlob = new Blob([
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    ], { type: "application/pdf" });
    const upload = await supabase.storage.from(REPORT_PDF_ARTIFACT_BUCKET).upload(
      params.storagePath,
      pdfBlob,
      { contentType: "application/pdf", cacheControl: "31536000", upsert: false },
    );
    storedByteSize = bytes.byteLength;
    if (upload.error) {
      const existing = await downloadReportPdfArtifact(params.storagePath);
      if (existing.error || !existing.data) throw upload.error;
      storedByteSize = existing.data.size;
    }
  } catch (error) {
    try {
      await markReportPdfArtifactFailed({ artifactId: params.artifactId, errorCode: "pdf_render_failed" });
    } catch (statusError) {
      console.error("Report PDF artifact failure state could not be persisted", {
        operationId: params.operationId,
        generationId: params.generationId,
        statusError,
      });
    }
    throw error;
  }

  try {
    return await markReportPdfArtifactReady({ artifactId: params.artifactId, byteSize: storedByteSize });
  } catch (error) {
    console.error("Report PDF artifact ready confirmation is uncertain", {
      operationId: params.operationId,
      generationId: params.generationId,
      artifactId: params.artifactId,
      error,
    });
    throw error;
  }
}

type ReportGeneration = ReportGenerationSnapshotRecord;
type PdfDownload = Awaited<ReturnType<typeof downloadReportPdfArtifact>>;
type PdfDeliveryResult = PdfDownload | { kind: "in_progress" };
type SnapshotResolution = { generation: ReportGeneration } | { response: Response };

async function resolvePdfSnapshot(userId: string, id: string, operationId: string): Promise<SnapshotResolution> {
  try {
    const generation = await getAccessibleReportGenerationSnapshot(userId, id);
    if (generation) return { generation };
    return { response: NextResponse.json({ error: "Rapport historique introuvable." }, { status: 404, headers: PRIVATE_NO_STORE_HEADERS }) };
  } catch (error) {
    if (error instanceof OrganizationServiceError && (error.status === 403 || error.status === 409)) {
      return { response: NextResponse.json(
        { error: error.status === 403 ? "Le périmètre n'est plus autorisé." : "Le périmètre a changé pendant la lecture du PDF." },
        { status: error.status, headers: PRIVATE_NO_STORE_HEADERS },
      ) };
    }
    if (error instanceof InvalidReportGenerationIdError) {
      return { response: NextResponse.json({ error: "Identifiant de rapport invalide." }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS }) };
    }
    if (error instanceof InvalidReportGenerationSnapshotError) {
      return { response: NextResponse.json({ error: "Le snapshot historique est invalide ou incompatible." }, { status: 422, headers: PRIVATE_NO_STORE_HEADERS }) };
    }
    await auditFailure({ operationId, actorUserId: userId, targetId: id, code: "snapshot_unavailable" });
    return { response: NextResponse.json({ error: "Impossible de charger le rapport historique." }, { status: 503, headers: PRIVATE_NO_STORE_HEADERS }) };
  }
}

async function validatePdfRenderer(generation: ReportGeneration, userId: string, operationId: string): Promise<Response | null> {
  try {
    assertReportRendererCompatibility(generation.snapshot);
    return null;
  } catch (error) {
    if (!(error instanceof IncompatibleReportRendererError)) throw error;
    await auditFailure({ operationId, actorUserId: userId, targetId: generation.id, code: "renderer_incompatible" });
    return NextResponse.json({ error: "Le renderer historique n'est plus disponible pour ce rapport." }, { status: 422, headers: PRIVATE_NO_STORE_HEADERS });
  }
}

async function deliverReportPdfArtifact(params: {
  generation: ReportGeneration;
  userId: string;
  theme: ReportPdfArtifactTheme;
  operationId: string;
  revalidateOrganizationAccess: () => Promise<void>;
}): Promise<PdfDeliveryResult> {
  let claim = await claimReportPdfArtifact({
    generationId: params.generation.id,
    createdByClerkId: params.userId,
    theme: params.theme,
    rendererVersion: REPORT_PDF_ARTIFACT_RENDERER_VERSION,
  });
  let artifact = claim.artifact;
  let downloaded: PdfDownload | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (claim.kind === "rendering") {
      const completed = await waitForReportPdfArtifact({
        generationId: params.generation.id,
        theme: params.theme,
        rendererVersion: REPORT_PDF_ARTIFACT_RENDERER_VERSION,
      });
      if (!completed || completed.status !== "ready") {
        return { kind: "in_progress" };
      }
      artifact = completed;
      claim = { kind: "ready", artifact: completed };
      continue;
    }
    if (claim.kind === "owner") {
      artifact = await renderOwnedReportPdf({
        operationId: params.operationId,
        generationId: params.generation.id,
        artifactId: artifact.id,
        storagePath: artifact.storagePath,
        payload: params.generation.snapshot,
        theme: params.theme,
      });
      await params.revalidateOrganizationAccess();
      claim = { kind: "ready", artifact };
      continue;
    }
    downloaded = await downloadReportPdfArtifact(artifact.storagePath);
    if (downloaded.data) {
      if (downloaded.data.size > REPORT_PDF_ARTIFACT_MAX_BYTES) throw new ReportPdfArtifactTooLargeError();
      break;
    }
    if (!isConfirmedReportPdfArtifactStorageAbsence(downloaded.error)) {
      throw downloaded.error ?? new Error("PDF artifact is unavailable.");
    }
    claim = await reclaimMissingReportPdfArtifact({
      artifactId: artifact.id,
      generationId: params.generation.id,
      createdByClerkId: params.userId,
      theme: params.theme,
      rendererVersion: REPORT_PDF_ARTIFACT_RENDERER_VERSION,
    });
    artifact = claim.artifact;
    await params.revalidateOrganizationAccess();
  }
  if (!downloaded?.data) throw new Error("PDF artifact recovery did not complete.");
  return downloaded;
}

export async function GET(request: Request, { params }: ReportPdfRouteContext) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    const unauthorized = unauthorizedJsonResponse({ hint: access.error });
    unauthorized.headers.set("Cache-Control", "private, no-store");
    return unauthorized;
  }

  const operationId = `report-pdf-${crypto.randomUUID()}`;
  const { id } = await params;
  const theme = parseTheme(new URL(request.url).searchParams.get("theme"));
  if (!theme) return NextResponse.json({ error: "Thème PDF invalide." }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });

  const snapshot = await resolvePdfSnapshot(access.userId, id, operationId);
  if ("response" in snapshot) return snapshot.response;
  const { generation } = snapshot;
  const rendererResponse = await validatePdfRenderer(generation, access.userId, operationId);
  if (rendererResponse) return rendererResponse;

  try {
    const downloaded = await deliverReportPdfArtifact({
      generation,
      userId: access.userId,
      theme,
      operationId,
      revalidateOrganizationAccess: async () => {
        if (generation.scopeKind === "organization" && generation.organizationScope) {
          await revalidateOrganizationReportScope(access.userId, generation.organizationScope);
        }
      },
    });
    if ("kind" in downloaded) {
      return NextResponse.json(
        { error: "Le PDF est en cours de préparation. Réessayez dans quelques instants.", code: "pdf_render_in_progress" },
        { status: 202, headers: { "Retry-After": "2", ...PRIVATE_NO_STORE_HEADERS } },
      );
    }
    if (!downloaded.data) throw new Error("PDF artifact recovery did not complete.");
    if (generation.scopeKind === "organization" && generation.organizationScope) {
      await revalidateOrganizationReportScope(access.userId, generation.organizationScope);
    }
    try {
      await appendAdminOperationAudit({
        operationId,
        at: new Date().toISOString(),
        actorUserId: access.userId,
        operationType: "admin_operation",
        outcome: "success",
        targetId: generation.id,
        details: { operation: "download_report_pdf", stage: "delivery", theme, rendererVersion: REPORT_PDF_ARTIFACT_RENDERER_VERSION },
      });
    } catch (auditError) {
      console.error("Report PDF delivery audit failed after artifact was ready", {
        operationId,
        generationId: generation.id,
        theme,
        error: auditError,
      });
      await auditFailure({ operationId, actorUserId: access.userId, targetId: generation.id, code: "audit_failed_after_pdf_ready" });
    }
    if (generation.scopeKind === "organization" && generation.organizationScope) {
      await revalidateOrganizationReportScope(access.userId, generation.organizationScope);
    }
    return new Response(downloaded.data.stream(), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${attachmentFilename(generation.filename)}"; filename*=UTF-8''${encodeURIComponent(attachmentFilename(generation.filename))}`,
        "Content-Length": String(downloaded.data.size),
        // Cache justification: generated PDFs contain private owner-scoped report data.
        ...PRIVATE_NO_STORE_HEADERS,
        "X-Report-Pdf-Renderer-Version": REPORT_PDF_ARTIFACT_RENDERER_VERSION,
      },
    });
  } catch (error) {
    if (error instanceof ReportPdfArtifactTooLargeError) {
      return NextResponse.json(
        { error: "Le PDF dépasse la taille maximale autorisée de 10 Mio." },
        { status: 413, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    if (error instanceof OrganizationServiceError && (error.status === 403 || error.status === 409)) {
      return NextResponse.json(
        { error: error.status === 403 ? "Le périmètre n'est plus autorisé." : "Le périmètre a changé pendant la génération du PDF." },
        { status: error.status, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    console.error("Report PDF generation or delivery failed", { operationId, generationId: generation.id, theme, error });
    await auditFailure({ operationId, actorUserId: access.userId, targetId: generation.id, code: "pdf_delivery_failed" });
    return NextResponse.json({ error: "Le PDF est indisponible pour le moment." }, { status: 503, headers: PRIVATE_NO_STORE_HEADERS });
  }
}
