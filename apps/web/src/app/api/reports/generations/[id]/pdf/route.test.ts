import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const authMock = vi.hoisted(() => vi.fn());
const snapshotMock = vi.hoisted(() => vi.fn());
const claimMock = vi.hoisted(() => vi.fn());
const waitMock = vi.hoisted(() => vi.fn());
const readyMock = vi.hoisted(() => vi.fn());
const failedMock = vi.hoisted(() => vi.fn());
const reclaimMock = vi.hoisted(() => vi.fn());
const renderMock = vi.hoisted(() => vi.fn());
const auditMock = vi.hoisted(() => vi.fn());
const downloadMock = vi.hoisted(() => vi.fn());
const uploadMock = vi.hoisted(() => vi.fn());
const revalidateMock = vi.hoisted(() => vi.fn());
const InvalidReportGenerationIdErrorMock = vi.hoisted(() => class InvalidReportGenerationIdError extends Error {});
const InvalidReportGenerationSnapshotErrorMock = vi.hoisted(() => class InvalidReportGenerationSnapshotError extends Error {});
const ReportPdfArtifactTooLargeErrorMock = vi.hoisted(() => class ReportPdfArtifactTooLargeError extends Error {});

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: authMock }));
vi.mock("@/lib/reports/report-generation-history-store", () => ({
  getReportGenerationSnapshotById: snapshotMock,
  InvalidReportGenerationIdError: InvalidReportGenerationIdErrorMock,
}));
vi.mock("@/lib/reports/organization-report-history-access", () => ({ getAccessibleReportGenerationSnapshot: snapshotMock, revalidateOrganizationReportScope: revalidateMock }));
vi.mock("@/lib/organizations/service", () => ({ OrganizationServiceError: class OrganizationServiceError extends Error { constructor(public status: number) { super(); } } }));
vi.mock("@/lib/reports/report-generation-payload", () => ({
  InvalidReportGenerationSnapshotError: InvalidReportGenerationSnapshotErrorMock,
}));
vi.mock("@/lib/reports/report-generation-pdf-artifact-store", () => ({
  REPORT_PDF_ARTIFACT_BUCKET: "reports",
  REPORT_PDF_ARTIFACT_MAX_BYTES: 10 * 1024 * 1024,
  REPORT_PDF_ARTIFACT_RENDERER_VERSION: "chromium-official-report-pdf-v1",
  ReportPdfArtifactTooLargeError: ReportPdfArtifactTooLargeErrorMock,
  claimReportPdfArtifact: claimMock,
  downloadReportPdfArtifact: downloadMock,
  isConfirmedReportPdfArtifactStorageAbsence: (error: { status?: unknown; statusCode?: unknown; code?: unknown } | null) => error?.status === 404 || error?.statusCode === 404 || error?.code === "not_found",
  waitForReportPdfArtifact: waitMock,
  markReportPdfArtifactReady: readyMock,
  markReportPdfArtifactFailed: failedMock,
  reclaimMissingReportPdfArtifact: reclaimMock,
}));
vi.mock("@/lib/reports/report-pdf-renderer", () => ({ renderOfficialReportPdf: renderMock }));
vi.mock("@/lib/admin/audit/operation-audit", () => ({ appendAdminOperationAudit: auditMock }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: () => ({
    storage: {
      from: () => ({ download: downloadMock, upload: uploadMock }),
    },
  }),
}));

import { GET } from "./route";
import { OrganizationServiceError } from "@/lib/organizations/service";

const generationId = "11111111-1111-4111-8111-111111111111";
const generation = {
  id: generationId,
  filename: "rapport_reporting_annee_2026.pdf",
  generatedAt: "2026-10-18T08:00:00.000Z",
  scopeKind: "global" as const,
  scopeValue: "",
  scopeLabel: "Global",
  detailLevel: "default" as const,
  snapshot: {
    title: "Rapport historique",
    rubrique: "reporting",
    periode: "full_history",
    organizationType: "Global",
    data: { generatedAt: "2026-10-18T08:00:00.000Z", summary: ["État"] },
  },
};
const artifact = {
  id: "22222222-2222-4222-8222-222222222222",
  generationId,
  createdByClerkId: "user-1",
  theme: "impact" as const,
  rendererVersion: "chromium-official-report-pdf-v1",
  storagePath: `report-generations/${generationId}/chromium-official-report-pdf-v1/impact.pdf`,
  status: "rendering" as const,
  byteSize: null,
  updatedAt: "2026-10-18T08:00:00.000Z",
};

function request(theme = "impact") {
  return new Request(`http://localhost/api/reports/generations/${generationId}/pdf?theme=${theme}`);
}

