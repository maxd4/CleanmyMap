import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { z } from "zod";

const requireAuthenticatedAccessMock = vi.hoisted(() => vi.fn());
const getSnapshotMock = vi.hoisted(() => vi.fn());
const persistDerivedMock = vi.hoisted(() => vi.fn());
const resolvePersistenceMock = vi.hoisted(() => vi.fn());
const reserveQuotaMock = vi.hoisted(() => vi.fn());
const releaseQuotaMock = vi.hoisted(() => vi.fn());
const verifyRateLimitMock = vi.hoisted(() => vi.fn());
const createRateLimitResponseMock = vi.hoisted(() => vi.fn());
const auditMock = vi.hoisted(() => vi.fn());
const revalidateMock = vi.hoisted(() => vi.fn());
const OrganizationServiceErrorMock = vi.hoisted(() => class OrganizationServiceError extends Error { constructor(public status: number) { super(); } });

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: requireAuthenticatedAccessMock }));
vi.mock("@/lib/organizations/service", () => ({ OrganizationServiceError: OrganizationServiceErrorMock }));
vi.mock("@/lib/reports/report-generation-history-store", () => ({
  getReportGenerationSnapshotById: getSnapshotMock,
  persistDerivedReportGeneration: persistDerivedMock,
  resolveDerivedReportGenerationPersistence: resolvePersistenceMock,
  InvalidReportGenerationIdError: class InvalidReportGenerationIdError extends Error {},
}));
vi.mock("@/lib/reports/organization-report-history-access", () => ({
  getAccessibleReportGenerationSnapshot: getSnapshotMock,
  revalidateOrganizationReportScope: revalidateMock,
}));
vi.mock("@/lib/reports/report-export-quota", () => ({
  reserveReportExportSlot: reserveQuotaMock,
  releaseReportExportSlot: releaseQuotaMock,
  resolveReportExportRole: async () => "benevole",
}));
vi.mock("@/lib/rate-limit/server", () => ({
  verifyRateLimit: verifyRateLimitMock,
  createServerRateLimitResponse: createRateLimitResponseMock,
}));
vi.mock("@/lib/admin/audit/operation-audit", () => ({ appendAdminOperationAudit: auditMock }));

import { POST } from "./route";
import { InvalidReportGenerationIdError } from "@/lib/reports/report-generation-history-store";
import { InvalidReportGenerationSnapshotError } from "@/lib/reports/report-generation-payload";
import { REPORT_ADVANCED_FILTER_DEFAULTS } from "@/lib/reports/report-advanced-filters";

const persistenceErrorSchema = z.object({
  code: z.string(),
  persisted: z.union([z.literal(true), z.literal(false), z.literal("unknown")]).optional(),
  generationId: z.string().optional(),
}).passthrough();

function lastAudit() {
  return auditMock.mock.calls.at(-1)?.[0];
}

const sourceId = "11111111-1111-4111-8111-111111111111";
const source = {
  id: sourceId,
  filename: "rapport_reporting_six_months.pdf",
  generatedAt: "2026-10-17T12:00:00.000Z",
  scopeKind: "global" as const,
  scopeValue: "",
  scopeLabel: "Global",
  detailLevel: "default" as const,
  snapshot: {
    title: "Rapport historique",
    rubrique: "reporting" as const,
    periode: "six_months" as const,
    organizationType: "Global",
    snapshotSchemaVersion: 2 as const,
    snapshotMetadata: {
      snapshotSchemaVersion: 2 as const,
      templateVersion: "reports-template-v1",
      rendererVersion: "official-report-html-v1",
      generationId: sourceId,
      sourceGenerationId: null,
      filtersVersion: "reports-filters-v1",
      advancedFiltersVersion: "reports-advanced-filters-v1",
      filters: REPORT_ADVANCED_FILTER_DEFAULTS,
      generatedAt: "2026-10-17T12:00:00.000Z",
      period: { id: "six_months" as const, from: "2026-04-17", to: "2026-10-17", timeZone: "UTC" as const },
      scope: { kind: "global" as const, value: "", label: "Global" },
      detailLevel: "default" as const,
      modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
      provenance: { type: "multi_action" as const, source: "public.actions" as const, resolvedAt: "2026-10-17T12:00:00.000Z", actionCount: 1 },
      methodology: { proxyVersion: "impact-proxy-2026.04-v1", qualityRulesVersion: "quality-2026.04-v1" },
      dataAvailability: { truncated: false, availableSources: ["actions"], failedSources: [], communityEvents: "unavailable" as const },
    },
    data: { generatedAt: "2026-10-17T12:00:00.000Z", summary: ["Source"] },
  },
};

