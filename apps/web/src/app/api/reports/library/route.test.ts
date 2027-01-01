import { beforeEach, describe, expect, it, vi } from "vitest";

const listMock = vi.hoisted(() => vi.fn());
const activeMock = vi.hoisted(() => vi.fn());
const artifactMock = vi.hoisted(() => vi.fn());
const downloadMock = vi.hoisted(() => vi.fn());
const rateLimitMock = vi.hoisted(() => vi.fn());
const confirmedAbsenceMock = vi.hoisted(() => (error: { status?: unknown; statusCode?: unknown; code?: unknown } | null) => {
  if (!error) return false;
  return error.status === 404 || error.statusCode === 404 || error.code === "not_found";
});
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimit: rateLimitMock }));
vi.mock("@/lib/reports/report-publication-store", () => ({ listPublicReportLibraryPage: listMock, getActiveReportPublicationById: activeMock }));
vi.mock("@/lib/reports/report-generation-pdf-artifact-store", () => ({
  getReportPdfArtifactById: artifactMock,
  downloadReportPdfArtifact: downloadMock,
  isConfirmedReportPdfArtifactStorageAbsence: confirmedAbsenceMock,
  REPORT_PDF_ARTIFACT_MAX_BYTES: 10 * 1024 * 1024,
  REPORT_PDF_ARTIFACT_RENDERER_VERSION: "chromium-official-report-pdf-v1",
}));

import { GET as list } from "./route";
import { GET as item } from "./[id]/route";
import { GET as pdf } from "./[id]/pdf/route";

const publication = { id: "pub-1", generationId: "gen-private", artifactId: "artifact-private", createdByClerkId: "owner-private", title: "Rapport public", periodId: "six_months", scopeLabel: "Toutes les actions", theme: "impact" as const, publishedAt: "2026-10-18T11:00:00.000Z", revokedAt: null, publicAuthorLabel: null };

describe("public report library", () => {
  beforeEach(() => { vi.clearAllMocks(); rateLimitMock.mockResolvedValue(null); listMock.mockResolvedValue({ rows: [{ id: publication.id, title: publication.title, period: "Six mois", scope: publication.scopeLabel, theme: "impact", publishedAt: publication.publishedAt, authorLabel: null, viewUrl: "/api/reports/library/pub-1/pdf", downloadUrl: "/api/reports/library/pub-1/pdf?download=1" }], page: 1, pageSize: 12, total: 1, hasNextPage: false, hasPreviousPage: false }); activeMock.mockResolvedValue(publication); artifactMock.mockResolvedValue({ id: publication.artifactId, generationId: publication.generationId, theme: "impact", rendererVersion: "chromium-official-report-pdf-v1", status: "ready", storagePath: "private/object.pdf" }); downloadMock.mockResolvedValue({ data: new Blob(["%PDF-1.7"], { type: "application/pdf" }), error: null }); });
  it("lists only the safe public projection with server pagination", async () => { const response = await list(new Request("https://cleanmymap.test/api/reports/library?page=2&theme=impact")); expect(response.status).toBe(200); expect(listMock).toHaveBeenCalledWith(expect.objectContaining({ page: 2, theme: "impact" })); const body = await response.json(); expect(JSON.stringify(body)).not.toContain("gen-private"); expect(JSON.stringify(body)).not.toContain("owner-private"); });
  it("protects every public library read with rate limiting", async () => { const limited = new Response("Too many requests", { status: 429 }); rateLimitMock.mockResolvedValue(limited); expect(await list(new Request("https://cleanmymap.test/api/reports/library"))).toBe(limited); expect(await item(new Request("https://cleanmymap.test/api/reports/library/pub-1"), { params: Promise.resolve({ id: publication.id }) })).toBe(limited); expect(await pdf(new Request("https://cleanmymap.test/api/reports/library/pub-1/pdf"), { params: Promise.resolve({ id: publication.id }) })).toBe(limited); expect(listMock).not.toHaveBeenCalled(); expect(activeMock).not.toHaveBeenCalled(); expect(downloadMock).not.toHaveBeenCalled(); });
  it("does not cache or index public metadata that depends on revocation", async () => { const response = await list(new Request("https://cleanmymap.test/api/reports/library?page=2&theme=impact")); expect(response.headers.get("Cache-Control")).toBe("no-store"); expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow, noarchive"); const metadata = await item(new Request("https://cleanmymap.test/api/reports/library/pub-1"), { params: Promise.resolve({ id: publication.id }) }); expect(metadata.status).toBe(200); expect(metadata.headers.get("Cache-Control")).toBe("no-store"); expect(metadata.headers.get("X-Robots-Tag")).toBe("noindex, nofollow, noarchive"); });
  it("hides revoked items on direct metadata and PDF access", async () => { activeMock.mockResolvedValue(null); expect((await item(new Request("https://cleanmymap.test/api/reports/library/pub-1"), { params: Promise.resolve({ id: publication.id }) })).status).toBe(404); expect((await pdf(new Request("https://cleanmymap.test/api/reports/library/pub-1/pdf"), { params: Promise.resolve({ id: publication.id }) })).status).toBe(404); });
  it("does not turn publication or temporary Storage errors into confirmed absence", async () => { activeMock.mockRejectedValueOnce(new Error("database unavailable")); expect((await pdf(new Request("https://cleanmymap.test/api/reports/library/pub-1/pdf"), { params: Promise.resolve({ id: publication.id }) })).status).toBe(503); activeMock.mockResolvedValueOnce(publication); downloadMock.mockResolvedValueOnce({ data: null, error: { status: 503, code: "service_unavailable" } }); expect((await pdf(new Request("https://cleanmymap.test/api/reports/library/pub-1/pdf"), { params: Promise.resolve({ id: publication.id }) })).status).toBe(503); });
  it("maps a confirmed missing Storage object to absence without exposing its path", async () => { downloadMock.mockResolvedValueOnce({ data: null, error: { statusCode: 404, code: "not_found" } }); const response = await pdf(new Request("https://cleanmymap.test/api/reports/library/pub-1/pdf"), { params: Promise.resolve({ id: publication.id }) }); expect(response.status).toBe(404); expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow, noarchive"); expect(await response.text()).not.toContain("private/object.pdf"); });
  it("streams the private artifact through the server route without shared caching", async () => { const response = await pdf(new Request("https://cleanmymap.test/api/reports/library/pub-1/pdf?download=1"), { params: Promise.resolve({ id: publication.id }) }); expect(response.status).toBe(200); expect(response.headers.get("Content-Type")).toBe("application/pdf"); expect(response.headers.get("Content-Disposition")).toContain("attachment"); expect(response.headers.get("Content-Disposition")).not.toContain("private/object.pdf"); expect(response.headers.get("Cache-Control")).toBe("no-store"); expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow, noarchive"); });
  it("refuses oversized artifacts while preserving the no-store revocation boundary", async () => {
    downloadMock.mockResolvedValueOnce({
      data: new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "application/pdf" }),
      error: null,
    });
    const response = await pdf(
      new Request("https://cleanmymap.test/api/reports/library/pub-1/pdf"),
      { params: Promise.resolve({ id: publication.id }) },
    );
    expect(response.status).toBe(413);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
