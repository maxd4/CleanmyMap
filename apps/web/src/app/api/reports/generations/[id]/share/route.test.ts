import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const authMock = vi.hoisted(() => vi.fn());
const rateLimitMock = vi.hoisted(() => vi.fn());
const snapshotMock = vi.hoisted(() => vi.fn());
const artifactMock = vi.hoisted(() => vi.fn());
const downloadMock = vi.hoisted(() => vi.fn());
const listMock = vi.hoisted(() => vi.fn());
const tokenMock = vi.hoisted(() => vi.fn(() => "a".repeat(43)));
const createMock = vi.hoisted(() => vi.fn());
const auditMock = vi.hoisted(() => vi.fn());
const InvalidReportGenerationIdErrorMock = vi.hoisted(() => class InvalidReportGenerationIdError extends Error {});
const InvalidReportGenerationSnapshotErrorMock = vi.hoisted(() => class InvalidReportGenerationSnapshotError extends Error {});

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: authMock }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: rateLimitMock }));
vi.mock("@/lib/reports/report-generation-history-store", () => ({
  getReportGenerationSnapshotById: snapshotMock,
  InvalidReportGenerationIdError: InvalidReportGenerationIdErrorMock,
}));
vi.mock("@/lib/reports/report-generation-payload", () => ({
  InvalidReportGenerationSnapshotError: InvalidReportGenerationSnapshotErrorMock,
}));
vi.mock("@/lib/reports/report-generation-pdf-artifact-store", () => ({
  downloadReportPdfArtifact: downloadMock,
  getReportPdfArtifactForOwner: artifactMock,
  isConfirmedReportPdfArtifactStorageAbsence: (error: { status?: unknown; statusCode?: unknown; code?: unknown } | null) => error?.status === 404 || error?.statusCode === 404 || error?.code === "not_found",
  REPORT_PDF_ARTIFACT_BUCKET: "reports",
  REPORT_PDF_ARTIFACT_RENDERER_VERSION: "chromium-official-report-pdf-v1",
}));
vi.mock("@/lib/reports/report-generation-pdf-share-store", () => ({
  createReportPdfShare: createMock,
  createReportPdfShareToken: tokenMock,
  isReportPdfShareExpiryValid: (value: number) => Number.isInteger(value) && value >= 3600 && value <= 30 * 24 * 3600,
  listReportPdfSharesForOwner: listMock,
  REPORT_PDF_SHARE_MAX_EXPIRY_SECONDS: 30 * 24 * 3600,
  REPORT_PDF_SHARE_MIN_EXPIRY_SECONDS: 3600,
}));
vi.mock("@/lib/admin/audit/operation-audit", () => ({ appendAdminOperationAudit: auditMock }));
vi.mock("@/lib/app-url.mjs", () => ({ resolvePublicAppUrl: () => "https://cleanmymap.test" }));

import { GET, POST } from "./route";

const previewResponseSchema = z.object({
  preview: z.object({
    generationId: z.string(),
    artifactReady: z.boolean(),
    communicatedContent: z.string(),
  }).passthrough(),
  shares: z.array(z.object({ id: z.string(), theme: z.string() }).passthrough()),
}).passthrough();
const shareCreatedResponseSchema = z.object({ shareUrl: z.string() }).passthrough();
const shareAuditWarningResponseSchema = z.object({ auditWarning: z.boolean() }).passthrough();

const generationId = "11111111-1111-4111-8111-111111111111";
const artifact = {
  id: "22222222-2222-4222-8222-222222222222",
  generationId,
  createdByClerkId: "owner-1",
  theme: "impact" as const,
  rendererVersion: "chromium-official-report-pdf-v1",
  storagePath: "report-generations/immutable/impact.pdf",
  status: "ready" as const,
  byteSize: 8,
  updatedAt: "2026-10-18T00:00:00.000Z",
};
const share = {
  id: "33333333-3333-4333-8333-333333333333",
  generationId,
  artifactId: artifact.id,
  createdByClerkId: "owner-1",
  theme: "impact" as const,
  rendererVersion: artifact.rendererVersion,
  expiresAt: "2026-10-19T00:00:00.000Z",
  revokedAt: null,
  createdAt: "2026-10-18T00:00:00.000Z",
};
const generation = {
  id: generationId,
  filename: "rapport_historique.pdf",
  generatedAt: "2026-10-18T00:00:00.000Z",
  scopeKind: "global" as const,
  scopeValue: "",
  scopeLabel: "Toutes les actions",
  detailLevel: "default" as const,
  snapshot: {
    title: "Rapport historique",
    rubrique: "reporting",
    periode: "full_history",
    organizationType: "Global",
    data: { generatedAt: "2026-10-18T00:00:00.000Z", summary: ["État"] },
  },
};