const item = {
  id: "22222222-2222-4222-8222-222222222222",
  report: source.snapshot.title,
  period: "Six mois",
  perimeter: "Global",
  detail: "Par défaut",
  generatedAt: "17/10/2026 14:05",
};

function request() {
  return new Request(`http://localhost/api/reports/generations/${sourceId}`, { method: "POST" });
}

describe("POST /api/reports/generations/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    getSnapshotMock.mockResolvedValue(source);
    reserveQuotaMock.mockResolvedValue({ allowed: true, quotaDay: "2026-10-17" });
    releaseQuotaMock.mockResolvedValue(undefined);
    verifyRateLimitMock.mockResolvedValue({ allowed: true, retryAfter: 0 });
    createRateLimitResponseMock.mockReturnValue(null);
    persistDerivedMock.mockResolvedValue(item);
    resolvePersistenceMock.mockResolvedValue({ kind: "not_persisted" });
    auditMock.mockResolvedValue(undefined);
  });

  it("derives from the owner snapshot, consumes quota, and preserves lineage", async () => {
    const sourceBefore = structuredClone(source);
    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(200);
    expect(source).toEqual(sourceBefore);
    expect(getSnapshotMock).toHaveBeenCalledWith("user-1", sourceId);
    const persistCall = persistDerivedMock.mock.calls.at(-1)?.[0];
    expect(persistCall).toMatchObject({
      createdByClerkId: "user-1",
      source,
    });
    expect(persistCall?.generationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof persistCall?.generatedAt).toBe("string");
    expect(reserveQuotaMock).toHaveBeenCalledWith("user-1");
    await expect(response.json()).resolves.toMatchObject({ item, generation: { snapshot: {
      snapshotMetadata: { sourceGenerationId: sourceId },
    } } });
    expect(lastAudit()).toMatchObject({
      outcome: "success",
      targetId: item.id,
      details: { sourceGenerationId: sourceId },
    });
    expect(releaseQuotaMock).not.toHaveBeenCalled();
  });

  it("denies anonymous derivation before reading the source or consuming quota", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(401);
    expect(getSnapshotMock).not.toHaveBeenCalled();
    expect(reserveQuotaMock).not.toHaveBeenCalled();
    expect(persistDerivedMock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it("refuses a third-party or incompatible source before quota", async () => {
    getSnapshotMock.mockResolvedValueOnce(null);
    await expect(POST(request(), { params: Promise.resolve({ id: sourceId }) })).resolves.toMatchObject({ status: 404 });
    expect(reserveQuotaMock).not.toHaveBeenCalled();

    getSnapshotMock.mockRejectedValueOnce(new OrganizationServiceErrorMock(403));
    const forbiddenResponse = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(forbiddenResponse.status).toBe(403);
    expect(forbiddenResponse.headers.get("Cache-Control")).toBe("private, no-store");
    expect(reserveQuotaMock).not.toHaveBeenCalled();

    getSnapshotMock.mockRejectedValueOnce(new OrganizationServiceErrorMock(409));
    const conflictResponse = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(conflictResponse.status).toBe(409);
    expect(conflictResponse.headers.get("Cache-Control")).toBe("private, no-store");
    expect(reserveQuotaMock).not.toHaveBeenCalled();

    getSnapshotMock.mockResolvedValueOnce({
      ...source,
      snapshot: {
        ...source.snapshot,
        snapshotMetadata: { ...source.snapshot.snapshotMetadata, filtersVersion: "reports-filters-v0" },
      },
    });
    const incompatible = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(incompatible.status).toBe(422);
    expect(reserveQuotaMock).not.toHaveBeenCalled();
  });

  it("keeps the incompatible refusal when its audit is unavailable", async () => {
    getSnapshotMock.mockResolvedValueOnce({
      ...source,
      snapshot: {
        ...source.snapshot,
        snapshotMetadata: { ...source.snapshot.snapshotMetadata, filtersVersion: "reports-filters-v0" },
      },
    });
    auditMock.mockRejectedValueOnce(new Error("audit unavailable"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toEqual({
      error: "Ce snapshot ne contient pas les versions nécessaires pour créer une nouvelle version.",
    });
    expect(reserveQuotaMock).not.toHaveBeenCalled();
    expect(persistDerivedMock).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("rejects rate-limited and invalid-id derivation attempts before loading a source", async () => {
    createRateLimitResponseMock.mockReturnValueOnce(new Response("rate limited", { status: 429 }));
    const limited = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(limited.status).toBe(429);
    expect(getSnapshotMock).not.toHaveBeenCalled();
    expect(reserveQuotaMock).not.toHaveBeenCalled();

    createRateLimitResponseMock.mockReturnValue(null);
    getSnapshotMock.mockRejectedValueOnce(new InvalidReportGenerationIdError());
    const invalid = await POST(request(), { params: Promise.resolve({ id: "not-a-uuid" }) });
    expect(invalid.status).toBe(400);
    expect(reserveQuotaMock).not.toHaveBeenCalled();
  });

  it("maps unreadable source snapshots and storage failures without reserving quota", async () => {
    getSnapshotMock.mockRejectedValueOnce(new InvalidReportGenerationSnapshotError());
    const invalidSnapshot = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(invalidSnapshot.status).toBe(422);
    expect(reserveQuotaMock).not.toHaveBeenCalled();

    getSnapshotMock.mockRejectedValueOnce(new Error("history unavailable"));
    const unavailable = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(unavailable.status).toBe(503);
    expect(reserveQuotaMock).not.toHaveBeenCalled();
  });

  it("returns quota exhaustion and releases quota after persistence failure", async () => {
    reserveQuotaMock.mockResolvedValueOnce({ allowed: false, quotaDay: "2026-10-17" });
    expect((await POST(request(), { params: Promise.resolve({ id: sourceId }) })).status).toBe(429);
    expect(persistDerivedMock).not.toHaveBeenCalled();

    reserveQuotaMock.mockResolvedValueOnce({ allowed: true, quotaDay: "2026-10-17" });
    persistDerivedMock.mockRejectedValueOnce(new Error("db failure"));
    expect((await POST(request(), { params: Promise.resolve({ id: sourceId }) })).status).toBe(503);
    expect(releaseQuotaMock).toHaveBeenCalledWith({ userId: "user-1", reservation: { allowed: true, quotaDay: "2026-10-17" } });
    const persistenceCall = resolvePersistenceMock.mock.calls.at(-1)?.[0];
    expect(persistenceCall).toMatchObject({
      sourceGenerationId: sourceId,
    });
    expect(persistenceCall?.generationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("maps a quota RPC failure before attempting derived persistence", async () => {
    reserveQuotaMock.mockRejectedValueOnce(new Error("quota unavailable"));

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Quota d'export temporairement indisponible.",
    });
    expect(persistDerivedMock).not.toHaveBeenCalled();
    expect(releaseQuotaMock).not.toHaveBeenCalled();
    expect(lastAudit()?.details).toMatchObject({ stage: "quota", code: "quota_unavailable" });
  });

  it("reconciles a lost derived insert response without releasing quota", async () => {
    const reconciledItem = { ...item, id: "33333333-3333-4333-8333-333333333333" };
    persistDerivedMock.mockRejectedValueOnce(new Error("lost insert response"));
    resolvePersistenceMock.mockResolvedValueOnce({ kind: "persisted", item: reconciledItem });

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(200);
    expect(resolvePersistenceMock).toHaveBeenCalledWith(expect.objectContaining({
      createdByClerkId: "user-1",
      sourceGenerationId: sourceId,
    }));
    expect(releaseQuotaMock).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({ item: reconciledItem });
  });

  it("keeps an explicit persistence failure response when its audit also fails", async () => {
    persistDerivedMock.mockRejectedValueOnce(new Error("db failure"));
    resolvePersistenceMock.mockResolvedValueOnce({ kind: "not_persisted" });
    auditMock.mockRejectedValueOnce(new Error("audit unavailable"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Impossible d'enregistrer la nouvelle version du rapport.",
    });
    expect(releaseQuotaMock).toHaveBeenCalledWith({ userId: "user-1", reservation: { allowed: true, quotaDay: "2026-10-17" } });
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("keeps the quota and reports persisted state when the success audit fails", async () => {
    auditMock
      .mockRejectedValueOnce(new Error("audit unavailable"))
      .mockResolvedValueOnce(undefined);

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(503);
    const body = persistenceErrorSchema.parse(await response.json());
    expect(body).toMatchObject({
      code: "audit_failed_after_persistence",
      persisted: true,
    });
    expect(typeof body.generationId).toBe("string");
    expect(persistDerivedMock).toHaveBeenCalledTimes(1);
    expect(resolvePersistenceMock).not.toHaveBeenCalled();
    expect(releaseQuotaMock).not.toHaveBeenCalled();
    expect(auditMock).toHaveBeenCalledTimes(2);
    expect(auditMock.mock.calls[1]?.[0]).toMatchObject({
      outcome: "error",
      targetId: item.id,
      details: {
        stage: "audit",
        code: "audit_failed_after_persistence",
      },
    });
  });

  it("does not release quota when persistence cannot be resolved", async () => {
    persistDerivedMock.mockRejectedValueOnce(new Error("network timeout"));
    resolvePersistenceMock.mockResolvedValueOnce({ kind: "uncertain" });

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: "persistence_uncertain",
      persisted: "unknown",
    });
    expect(releaseQuotaMock).not.toHaveBeenCalled();
    expect(lastAudit()).toMatchObject({
      outcome: "error",
      details: { code: "persistence_uncertain" },
    });
  });

  it("keeps persistence uncertainty when its audit cannot be recorded", async () => {
    persistDerivedMock.mockRejectedValueOnce(new Error("network timeout"));
    resolvePersistenceMock.mockResolvedValueOnce({ kind: "uncertain" });
    auditMock.mockRejectedValueOnce(new Error("audit unavailable"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: "persistence_uncertain",
      persisted: "unknown",
    });
    expect(releaseQuotaMock).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("keeps the persisted result when both success and replacement audits fail", async () => {
    auditMock
      .mockRejectedValueOnce(new Error("audit unavailable"))
      .mockRejectedValueOnce(new Error("replacement audit unavailable"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: "audit_failed_after_persistence",
      persisted: true,
    });
    expect(releaseQuotaMock).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("returns the same owner-scoped not-found result for an absent snapshot", async () => {
    getSnapshotMock.mockResolvedValueOnce(null);

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(404);
    expect(reserveQuotaMock).not.toHaveBeenCalled();
    expect(persistDerivedMock).not.toHaveBeenCalled();
  });

  it("returns the rate-limit response unchanged and does not read history", async () => {
    const limited = new Response("retry later", { status: 429 });
    createRateLimitResponseMock.mockReturnValueOnce(limited);

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response).toBe(limited);
    expect(getSnapshotMock).not.toHaveBeenCalled();
    expect(reserveQuotaMock).not.toHaveBeenCalled();
  });

  it("does not persist a derivation when the final quota slot is already used", async () => {
    reserveQuotaMock.mockResolvedValueOnce({ allowed: false, quotaDay: "2026-10-17" });

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(429);
    expect(persistDerivedMock).not.toHaveBeenCalled();
    expect(releaseQuotaMock).not.toHaveBeenCalled();
  });

  it("keeps the original snapshot untouched when persistence fails", async () => {
    const before = structuredClone(source);
    persistDerivedMock.mockRejectedValueOnce(new Error("insert failed"));
    resolvePersistenceMock.mockResolvedValueOnce({ kind: "not_persisted" });

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(503);
    expect(source).toEqual(before);
    expect(releaseQuotaMock).toHaveBeenCalledTimes(1);
  });

  it("does not consume quota for a snapshot with an invalid schema version", async () => {
    getSnapshotMock.mockResolvedValueOnce({
      ...source,
      snapshot: {
        ...source.snapshot,
        snapshotSchemaVersion: 1,
      },
    });

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(422);
    expect(reserveQuotaMock).not.toHaveBeenCalled();
    expect(persistDerivedMock).not.toHaveBeenCalled();
  });

  it("keeps a source-owned derivation scoped to the authenticated actor", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId: "owner-2" });
    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(200);
    expect(getSnapshotMock).toHaveBeenCalledWith("owner-2", sourceId);
    expect(persistDerivedMock.mock.calls.at(-1)?.[0]).toMatchObject({ createdByClerkId: "owner-2" });
    expect(reserveQuotaMock).toHaveBeenCalledWith("owner-2");
  });

  it("withholds organization derivation and releases quota when revoked before persistence", async () => {
    const orgScope = {
      organizationId: "33333333-3333-4333-8333-333333333333",
      siteId: null,
      campaignId: null,
      from: "2026-01-01",
      to: "2026-12-31",
    };
    getSnapshotMock.mockResolvedValueOnce({
      ...source,
      scopeKind: "organization",
      scopeValue: orgScope.organizationId,
      organizationScope: orgScope,
    });
    revalidateMock.mockReset().mockRejectedValueOnce(new OrganizationServiceErrorMock(403));

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(persistDerivedMock).not.toHaveBeenCalled();
    expect(releaseQuotaMock).toHaveBeenCalledTimes(1);
  });

  it.each([403, 409] as const)("withholds derived organization snapshot without refunding quota when scope changes (%i) after persistence", async (status) => {
    const orgScope = {
      organizationId: "33333333-3333-4333-8333-333333333333",
      siteId: null,
      campaignId: null,
      from: "2026-01-01",
      to: "2026-12-31",
    };
    getSnapshotMock.mockResolvedValueOnce({
      ...source,
      scopeKind: "organization",
      scopeValue: orgScope.organizationId,
      organizationScope: orgScope,
    });
    revalidateMock.mockReset().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new OrganizationServiceErrorMock(status));

    const response = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    const body = await response.json();

    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(body).not.toHaveProperty("item");
    expect(body).not.toHaveProperty("generation");
    expect(persistDerivedMock).toHaveBeenCalledTimes(1);
    expect(releaseQuotaMock).not.toHaveBeenCalled();
  });

  it("sets private, no-store on derivation error responses", async () => {
    reserveQuotaMock.mockResolvedValueOnce({ allowed: false, quotaDay: "2026-10-17" });
    const quotaResponse = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(quotaResponse.status).toBe(429);
    expect(quotaResponse.headers.get("Cache-Control")).toBe("private, no-store");

    persistDerivedMock.mockRejectedValueOnce(new Error("uncertain"));
    resolvePersistenceMock.mockResolvedValueOnce({ kind: "uncertain" });
    const uncertainResponse = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(uncertainResponse.status).toBe(503);
    expect(uncertainResponse.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("enforces private, no-store on auth/rate-limit boundary and keeps 403/503 when quota release fails", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });
    const unauth = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("Cache-Control")).toBe("private, no-store");

    createRateLimitResponseMock.mockReturnValueOnce(new Response(JSON.stringify({ error: "rate" }), { status: 429, headers: { "Retry-After": "12" } }));
    const rateLimited = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.headers.get("Cache-Control")).toBe("private, no-store");
    expect(rateLimited.headers.get("Retry-After")).toBe("12");

    const orgScope = { organizationId: "33333333-3333-4333-8333-333333333333", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    getSnapshotMock.mockResolvedValueOnce({ ...source, scopeKind: "organization", scopeValue: orgScope.organizationId, organizationScope: orgScope });
    revalidateMock.mockReset().mockRejectedValueOnce(new OrganizationServiceErrorMock(403));
    releaseQuotaMock.mockRejectedValueOnce(new Error("quota release failed"));
    const forbidden = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("Cache-Control")).toBe("private, no-store");

    getSnapshotMock.mockResolvedValueOnce({ ...source, scopeKind: "organization", scopeValue: orgScope.organizationId, organizationScope: orgScope });
    revalidateMock.mockReset().mockRejectedValueOnce(new OrganizationServiceErrorMock(503));
    const unavailable = await POST(request(), { params: Promise.resolve({ id: sourceId }) });
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