describe("GET /api/reports/generations/[id]/pdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ ok: true, userId: "user-1" });
    snapshotMock.mockResolvedValue(generation);
    claimMock.mockResolvedValue({ kind: "owner", artifact });
    waitMock.mockResolvedValue({ ...artifact, status: "ready", byteSize: 3 });
    readyMock.mockResolvedValue({ ...artifact, status: "ready", byteSize: 3 });
    failedMock.mockResolvedValue(undefined);
    reclaimMock.mockResolvedValue({ kind: "owner", artifact });
    renderMock.mockResolvedValue(Buffer.from("%PDF-1.7"));
    auditMock.mockResolvedValue(undefined);
    uploadMock.mockResolvedValue({ error: null });
    downloadMock.mockResolvedValue({ data: new Blob(["%PDF-1.7"], { type: "application/pdf" }), error: null });
    revalidateMock.mockResolvedValue(undefined);
  });

  it("requires owner authentication before reading the snapshot", async () => {
    authMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(401);
    expect(snapshotMock).not.toHaveBeenCalled();
  });

  it("rejects an unsupported PDF theme before reading private history", async () => {
    const response = await GET(request("public"), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(400);
    expect(snapshotMock).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid id", new InvalidReportGenerationIdErrorMock(), 400],
    ["invalid snapshot", new InvalidReportGenerationSnapshotErrorMock(), 422],
    ["unavailable source", new Error("private store detail"), 503],
  ] as const)("maps %s history failures without a PDF", async (_label, error, expectedStatus) => {
    snapshotMock.mockRejectedValueOnce(error);
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(expectedStatus);
    expect(claimMock).not.toHaveBeenCalled();
  });

  it("renders a cache miss from the immutable snapshot and returns a real PDF", async () => {
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toContain("attachment");
    expect(await response.text()).toBe("%PDF-1.7");
    expect(renderMock).toHaveBeenCalledWith({ payload: generation.snapshot, theme: "impact" });
    expect(uploadMock).toHaveBeenCalledWith(
      artifact.storagePath,
      expect.any(Blob),
      expect.objectContaining({ contentType: "application/pdf", upsert: false }),
    );
    expect(readyMock).toHaveBeenCalledWith({ artifactId: artifact.id, byteSize: 8 });
  });

  it.each([
    ["legacy", { title: "Legacy", rubrique: "reporting", periode: "six_months", organizationType: "Global", data: { generatedAt: "2026-10-18T08:00:00.000Z" } }],
    ["v1", { ...generation.snapshot, snapshotSchemaVersion: 1 as const }],
    ["v2", { ...generation.snapshot, snapshotSchemaVersion: 2 as const, snapshotMetadata: { templateVersion: "reports-template-v1", rendererVersion: "official-report-html-v1" } }],
  ] as const)("renders %s snapshots through the compatible renderer without a new generation", async (_label, snapshot) => {
    snapshotMock.mockResolvedValueOnce({ ...generation, snapshot });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(renderMock).toHaveBeenCalledWith({ payload: snapshot, theme: "impact" });
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
  });

  it("returns the conserved artifact bytes identically and does not render a replacement", async () => {
    const originalBytes = "%PDF-conserved-original-bytes%";
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: originalBytes.length } });
    downloadMock.mockResolvedValueOnce({ data: new Blob([originalBytes], { type: "application/pdf" }), error: null });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(originalBytes);
    expect(renderMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("streams a ready PDF above the non-streaming Vercel response limit", async () => {
    const pdfBytes = new Uint8Array(4_500_001);
    pdfBytes.set(new TextEncoder().encode("%PDF-1.7"));
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: pdfBytes.byteLength } });
    downloadMock.mockResolvedValueOnce({ data: new Blob([pdfBytes], { type: "application/pdf" }), error: null });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Length")).toBe(String(pdfBytes.byteLength));
    expect(new Uint8Array(await response.arrayBuffer())).toHaveLength(pdfBytes.byteLength);
  });

  it("refuses an artifact above the bounded report PDF size", async () => {
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 10 * 1024 * 1024 + 1 } });
    downloadMock.mockResolvedValueOnce({ data: new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "application/pdf" }), error: null });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(413);
    expect(downloadMock).toHaveBeenCalledOnce();
    const body: unknown = await response.json();
    expect(body).toEqual({ error: "Le PDF dépasse la taille maximale autorisée de 10 Mio." });
  });

  it("reuses a ready artifact without rendering or quota work", async () => {
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 8 } });

    const response = await GET(request("scientific"), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(renderMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
    expect(claimMock).toHaveBeenCalledWith(expect.objectContaining({ theme: "scientific" }));
  });

  it("does not render a second copy while another request owns the artifact", async () => {
    claimMock.mockResolvedValueOnce({ kind: "rendering", artifact });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(renderMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
    expect(waitMock).toHaveBeenCalled();
  });

  it("returns a retryable status when another PDF generation has not completed", async () => {
    claimMock.mockResolvedValueOnce({ kind: "rendering", artifact });
    waitMock.mockResolvedValueOnce(null);
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(202);
    expect(response.headers.get("Retry-After")).toBe("2");
    expect(renderMock).not.toHaveBeenCalled();
  });

  it("serves a shared organization PDF to a newly authorized manager without changing artifact ownership", async () => {
    const scope = { organizationId: generationId, siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    const organizationGeneration = { ...generation, scopeKind: "organization" as const, scopeValue: generationId, organizationScope: scope };
    const originalArtifact = { ...artifact, createdByClerkId: "original-manager", status: "ready" as const, byteSize: 8 };
    authMock.mockResolvedValueOnce({ ok: true, userId: "current-manager" });
    snapshotMock.mockResolvedValueOnce(organizationGeneration);
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: originalArtifact });
    downloadMock.mockResolvedValueOnce({ data: new Blob(["%PDF-1.7"], { type: "application/pdf" }), error: null });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.text()).toBe("%PDF-1.7");
    expect(claimMock).toHaveBeenCalledWith(expect.objectContaining({ createdByClerkId: "current-manager" }));
    expect(revalidateMock).toHaveBeenCalledWith("current-manager", scope);
    expect(originalArtifact.createdByClerkId).toBe("original-manager");
  });

  it("does not reserve or download a PDF after organization access is revoked", async () => {
    authMock.mockResolvedValueOnce({ ok: true, userId: "revoked-manager" });
    snapshotMock.mockRejectedValueOnce(new OrganizationServiceError(403));

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(403);
    expect(claimMock).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it("still delivers the ready PDF when its success audit is unavailable", async () => {
    auditMock.mockRejectedValueOnce(new Error("audit unavailable")).mockResolvedValueOnce(undefined);

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(auditMock).toHaveBeenCalledTimes(2);
    expect(renderMock).toHaveBeenCalledTimes(1);
  });

  it.each([[403, "n'est plus autorisé"], [409, "a changé pendant la génération"]] as const)("withholds a rendered organization PDF after scope authorization changes (%i)", async (status, message) => {
    snapshotMock.mockResolvedValueOnce({ ...generation, scopeKind: "organization", organizationScope: { organizationId: generationId, siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" } });
    revalidateMock.mockRejectedValueOnce(new OrganizationServiceError(status));
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining(message) });
  });

  it.each(["recovery", "render", "delivery"] as const)("withholds organization PDF when access is revoked during %s", async (stage) => {
    const scope = { organizationId: generationId, siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    snapshotMock.mockResolvedValueOnce({ ...generation, scopeKind: "organization", organizationScope: scope });
    if (stage === "recovery") {
      claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 8 } });
      downloadMock.mockResolvedValueOnce({ data: null, error: { statusCode: 404, code: "not_found" } });
      reclaimMock.mockResolvedValueOnce({ kind: "owner", artifact });
      revalidateMock.mockRejectedValueOnce(new OrganizationServiceError(403));
    } else if (stage === "render") {
      claimMock.mockResolvedValueOnce({ kind: "owner", artifact });
      revalidateMock.mockRejectedValueOnce(new OrganizationServiceError(403));
    } else {
      claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 8 } });
      downloadMock.mockResolvedValueOnce({ data: new Blob(["%PDF-secret"], { type: "application/pdf" }), error: null });
      revalidateMock.mockRejectedValueOnce(new OrganizationServiceError(403));
    }

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(403);
    expect(response.headers.get("Content-Type")).not.toBe("application/pdf");
    expect(await response.text()).not.toContain("%PDF-secret");
    if (stage === "recovery") {
      expect(reclaimMock).toHaveBeenCalledOnce();
      expect(renderMock).not.toHaveBeenCalled();
    }
    if (stage === "render") {
      expect(renderMock).toHaveBeenCalledOnce();
      expect(downloadMock).not.toHaveBeenCalled();
    }
    if (stage === "delivery") expect(downloadMock).toHaveBeenCalledOnce();
  });

  it("fails closed when current organization permissions cannot be revalidated", async () => {
    snapshotMock.mockResolvedValueOnce({ ...generation, scopeKind: "organization", organizationScope: { organizationId: generationId, siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" } });
    revalidateMock.mockRejectedValueOnce(new OrganizationServiceError(503));
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Le PDF est indisponible pour le moment." });
  });

  it("fails explicitly when Storage cannot confirm the uploaded artifact", async () => {
    uploadMock.mockResolvedValueOnce({ error: new Error("storage upload failed") });
    downloadMock.mockResolvedValueOnce({ data: null, error: new Error("storage verification failed") });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(503);
    expect(failedMock).toHaveBeenCalledWith({ artifactId: artifact.id, errorCode: "pdf_render_failed" });
    expect(renderMock).toHaveBeenCalledTimes(1);
  });

  it("repairs a ready artifact after Storage confirms that its object is absent", async () => {
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 8 } });
    downloadMock
      .mockResolvedValueOnce({ data: null, error: { statusCode: 404, code: "not_found" } })
      .mockResolvedValueOnce({ data: new Blob(["%PDF-repaired"], { type: "application/pdf" }), error: null });
    reclaimMock.mockResolvedValueOnce({ kind: "owner", artifact });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(reclaimMock).toHaveBeenCalledWith(expect.objectContaining({
      artifactId: artifact.id,
      generationId,
      createdByClerkId: "user-1",
    }));
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(uploadMock).toHaveBeenCalledWith(
      artifact.storagePath,
      expect.any(Blob),
      expect.objectContaining({ upsert: false }),
    );
  });

  it("does not invalidate a ready artifact when Storage is temporarily unavailable", async () => {
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 8 } });
    downloadMock.mockResolvedValueOnce({ data: null, error: { status: 503, code: "service_unavailable" } });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(503);
    expect(reclaimMock).not.toHaveBeenCalled();
    expect(renderMock).not.toHaveBeenCalled();
    expect(failedMock).not.toHaveBeenCalled();
  });

  it("reconciles an already uploaded object without overwriting it", async () => {
    uploadMock.mockResolvedValueOnce({ error: { status: 409, code: "already_exists" } });
    downloadMock.mockResolvedValueOnce({
      data: new Blob(["%PDF-existing"], { type: "application/pdf" }),
      error: null,
    });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(200);
    expect(uploadMock).toHaveBeenCalledWith(
      artifact.storagePath,
      expect.any(Blob),
      expect.objectContaining({ upsert: false }),
    );
    expect(downloadMock).toHaveBeenCalledTimes(2);
    expect(readyMock).toHaveBeenCalledWith({ artifactId: artifact.id, byteSize: 13 });
    expect(failedMock).not.toHaveBeenCalled();
  });

  it("keeps an uncertain ready confirmation recoverable without downgrading or rerendering", async () => {
    readyMock.mockRejectedValueOnce(new Error("confirmation response lost"));

    const firstResponse = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(firstResponse.status).toBe(503);
    expect(failedMock).not.toHaveBeenCalled();
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(uploadMock).toHaveBeenCalledTimes(1);

    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 8 } });
    const secondResponse = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(secondResponse.status).toBe(200);
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(uploadMock).toHaveBeenCalledTimes(1);
  });

  it("refuses a source that is not owned or a renderer that is no longer available", async () => {
    snapshotMock.mockResolvedValueOnce(null);
    expect((await GET(request(), { params: Promise.resolve({ id: generationId }) })).status).toBe(404);

    snapshotMock.mockResolvedValueOnce({
      ...generation,
      snapshot: {
        ...generation.snapshot,
        snapshotMetadata: { templateVersion: "reports-template-v0", rendererVersion: "old" },
      },
    });
    expect((await GET(request(), { params: Promise.resolve({ id: generationId }) })).status).toBe(422);
    expect(claimMock).not.toHaveBeenCalled();
  });

  it("withholds organization PDF when access is revoked during final delivery audit", async () => {
    const scope = { organizationId: generationId, siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    snapshotMock.mockResolvedValueOnce({ ...generation, scopeKind: "organization", organizationScope: scope });
    claimMock.mockResolvedValueOnce({ kind: "ready", artifact: { ...artifact, status: "ready", byteSize: 8 } });
    downloadMock.mockResolvedValueOnce({ data: new Blob(["%PDF-secret"], { type: "application/pdf" }), error: null });
    revalidateMock.mockReset().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new OrganizationServiceError(403));

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Type")).not.toBe("application/pdf");
    expect(await response.text()).not.toContain("%PDF-secret");
    expect(auditMock).toHaveBeenCalledTimes(1);
  });

  it("sets private, no-store on PDF error and 202 in-progress responses", async () => {
    const invalidTheme = await GET(new Request(`http://localhost/api/reports/generations/${generationId}/pdf?theme=invalid`), { params: Promise.resolve({ id: generationId }) });
    expect(invalidTheme.status).toBe(400);
    expect(invalidTheme.headers.get("Cache-Control")).toBe("private, no-store");

    snapshotMock.mockResolvedValueOnce(null);
    const missing = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toBe("private, no-store");

    claimMock.mockResolvedValueOnce({ kind: "rendering", artifact });
    waitMock.mockResolvedValueOnce(null);
    const inProgress = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(inProgress.status).toBe(202);
    expect(inProgress.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