function request(body?: unknown): Request {
  return new Request(`https://cleanmymap.test/api/reports/generations/${generationId}/share`, {
    method: body ? "POST" : "GET",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
}

describe("historical report PDF sharing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    rateLimitMock.mockResolvedValue(null);
    snapshotMock.mockResolvedValue(generation);
    artifactMock.mockResolvedValue(artifact);
    downloadMock.mockResolvedValue({ data: new Blob(["%PDF-1.7"], { type: "application/pdf" }), error: null });
    listMock.mockResolvedValue([share]);
    tokenMock.mockReturnValue("a".repeat(43));
    createMock.mockResolvedValue(share);
    auditMock.mockResolvedValue(undefined);
  });

  it("requires the owner before any preview or storage access", async () => {
    authMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(401);
    expect(snapshotMock).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it("rejects unsupported preview themes before loading private history", async () => {
    const response = await GET(new Request(`https://cleanmymap.test/api/reports/generations/${generationId}/share?theme=public`), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(400);
    expect(snapshotMock).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid id", new InvalidReportGenerationIdErrorMock(), 400],
    ["invalid snapshot", new InvalidReportGenerationSnapshotErrorMock(), 422],
    ["unavailable history", new Error("private backend detail"), 503],
  ] as const)("maps %s history failures without returning metadata", async (_label, error, expectedStatus) => {
    snapshotMock.mockRejectedValueOnce(error);
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(expectedStatus);
    expect(artifactMock).not.toHaveBeenCalled();
  });

  it("returns not found when the owner scoped report no longer exists", async () => {
    snapshotMock.mockResolvedValueOnce(null);
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(404);
    expect(listMock).not.toHaveBeenCalled();
  });

  it("maps private share preview store failures to a safe response", async () => {
    listMock.mockRejectedValueOnce(new Error("private store detail"));
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Le partage du PDF est temporairement indisponible." });
  });

  it("refuses public link creation for organization snapshots", async () => {
    snapshotMock.mockResolvedValueOnce({ ...generation, scopeKind: "organization" });
    const preview = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    expect(preview.status).toBe(403);
    snapshotMock.mockResolvedValueOnce({ ...generation, scopeKind: "organization" });
    const created = await POST(request({ theme: "impact", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });
    expect(created.status).toBe(403);
    expect(createMock).not.toHaveBeenCalled();
    expect(artifactMock).not.toHaveBeenCalled();
  });

  it("returns a preview without exposing a token and lists only share metadata", async () => {
    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    const body = previewResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.preview).toMatchObject({ generationId, artifactReady: true });
    expect(body.preview.communicatedContent).toContain("PDF");
    expect(body.shares).toHaveLength(1);
    expect(body.shares).toEqual([{
      id: share.id,
      theme: share.theme,
      rendererVersion: share.rendererVersion,
      expiresAt: share.expiresAt,
      revokedAt: share.revokedAt,
      createdAt: share.createdAt,
    }]);
    expect(JSON.stringify(body)).not.toContain("a".repeat(43));
  });

  it("preserves the complete share projection and its cardinality", async () => {
    const secondShare = {
      ...share,
      id: "44444444-4444-4444-8444-444444444444",
      theme: "scientific" as const,
      expiresAt: "2026-10-20T00:00:00.000Z",
    };
    listMock.mockResolvedValueOnce([share, secondShare]);

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });
    const body = previewResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.shares).toHaveLength(2);
    expect(body.shares).toEqual([
      {
        id: share.id,
        theme: share.theme,
        rendererVersion: share.rendererVersion,
        expiresAt: share.expiresAt,
        revokedAt: share.revokedAt,
        createdAt: share.createdAt,
      },
      {
        id: secondShare.id,
        theme: secondShare.theme,
        rendererVersion: secondShare.rendererVersion,
        expiresAt: secondShare.expiresAt,
        revokedAt: secondShare.revokedAt,
        createdAt: secondShare.createdAt,
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("a".repeat(43));
  });

  it("rate-limits owner share reads before loading the private report", async () => {
    const limitedResponse = new Response("Too many requests", { status: 429 });
    rateLimitMock.mockResolvedValueOnce(limitedResponse);

    const response = await GET(request(), { params: Promise.resolve({ id: generationId }) });

    expect(response).toBe(limitedResponse);
    expect(snapshotMock).not.toHaveBeenCalled();
    expect(artifactMock).not.toHaveBeenCalled();
    expect(listMock).not.toHaveBeenCalled();
  });

  it("creates one expiring link for the ready exact variant without quota work", async () => {
    const response = await POST(request({ theme: "impact", expiresInSeconds: 24 * 60 * 60 }), { params: Promise.resolve({ id: generationId }) });
    const body = shareCreatedResponseSchema.parse(await response.json());

    expect(response.status).toBe(201);
    expect(body.shareUrl).toBe(`https://cleanmymap.test/api/reports/shared/${"a".repeat(43)}`);
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ generationId, artifactId: artifact.id, theme: "impact", token: "a".repeat(43) }));
    expect(auditMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the persisted link usable when its success audit fails", async () => {
    auditMock.mockRejectedValueOnce(new Error("audit unavailable"));

    const response = await POST(request({ theme: "impact", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });
    const body = shareAuditWarningResponseSchema.parse(await response.json());

    expect(response.status).toBe(201);
    expect(body.auditWarning).toBe(true);
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it("refuses to create a link before the PDF artifact exists", async () => {
    artifactMock.mockResolvedValueOnce(null);

    const response = await POST(request({ theme: "scientific", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(409);
    expect(createMock).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it.each([3600 - 1, 30 * 24 * 60 * 60 + 1, 3600.5])("rejects an out-of-contract expiry (%s) before loading history", async (expiresInSeconds) => {
    const response = await POST(request({ theme: "impact", expiresInSeconds }), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(400);
    expect(snapshotMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("keeps a temporary Storage failure distinct from a confirmed missing PDF", async () => {
    downloadMock.mockResolvedValueOnce({ data: null, error: { status: 503, code: "service_unavailable" } });

    const response = await POST(request({ theme: "impact", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });

    expect(response.status).toBe(503);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and invalid themes before reading history", async () => {
    const malformed = await POST(new Request(`https://cleanmymap.test/api/reports/generations/${generationId}/share`, { method: "POST", body: "{" }), { params: Promise.resolve({ id: generationId }) });
    const invalidTheme = await POST(request({ theme: "public", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });
    expect(malformed.status).toBe(400);
    expect(invalidTheme.status).toBe(400);
    expect(snapshotMock).not.toHaveBeenCalled();
  });

  it("returns not found when the report disappears before a private link is created", async () => {
    snapshotMock.mockResolvedValueOnce(null);
    const response = await POST(request({ theme: "impact", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(404);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("requires the exact PDF variant to be ready before link creation", async () => {
    artifactMock.mockResolvedValueOnce({ ...artifact, status: "rendering" });
    const response = await POST(request({ theme: "impact", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(409);
    expect(downloadMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("maps a confirmed missing PDF object separately from temporary storage errors", async () => {
    downloadMock.mockResolvedValueOnce({ data: null, error: { statusCode: 404, code: "not_found" } });
    const response = await POST(request({ theme: "impact", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(409);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("maps a persistence failure without exposing storage details", async () => {
    createMock.mockRejectedValueOnce(new Error("private insert detail"));
    const response = await POST(request({ theme: "impact", expiresInSeconds: 3600 }), { params: Promise.resolve({ id: generationId }) });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Le lien de partage n'a pas pu être créé." });
  });
});
