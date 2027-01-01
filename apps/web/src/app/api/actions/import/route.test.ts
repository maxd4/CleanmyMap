import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { ActionDataQualitySummary } from "@/lib/actions/quality/data-quality-types";

const supabaseClient = createClient("http://localhost:54321", "test-anon-key");

const requireAdminAccessMock = vi.hoisted(() => vi.fn<typeof import("@/lib/authz").requireAdminAccess>());
const normalizeExternalActionImportMock = vi.hoisted(() => vi.fn<typeof import("@/lib/actions/unified-source").normalizeExternalActionImport>());
const createActionMock = vi.hoisted(() => vi.fn<typeof import("@/lib/actions/store").createAction>());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn<typeof import("@/lib/supabase/server").getSupabaseServerClient>());
const verifyDryRunProofMock = vi.hoisted(() => vi.fn<typeof import("@/lib/admin/import/dry-run-proof").verifyDryRunProof>());
const createDryRunProofMock = vi.hoisted(() => vi.fn<typeof import("@/lib/admin/import/dry-run-proof").createDryRunProof>());
const hashImportPayloadMock = vi.hoisted(() => vi.fn<typeof import("@/lib/admin/import/dry-run-proof").hashImportPayload>());
const appendAdminOperationAuditMock = vi.hoisted(() => vi.fn<typeof import("@/lib/admin/audit/operation-audit").appendAdminOperationAudit>());
const acquireBackpressureMock = vi.hoisted(() => vi.fn(() => ({ allowed: true as const })));
const releaseBackpressureMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/authz", () => ({
  requireAdminAccess: requireAdminAccessMock,
}));
vi.mock("@/lib/actions/unified-source", () => ({
  normalizeExternalActionImport: normalizeExternalActionImportMock,
}));
vi.mock("@/lib/actions/store", () => ({
  createAction: createActionMock,
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));
vi.mock("@/lib/admin/audit/operation-audit", () => ({
  appendAdminOperationAudit: appendAdminOperationAuditMock,
}));
vi.mock("@/lib/admin/import/dry-run-proof", () => ({
  createDryRunProof: createDryRunProofMock,
  hashImportPayload: hashImportPayloadMock,
  verifyDryRunProof: verifyDryRunProofMock,
}));
vi.mock("@/lib/backpressure", () => ({
  acquireBackpressure: acquireBackpressureMock,
  releaseBackpressure: releaseBackpressureMock,
}));

const quality = (status: "ok" | "blocking"): ActionDataQualitySummary => ({
  version: "test",
  status,
  anomalies: status === "blocking" ? [{ code: "partial_coordinates", severity: "blocking", message: "partial" }] : [],
  blockingAnomalies: status === "blocking" ? [{ code: "partial_coordinates", severity: "blocking", message: "partial" }] : [],
  warnings: [],
  geolocation: {
    state: status === "blocking" ? "partial" : "valid",
    provenance: "measured",
    hasCoordinates: status !== "blocking",
    hasGeometry: false,
  },
  provenance: { measures: "measured", geometry: "missing", impact: "derived" },
  confidence: null,
});

type NormalizedImportPayload = ReturnType<typeof import("@/lib/actions/unified-source").normalizeExternalActionImport>["payload"];

const normalizedPayload = (): NormalizedImportPayload => ({
  actionDate: "2026-08-04",
  locationLabel: "Quai de test",
  latitude: 48.85,
  longitude: 2.35,
  wasteKg: 4,
  cigaretteButts: 20,
  volunteersCount: 2,
  durationMinutes: 60,
  recordType: "action",
});

function payload(overrides: Record<string, unknown> = {}) {
  return {
    items: [
      {
        actionDate: "2026-08-04",
        locationLabel: "Quai de test",
        latitude: 48.85,
        longitude: 2.35,
        wasteKg: 4,
        cigaretteButts: 20,
        volunteersCount: 2,
        durationMinutes: 60,
        ...overrides,
      },
    ],
  };
}

function payloadWithItems(count: number) {
  return {
    items: Array.from({ length: count }, (_, index) => ({
      ...payload().items[0],
      actionDate: `2026-08-${String(index + 4).padStart(2, "0")}`,
    })),
  };
}

describe("POST /api/actions/import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    acquireBackpressureMock.mockReturnValue({ allowed: true });
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "admin-1" });
    hashImportPayloadMock.mockReturnValue("payload-hash");
    createDryRunProofMock.mockReturnValue({
      token: "proof-token-123456789012345678",
      expiresAt: "2026-08-04T12:20:00.000Z",
      payloadHash: "payload-hash",
    });
    verifyDryRunProofMock.mockReturnValue({ ok: true });
    getSupabaseServerClientMock.mockReturnValue(supabaseClient);
    appendAdminOperationAuditMock.mockResolvedValue(undefined);
    normalizeExternalActionImportMock.mockImplementation((input) => ({
      payload: {
        actionDate: input.dates.observedAt,
        locationLabel: input.location.label,
        latitude: input.location.latitude ?? undefined,
        longitude: input.location.longitude ?? undefined,
        wasteKg: input.metadata.wasteKg ?? null,
        cigaretteButts: input.metadata.cigaretteButts ?? null,
        volunteersCount: input.metadata.volunteersCount ?? 0,
        durationMinutes: input.metadata.durationMinutes ?? 0,
        notes: input.metadata.notes ?? undefined,
        recordType: "action",
      },
      dataQuality: quality("ok"),
    }));
  });

  it("rejects backpressure and unauthenticated requests before parsing or mutating", async () => {
    const { POST } = await import("./route");
    acquireBackpressureMock.mockReturnValueOnce({ allowed: false, reason: "busy", retryAfter: 3, position: 2 } as never);
    await expect(POST(new Request("http://localhost/api/actions/import", { method: "POST", body: "{}" })))
      .resolves.toMatchObject({ status: 429 });
    expect(requireAdminAccessMock).not.toHaveBeenCalled();

    requireAdminAccessMock.mockResolvedValueOnce({ ok: false, status: 401, code: "unauthenticated", message: "Authentication required" } as never);
    await expect(POST(new Request("http://localhost/api/actions/import", { method: "POST", body: "{}" })))
      .resolves.toMatchObject({ status: 401 });
    expect(releaseBackpressureMock).toHaveBeenCalled();
    expect(createActionMock).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid_json", "{", 400],
    ["invalid_payload", JSON.stringify({ items: [] }), 400],
    ["invalid_payload", JSON.stringify(payload({ visionEstimate: { cigaretteButtsCount: 12 } })), 400],
    ["invalid_payload", JSON.stringify(payload({ notes: '[cmm-meta]{"visionEstimate":{"butts":12}}' })), 400],
    ["invalid_payload", JSON.stringify(payload({ volunteersCount: 0 })), 400],
  ])("audits malformed input (%s) and does not create actions", async (code, body, status) => {
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/import", { method: "POST", body }));
    expect(response.status).toBe(status);
    expect(createActionMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(expect.objectContaining({
      operationType: "import_confirm",
      outcome: "error",
      details: { code },
    }));
  });

  it("rejects and audits an oversized import body before parsing or writing", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/import", {
      method: "POST",
      body: " ".repeat(8_000_001),
    }));

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: "payload_too_large" });
    expect(createActionMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(expect.objectContaining({
      operationType: "import_confirm",
      outcome: "error",
      details: { code: "payload_too_large" },
    }));
  });

  it("requires a proof and an exact confirmation before the write path", async () => {
    const { POST } = await import("./route");
    verifyDryRunProofMock.mockReturnValueOnce({ ok: false, code: "invalid" } as never);
    const missingProof = await POST(new Request("http://localhost/api/actions/import", {
      method: "POST",
      body: JSON.stringify({ ...payload(), confirmPhrase: "CONFIRMER IMPORT" }),
    }));
    expect(missingProof.status).toBe(409);
    expect(verifyDryRunProofMock).toHaveBeenCalledWith(expect.objectContaining({ token: "" }));
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(expect.objectContaining({ details: { code: "dry_run_required" } }));

    const missingPhrase = await POST(new Request("http://localhost/api/actions/import", {
      method: "POST",
      body: JSON.stringify({ ...payload(), dryRunProof: "proof-token-123456789012345678" }),
    }));
    expect(missingPhrase.status).toBe(409);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(expect.objectContaining({ details: { code: "confirmation_required" } }));
    expect(createActionMock).not.toHaveBeenCalled();
  });

  it.each([
    ["expired", "dry_run_expired"],
    ["mismatch", "dry_run_mismatch"],
    ["invalid", "dry_run_required"],
  ])("maps a rejected dry-run proof (%s) without mutation", async (verificationCode, expectedCode) => {
    verifyDryRunProofMock.mockReturnValueOnce({ ok: false, code: verificationCode } as never);
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/import", {
      method: "POST",
      body: JSON.stringify({ ...payload(), dryRunProof: "proof-token-123456789012345678", confirmPhrase: "CONFIRMER IMPORT" }),
    }));
    expect(response.status).toBe(409);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(expect.objectContaining({ details: { code: expectedCode } }));
    expect(createActionMock).not.toHaveBeenCalled();
  });

  it("reports geolocation coverage during dry-run", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions/import", {
        method: "POST",
        body: JSON.stringify(payload()),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "dry_run",
      count: 1,
      stats: { withCoordinates: 1, blockingAnomalies: 0 },
    });
    expect(normalizeExternalActionImportMock).toHaveBeenCalledTimes(1);
    const dryRunAudit = appendAdminOperationAuditMock.mock.calls.at(-1)?.[0];
    if (!dryRunAudit) throw new Error("Expected dry-run audit entry");
    expect(dryRunAudit).toMatchObject({
      operationType: "import_dry_run",
      outcome: "success",
      details: { count: 1, payloadHash: "payload-hash" },
    });
  });

  it("preserves the declared non-butt visual mass method during dry-run", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/import", {
      method: "POST",
      body: JSON.stringify(payload({ wasteMeasurementMethod: "estimation_visuelle" })),
    }));

    expect(response.status).toBe(200);
    expect(normalizeExternalActionImportMock).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ wasteMeasurementMethod: "estimation_visuelle" }),
    }));
  });

  it("does not let a dry-run query parameter select the write path", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions/import?dryRun=0", {
        method: "POST",
        body: JSON.stringify(payload()),
      }),
    );

    expect(response.status).toBe(200);
    expect(createActionMock).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({ status: "dry_run" });
  });

  it("keeps missing, partial and invalid geolocation counts distinct", async () => {
    const baseQuality = quality("ok");
    const missingQuality = {
      ...baseQuality,
      geolocation: {
        ...baseQuality.geolocation,
        state: "missing" as const,
        hasCoordinates: false,
      },
    };
    const partialQuality = quality("blocking");
    const invalidQuality = {
      ...partialQuality,
      geolocation: {
        ...partialQuality.geolocation,
        state: "invalid" as const,
      },
    };

    normalizeExternalActionImportMock
      .mockReturnValueOnce({ payload: normalizedPayload(), dataQuality: missingQuality })
      .mockReturnValueOnce({ payload: normalizedPayload(), dataQuality: partialQuality })
      .mockReturnValueOnce({ payload: normalizedPayload(), dataQuality: invalidQuality });

    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions/import?dryRun=1", {
        method: "POST",
        body: JSON.stringify({
          items: [payload().items[0], payload().items[0], payload().items[0]],
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      stats: {
        withCoordinates: 0,
        missingCoordinates: 1,
        partialCoordinates: 1,
        invalidCoordinates: 1,
      },
    });
  });

  it("refuses a confirmed import with a blocking normalized anomaly", async () => {
    normalizeExternalActionImportMock.mockReturnValueOnce({
      payload: {
        actionDate: "2026-08-04",
        locationLabel: "Quai de test",
        latitude: 48.85,
        longitude: undefined,
        wasteKg: 4,
        cigaretteButts: 20,
        volunteersCount: 2,
        durationMinutes: 60,
        recordType: "action",
      },
      dataQuality: quality("blocking"),
    });

    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions/import", {
        method: "POST",
        body: JSON.stringify({
          ...payload({ longitude: null }),
          dryRunProof: "proof-token-123456789012345678",
          confirmPhrase: "CONFIRMER IMPORT",
        }),
      }),
    );

    expect(response.status).toBe(422);
    expect(createActionMock).not.toHaveBeenCalled();
  });

  it("writes through createAction after a valid dry-run confirmation", async () => {
    createActionMock.mockResolvedValue({ id: "action-1" });
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions/import", {
        method: "POST",
        body: JSON.stringify({
          ...payload({
            declaredTotalDistanceMeters: 520,
            declaredStepCount: 908,
            declaredActivitySummarySource: "strava_declared",
          }),
          dryRunProof: "proof-token-123456789012345678",
          confirmPhrase: "CONFIRMER IMPORT",
        }),
      }),
    );

    expect(response.status).toBe(201);
    const createCall = createActionMock.mock.calls.at(0);
    if (!createCall) throw new Error("Expected createAction to be called");
    expect(createCall[0]).toBe(supabaseClient);
    expect(createCall[1]).toMatchObject({
      creationOrigin: "admin_import",
      payload: {
        recordType: "action",
        preparationData: {
          durationMinutesDeclared: true,
          declaredTotalDistanceMeters: 520,
          declaredStepCount: 908,
          declaredActivitySummarySource: "strava_declared",
        },
      },
      organizers: [],
      organizerRequirement: "optional",
      departmentAttribution: {
        trust: "trusted",
        source: "admin_import",
      },
    });
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    const successAudit = appendAdminOperationAuditMock.mock.calls.at(-1)?.[0];
    if (!successAudit) throw new Error("Expected import audit entry");
    expect(successAudit).toMatchObject({
      operationType: "import_confirm",
      outcome: "success",
      details: {
        count: 1,
        attemptedCount: 1,
        importedCount: 1,
        currentItemIndex: 0,
        totalCount: 1,
        stage: "audit_finalize",
      },
    });
  });

  it("audits a first item write failure without partial mutation", async () => {
    const externalError = "supabase item payload leaked";
    createActionMock.mockRejectedValue(new Error(externalError));

    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions/import", {
        method: "POST",
        body: JSON.stringify({
          ...payloadWithItems(1),
          dryRunProof: "proof-token-123456789012345678",
          confirmPhrase: "CONFIRMER IMPORT",
        }),
      }),
    );

    expect(response.status).toBe(500);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    const firstFailureAudit = appendAdminOperationAuditMock.mock.calls.at(-1)?.[0];
    if (!firstFailureAudit) throw new Error("Expected failed import audit entry");
    expect(firstFailureAudit).toMatchObject({
      operationType: "import_confirm",
      outcome: "error",
      details: {
        attemptedCount: 1,
        importedCount: 0,
        currentItemIndex: 0,
        failedItemIndex: 0,
        totalCount: 1,
        stage: "item_write",
        partialMutation: false,
      },
    });
    expect(JSON.stringify(appendAdminOperationAuditMock.mock.calls[0])).not.toContain(
      externalError,
    );
    expect(JSON.stringify(appendAdminOperationAuditMock.mock.calls[0])).not.toContain(
      "Quai de test",
    );
  });

  it("audits exact counters and partial mutation after an intermediate item failure", async () => {
    const externalError = "third-party database detail";
    createActionMock
      .mockResolvedValueOnce({ id: "action-1" })
      .mockResolvedValueOnce({ id: "action-2" })
      .mockRejectedValueOnce(new Error(externalError));

    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/actions/import", {
        method: "POST",
        body: JSON.stringify({
          ...payloadWithItems(3),
          dryRunProof: "proof-token-123456789012345678",
          confirmPhrase: "CONFIRMER IMPORT",
        }),
      }),
    );

    expect(response.status).toBe(500);
    expect(createActionMock).toHaveBeenCalledTimes(3);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    const partialFailureAudit = appendAdminOperationAuditMock.mock.calls.at(-1)?.[0];
    if (!partialFailureAudit) throw new Error("Expected partial failure audit entry");
    expect(partialFailureAudit).toMatchObject({
      operationType: "import_confirm",
      outcome: "error",
      details: {
        attemptedCount: 3,
        importedCount: 2,
        currentItemIndex: 2,
        failedItemIndex: 2,
        totalCount: 3,
        stage: "item_write",
        partialMutation: true,
      },
    });
    expect(JSON.stringify(appendAdminOperationAuditMock.mock.calls[0])).not.toContain(
      externalError,
    );
  });
});
