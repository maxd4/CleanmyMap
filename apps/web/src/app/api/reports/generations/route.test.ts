import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const organizationBuilderMock = vi.hoisted(() => vi.fn());
const revalidateOrganizationScopeMock = vi.hoisted(() => vi.fn());
const organizationErrorClasses = vi.hoisted(() => ({ ErrorType: class OrganizationServiceError extends Error { constructor(public status: number) { super(); } } }));
vi.mock("@/lib/reports/organization-report-generation", () => ({ buildOrganizationReportGenerationInput: organizationBuilderMock }));
vi.mock("@/lib/reports/organization-report-history-access", () => ({ revalidateOrganizationReportScope: revalidateOrganizationScopeMock }));
vi.mock("@/lib/organizations/service", () => ({ OrganizationServiceError: organizationErrorClasses.ErrorType }));
import { multiInput, validPayload, validSnapshotPayload } from "@/__tests__/support/reports-generations-fixtures";
import type { ReportGenerationHistoryInput } from "@/lib/reports/report-generation-history-contract";
import { reportGenerationMocks, setupPostReportGenerationDefaults } from "@/__tests__/support/reports-generations-route";

const {
  requireAuthenticatedAccessMock,
  persistReportGenerationMock,
  resolveDirectReportGenerationPersistenceMock,
  appendAdminOperationAuditMock,
  getReportExportAvailabilityMock,
  reserveReportExportSlotMock,
  releaseReportExportSlotMock,
  resolveSingleActionReportContractMock,
  buildSingleActionReportGenerationInputMock,
  buildMultiActionReportGenerationInputMock,
  SingleActionReportTargetUnavailableErrorMock,
  MultiActionReportPeriodInvalidErrorMock,
  MultiActionReportScopeUnavailableErrorMock,
  MultiActionReportEmptyErrorMock,
  MultiActionReportSourceUnavailableErrorMock,
  ReportAdvancedFilterSourceUnavailableErrorMock,
  mockRejectedRateLimit,
  rateLimitMocks,
} = reportGenerationMocks;

import { POST } from "./route";

function postRequest(body: unknown = validPayload, headers?: HeadersInit) {
  return new Request("http://localhost/api/reports/generations", {
    method: "POST",
    ...(headers ? { headers } : {}),
    body: JSON.stringify(body),
  });
}

function lastAudit() {
  return appendAdminOperationAuditMock.mock.calls.at(-1)?.[0];
}

function expectLastAuditDetails(expected: Record<string, unknown>) {
  expect(lastAudit()?.details).toMatchObject(expected);
}

describe("POST /api/reports/generations", () => {
  beforeEach(() => {
    setupPostReportGenerationDefaults();
  });

  it("denies anonymous callers before persistence", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });

    const response = await POST(postRequest());

    expect(response.status).toBe(401);
    expect(rateLimitMocks.verifyRateLimit).not.toHaveBeenCalled();
    expect(getReportExportAvailabilityMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).not.toHaveBeenCalled();
  });

  it("persists one validated snapshot with the Clerk actor", async () => {
    const response = await POST(postRequest(validPayload, { "Content-Type": "application/json" }));

    expect(response.status).toBe(200);
    expect(persistReportGenerationMock.mock.calls[0]?.[0]).toMatchObject({
      createdByClerkId: "user-1",
      input: { ...multiInput, theme: "impact" },
    });
    expect(reserveReportExportSlotMock).toHaveBeenCalledWith("user-1");
    expect(reserveReportExportSlotMock.mock.invocationCallOrder[0]).toBeLessThan(
      persistReportGenerationMock.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
    await expect(response.json()).resolves.toMatchObject({
      item: { id: "generation-1" },
      filename: "rapport_reporting_six_months.pdf",
    });
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock.mock.calls[0]?.[0]).toMatchObject({
      actorUserId: "user-1",
      operationType: "admin_operation",
      outcome: "success",
      targetId: "generation-1",
      details: {
        operation: "persist_report_generation",
        stage: "persistence",
        scopeKind: "global",
        detailLevel: "default",
      },
    });
    expect(
      Object.keys(appendAdminOperationAuditMock.mock.calls[0]?.[0].details ?? {}),
    ).toEqual(["operation", "stage", "scopeKind", "detailLevel"]);
    expect(JSON.stringify(appendAdminOperationAuditMock.mock.calls[0]?.[0])).not.toContain(
      "Rapport d'impact",
    );
    expect(JSON.stringify(appendAdminOperationAuditMock.mock.calls[0]?.[0])).not.toContain(
      "Paris",
    );
    expect(buildMultiActionReportGenerationInputMock.mock.calls[0]?.[0]).toMatchObject({
      request: validPayload.input,
      detailLevel: validPayload.detailLevel,
      modules: validPayload.modules,
    });
  });

  it("rejects forged browser KPI or snapshot data on the multi-action contract", async () => {
    const response = await POST(postRequest({
      ...validPayload,
      payload: {
        title: "KPI forgé",
        rubrique: "reporting",
        periode: "six_months",
        organizationType: "Global",
        data: { generatedAt: "2026-08-27T10:30:00.000Z", stats: [{ label: "Actions", value: 999999 }] },
      },
    }));

    expect(response.status).toBe(400);
    expect(buildMultiActionReportGenerationInputMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it.each([
    ["period", MultiActionReportPeriodInvalidErrorMock, 400],
    ["scope", MultiActionReportScopeUnavailableErrorMock, 422],
    ["empty", MultiActionReportEmptyErrorMock, 422],
    ["source", MultiActionReportSourceUnavailableErrorMock, 503],
  ] as const)("maps a multi-action %s failure before quota", async (_label, ErrorType, status) => {
    buildMultiActionReportGenerationInputMock.mockRejectedValueOnce(new ErrorType());

    const response = await POST(postRequest());

    expect(response.status).toBe(status);
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it("refuses a report when the photographic filter source is unavailable", async () => {
    buildMultiActionReportGenerationInputMock.mockRejectedValueOnce(
      new ReportAdvancedFilterSourceUnavailableErrorMock(),
    );

    const response = await POST(postRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "La preuve photographique canonique est temporairement indisponible.",
    });
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(lastAudit()).toMatchObject({ outcome: "error" });
    expectLastAuditDetails({ stage: "source", code: "action_media_filter_source_unavailable" });
  });

  it("maps an unexpected single-action source failure without consuming quota", async () => {
    resolveSingleActionReportContractMock.mockRejectedValueOnce(new Error("source unavailable"));

    const response = await POST(postRequest({
      input: { type: "single_action", actionId: "11111111-1111-4111-8111-111111111111" },
      detailLevel: "default",
      modules: validPayload.modules,
    }));

    expect(response.status).toBe(503);
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expectLastAuditDetails({ stage: "source", code: "action_resolution_failed" });
  });

  it("maps an unexpected multi-action source failure without consuming quota", async () => {
    buildMultiActionReportGenerationInputMock.mockRejectedValueOnce(new Error("source unavailable"));

    const response = await POST(postRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Le rapport multi-actions est temporairement indisponible.",
    });
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expectLastAuditDetails({ stage: "source", code: "multi_action_resolution_failed" });
  });

  it("rejects a legacy payload without resolving or reserving it", async () => {
    const response = await POST(postRequest({ payload: validSnapshotPayload }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "A typed report generation input is required.",
    });
    expect(getReportExportAvailabilityMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expectLastAuditDetails({ stage: "validation", code: "legacy_payload_rejected" });
  });

  it("rejects a body without a typed selector before quota", async () => {
    const response = await POST(postRequest({ detailLevel: "default", modules: validPayload.modules }));

    expect(response.status).toBe(400);
    expect(getReportExportAvailabilityMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expectLastAuditDetails({ stage: "validation", code: "invalid_typed_input" });
  });

  it("returns an explicit 503 when the final quota reservation fails", async () => {
    reserveReportExportSlotMock.mockRejectedValueOnce(new Error("quota rpc unavailable"));

    const response = await POST(postRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Quota d'export temporairement indisponible.",
    });
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(releaseReportExportSlotMock).not.toHaveBeenCalled();
    expectLastAuditDetails({ stage: "quota", code: "quota_unavailable" });
  });

  it("returns 429 before reading a costly snapshot when rate limited", async () => {
    mockRejectedRateLimit(5);

    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: JSON.stringify(validPayload),
      }),
    );

    expect(response.status).toBe(429);
    expect(appendAdminOperationAuditMock).not.toHaveBeenCalled();
    expect(getReportExportAvailabilityMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it("rejects an exhausted daily quota before resolving costly report sources", async () => {
    getReportExportAvailabilityMock.mockResolvedValueOnce("used");

    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: JSON.stringify(validPayload),
      }),
    );

    expect(response.status).toBe(429);
    expect(getReportExportAvailabilityMock).toHaveBeenCalledWith("user-1", "benevole");
    expect(buildMultiActionReportGenerationInputMock).not.toHaveBeenCalled();
    expect(resolveSingleActionReportContractMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({ quotaDay: "2026-08-27" });
  });

  it("falls back to the atomic reservation when the availability precheck fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    getReportExportAvailabilityMock.mockRejectedValueOnce(new Error("quota read unavailable"));

    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: JSON.stringify(validPayload),
      }),
    );

    expect(response.status).toBe(200);
    expect(buildMultiActionReportGenerationInputMock).toHaveBeenCalled();
    expect(reserveReportExportSlotMock).toHaveBeenCalledWith("user-1");
    expect(consoleError).toHaveBeenCalledWith(
      "Report export quota availability precheck failed; continuing to atomic reservation",
      expect.objectContaining({ userId: "user-1" }),
    );
    consoleError.mockRestore();
  });

  it("rejects malformed typed inputs without persistence", async () => {
    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: JSON.stringify({ ...validPayload, detailLevel: "unknown" }),
      }),
    );

    expect(response.status).toBe(400);
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(getReportExportAvailabilityMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock.mock.calls[0]?.[0]).toMatchObject({
      outcome: "error",
      details: {
        operation: "persist_report_generation",
        stage: "validation",
        code: "invalid_typed_input",
      },
    });
  });

  it("rejects a private organization scope contaminated with a caller-selected action id", async () => {
    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: { type: "organization", scope: { organizationId: "11111111-1111-4111-8111-111111111111", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31", actionId: "22222222-2222-4222-8222-222222222222" } },
        detailLevel: "default",
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
      }),
    }));
    expect(response.status).toBe(400);
    expect(getReportExportAvailabilityMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it("generates organization snapshots through the existing quota and history pipeline", async () => {
    const scope = { organizationId: "11111111-1111-4111-8111-111111111111", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    const modules = { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true };
    organizationBuilderMock.mockResolvedValueOnce({ payload: validSnapshotPayload, scopeKind: "organization", scopeValue: scope.organizationId, scopeLabel: "Entreprise", detailLevel: "default", modules });
    const response = await POST(postRequest({ input: { type: "organization", scope }, detailLevel: "default", modules, theme: "scientific" }));
    expect(response.status).toBe(200);
    expect(organizationBuilderMock).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: "user-1", scope, modules }));
    expect(persistReportGenerationMock).toHaveBeenCalledWith(expect.objectContaining({ input: expect.objectContaining({ scopeKind: "organization", theme: "scientific" }) }));
    expect(reserveReportExportSlotMock).toHaveBeenCalledWith("user-1");
  });

  it.each([[403, 403], [409, 409], [503, 503]] as const)("maps organization authorization/scope/source failures to HTTP %i", async (serviceStatus, expectedStatus) => {
    const scope = { organizationId: "11111111-1111-4111-8111-111111111111", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    const modules = { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true };
    organizationBuilderMock.mockRejectedValueOnce(new organizationErrorClasses.ErrorType(serviceStatus));
    const response = await POST(postRequest({ input: { type: "organization", scope }, detailLevel: "default", modules }));
    expect(response.status).toBe(expectedStatus);
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
  });

  it("maps an unclassified organization source failure to a safe service response", async () => {
    const scope = { organizationId: "11111111-1111-4111-8111-111111111111", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    const modules = { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true };
    organizationBuilderMock.mockRejectedValueOnce(new Error("private source error"));
    const response = await POST(postRequest({ input: { type: "organization", scope }, detailLevel: "default", modules }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Bilan organisationnel temporairement indisponible." });
  });

  it("audits invalid JSON without mutating", async () => {
    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: "{",
      }),
    );

    expect(response.status).toBe(400);
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock.mock.calls[0]?.[0]).toMatchObject({
      outcome: "error",
      details: {
        operation: "persist_report_generation",
        stage: "validation",
        code: "invalid_json",
      },
    });
  });

  it("rejects an oversized snapshot before reserving or persisting quota", async () => {
    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: JSON.stringify({
          ...validPayload,
          payload: {
            ...validSnapshotPayload,
            data: {
              ...validSnapshotPayload.data,
              summary: ["x".repeat(2_200_000)],
            },
          },
        }),
      }),
    );

    expect(response.status).toBe(413);
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(lastAudit()).toMatchObject({
      outcome: "error",
      details: { stage: "validation", code: "payload_too_large" },
    });
  });

  it("audits persistence failures without exposing the report", async () => {
    persistReportGenerationMock.mockRejectedValueOnce(
      new Error("raw-persistence-error"),
    );

    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: JSON.stringify(validPayload),
      }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: "persistence_failed",
      persisted: false,
    });
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    const audit = appendAdminOperationAuditMock.mock.calls[0]?.[0];
    expect(audit).toMatchObject({
      outcome: "error",
      details: {
        operation: "persist_report_generation",
        stage: "persistence",
        code: "persistence_failed",
      },
    });
    expect(JSON.stringify(audit)).not.toContain("raw-persistence-error");
    expect(JSON.stringify(audit)).not.toContain("Rapport d'impact");
    expect(releaseReportExportSlotMock).toHaveBeenCalledWith({
      userId: "user-1",
      reservation: { allowed: true, quotaDay: "2026-08-27" },
    });
  });

  it("keeps the persistence failure response when quota release and its audit both fail", async () => {
    persistReportGenerationMock.mockRejectedValueOnce(new Error("raw-persistence-error"));
    releaseReportExportSlotMock.mockRejectedValueOnce(new Error("release unavailable"));
    appendAdminOperationAuditMock.mockRejectedValueOnce(new Error("audit unavailable"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(
      new Request("http://localhost/api/reports/generations", {
        method: "POST",
        body: JSON.stringify(validPayload),
      }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: "persistence_failed",
      persisted: false,
    });
    expect(releaseReportExportSlotMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("resolves and persists only the typed single-action scope", async () => {
    const singleInput: ReportGenerationHistoryInput = {
      payload: {
        ...validSnapshotPayload,
        title: "Rapport d'impact - Action canonique - Par défaut",
        organizationType: "single_action",
        provenance: {
          type: "single_action",
          actionId: "11111111-1111-4111-8111-111111111111",
          source: "public.actions",
          resolvedAt: "2026-08-27T10:30:00.000Z",
        },
      },
      scopeKind: "single_action",
      scopeValue: "11111111-1111-4111-8111-111111111111",
      scopeLabel: "Action canonique",
      detailLevel: "default",
      modules: validPayload.modules,
    };
    resolveSingleActionReportContractMock.mockResolvedValueOnce({ id: "action-1" });
    buildSingleActionReportGenerationInputMock.mockReturnValueOnce(singleInput);
    persistReportGenerationMock.mockResolvedValueOnce({
      ...validSnapshotPayload,
      id: "generation-single",
      report: singleInput.payload.title,
      period: "Historique complet",
      perimeter: singleInput.scopeLabel,
      detail: "Par défaut",
      generatedAt: "27/08/2026 12:30",
    });

    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: { type: "single_action", actionId: singleInput.scopeValue },
        detailLevel: "default",
        modules: validPayload.modules,
      }),
    }));

    expect(response.status).toBe(200);
    expect(resolveSingleActionReportContractMock).toHaveBeenCalledWith(singleInput.scopeValue);
    expect(buildSingleActionReportGenerationInputMock.mock.calls.at(-1)?.[0]).toMatchObject({
      request: { type: "single_action", actionId: singleInput.scopeValue },
      detailLevel: "default",
    });
    expect(persistReportGenerationMock.mock.calls.at(-1)?.[0]).toMatchObject({
      createdByClerkId: "user-1",
      input: { ...singleInput, theme: "impact" },
    });
  });

  it("rejects an invalid action id and never resolves or consumes quota", async () => {
    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify({
        input: { type: "single_action", actionId: "not-an-uuid" },
        detailLevel: "default",
        modules: validPayload.modules,
      }),
    }));

    expect(response.status).toBe(400);
    expect(resolveSingleActionReportContractMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an absent or ineligible action without consuming quota", async () => {
    resolveSingleActionReportContractMock.mockRejectedValueOnce(
      new SingleActionReportTargetUnavailableErrorMock(),
    );

    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify({
        input: { type: "single_action", actionId: "11111111-1111-4111-8111-111111111111" },
        detailLevel: "default",
        modules: validPayload.modules,
      }),
    }));

    expect(response.status).toBe(404);
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it("rejects browser-supplied payload data for the single-action contract", async () => {
    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify({
        input: { type: "single_action", actionId: "11111111-1111-4111-8111-111111111111" },
        payload: { ...validSnapshotPayload, title: "Valeur injectée" },
        detailLevel: "default",
        modules: validPayload.modules,
      }),
    }));

    expect(response.status).toBe(400);
    expect(resolveSingleActionReportContractMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it("does not fall back to the legacy payload contract when a single-action selector is malformed", async () => {
    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify({
        ...validPayload,
        input: {
          type: "single_action",
          actionId: "11111111-1111-4111-8111-111111111111",
          injected: "must not be ignored",
        },
        payload: { ...validSnapshotPayload, title: "Valeur injectée" },
      }),
    }));

    expect(response.status).toBe(400);
    expect(resolveSingleActionReportContractMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(lastAudit()).toMatchObject({
      outcome: "error",
      details: { stage: "validation", code: "invalid_typed_input" },
    });
  });

  it.each([
    ["malformed JSON", "{"],
    ["empty body", ""],
    ["null body", "null"],
  ] as const)("rejects %s before resolving a source or reserving quota", async (_label, body) => {
    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body,
    }));

    expect(response.status).toBe(400);
    expect(buildMultiActionReportGenerationInputMock).not.toHaveBeenCalled();
    expect(resolveSingleActionReportContractMock).not.toHaveBeenCalled();
    expect(reserveReportExportSlotMock).not.toHaveBeenCalled();
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
  });

  it("does not persist or release a quota slot when the atomic reservation is denied", async () => {
    reserveReportExportSlotMock.mockResolvedValueOnce({ allowed: false, quotaDay: "2026-08-27" });

    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify(validPayload),
    }));

    expect(response.status).toBe(429);
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(releaseReportExportSlotMock).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({ quotaDay: "2026-08-27" });
  });

  it("forwards the complete module selection to the canonical source builder", async () => {
    const modules = {
      dataAndCartography: false,
      transparencyAndMethods: true,
      rawData: true,
      detailedFiles: false,
    };
    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify({ ...validPayload, modules }),
    }));

    expect(response.status).toBe(200);
    expect(buildMultiActionReportGenerationInputMock.mock.calls.at(-1)?.[0]).toMatchObject({ modules });
    expect(persistReportGenerationMock.mock.calls.at(-1)?.[0]).toMatchObject({
      createdByClerkId: "user-1",
      input: { theme: "impact" },
    });
  });

  it("does not expose a source payload in a persistence error response", async () => {
    persistReportGenerationMock.mockRejectedValueOnce(new Error("database payload detail"));
    resolveDirectReportGenerationPersistenceMock.mockResolvedValueOnce({ kind: "not_persisted" });

    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify(validPayload),
    }));
    const body = await response.text();

    expect(response.status).toBe(503);
    expect(body).not.toContain("database payload detail");
    expect(body).not.toContain(validSnapshotPayload.title);
  });

  it("keeps owner identity on the persistence call when a source builder returns another label", async () => {
    buildMultiActionReportGenerationInputMock.mockResolvedValueOnce({
      ...multiInput,
      payload: { ...validSnapshotPayload, organizationType: "private-forged-label" },
    });

    const response = await POST(new Request("http://localhost/api/reports/generations", {
      method: "POST",
      body: JSON.stringify(validPayload),
    }));

    expect(response.status).toBe(200);
    expect(persistReportGenerationMock.mock.calls.at(-1)?.[0]).toMatchObject({ createdByClerkId: "user-1" });
  });

  it("withholds organization generation and releases quota when revoked before persistence", async () => {
    const orgScope = {
      organizationId: "33333333-3333-4333-8333-333333333333",
      siteId: null,
      campaignId: null,
      from: "2026-01-01",
      to: "2026-12-31",
    };
    organizationBuilderMock.mockResolvedValueOnce({
      ...multiInput,
      scopeKind: "organization",
      scopeValue: orgScope.organizationId,
      scopeLabel: "Organisation test",
      payload: {
        ...validSnapshotPayload,
        snapshotMetadata: {
          ...multiInput.payload.snapshotMetadata,
          scope: { kind: "organization", value: orgScope.organizationId, label: "Organisation test" },
          organizationScope: orgScope,
        },
      },
    });
    revalidateOrganizationScopeMock.mockReset().mockRejectedValueOnce(new organizationErrorClasses.ErrorType(403));

    const response = await POST(postRequest({
      input: { type: "organization", scope: orgScope },
      detailLevel: "default",
      modules: validPayload.modules,
      theme: "impact",
    }));

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(persistReportGenerationMock).not.toHaveBeenCalled();
    expect(releaseReportExportSlotMock).toHaveBeenCalledTimes(1);
  });

  it.each([403, 409] as const)("withholds organization generation without refunding quota when scope changes (%i) after persistence", async (status) => {
    const orgScope = {
      organizationId: "33333333-3333-4333-8333-333333333333",
      siteId: null,
      campaignId: null,
      from: "2026-01-01",
      to: "2026-12-31",
    };
    organizationBuilderMock.mockResolvedValueOnce({
      ...multiInput,
      scopeKind: "organization",
      scopeValue: orgScope.organizationId,
      scopeLabel: "Organisation test",
      payload: {
        ...validSnapshotPayload,
        snapshotMetadata: {
          ...multiInput.payload.snapshotMetadata,
          scope: { kind: "organization", value: orgScope.organizationId, label: "Organisation test" },
          organizationScope: orgScope,
        },
      },
    });
    revalidateOrganizationScopeMock.mockReset().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new organizationErrorClasses.ErrorType(status));

    const response = await POST(postRequest({
      input: { type: "organization", scope: orgScope },
      detailLevel: "default",
      modules: validPayload.modules,
      theme: "impact",
    }));
    const body = await response.json();

    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(body).not.toHaveProperty("item");
    expect(body).not.toHaveProperty("payload");
    expect(persistReportGenerationMock).toHaveBeenCalledTimes(1);
    expect(releaseReportExportSlotMock).not.toHaveBeenCalled();
  });

  it("sets private, no-store on generation error responses", async () => {
    getReportExportAvailabilityMock.mockResolvedValueOnce("used");
    const quotaResponse = await POST(postRequest(validPayload));
    expect(quotaResponse.status).toBe(429);
    expect(quotaResponse.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("enforces private, no-store at the HTTP boundary across auth, rate limit, validation, input, persistence and audit failures", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });
    const unauth = await POST(postRequest(validPayload));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("Cache-Control")).toBe("private, no-store");

    rateLimitMocks.createServerRateLimitResponse.mockReturnValueOnce(
      new Response(JSON.stringify({ error: "rate" }), { status: 429, headers: { "Retry-After": "12" } }),
    );
    const rateLimited = await POST(postRequest(validPayload));
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.headers.get("Cache-Control")).toBe("private, no-store");
    expect(rateLimited.headers.get("Retry-After")).toBe("12");

    const invalid = await POST(postRequest({ invalid: true }));
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get("Cache-Control")).toBe("private, no-store");

    organizationBuilderMock.mockRejectedValueOnce(new organizationErrorClasses.ErrorType(403));
    const orgInputForbidden = await POST(postRequest({
      input: { type: "organization", scope: { organizationId: "33333333-3333-4333-8333-333333333333", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" } },
      detailLevel: "default",
      modules: validPayload.modules,
      theme: "impact",
    }));
    expect(orgInputForbidden.status).toBe(403);
    expect(orgInputForbidden.headers.get("Cache-Control")).toBe("private, no-store");

    persistReportGenerationMock.mockRejectedValueOnce(new Error("insert failed"));
    resolveDirectReportGenerationPersistenceMock.mockResolvedValueOnce({ kind: "not_persisted" });
    const persistFailed = await POST(postRequest(validPayload));
    expect(persistFailed.status).toBe(503);
    expect(persistFailed.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("does not mask 403/409/503 pre-persistence revalidation when quota release or error audit fails", async () => {
    const orgScope = {
      organizationId: "33333333-3333-4333-8333-333333333333",
      siteId: null,
      campaignId: null,
      from: "2026-01-01",
      to: "2026-12-31",
    };
    const orgInput = {
      ...multiInput,
      scopeKind: "organization",
      scopeValue: orgScope.organizationId,
      scopeLabel: "Organisation test",
      payload: {
        ...validSnapshotPayload,
        snapshotMetadata: {
          ...multiInput.payload.snapshotMetadata,
          scope: { kind: "organization", value: orgScope.organizationId, label: "Organisation test" },
          organizationScope: orgScope,
        },
      },
    };

    organizationBuilderMock.mockResolvedValueOnce(orgInput);
    revalidateOrganizationScopeMock.mockReset().mockRejectedValueOnce(new organizationErrorClasses.ErrorType(403));
    releaseReportExportSlotMock.mockRejectedValueOnce(new Error("quota release failed"));
    appendAdminOperationAuditMock.mockRejectedValueOnce(new Error("audit sink down"));
    const forbidden = await POST(postRequest({ input: { type: "organization", scope: orgScope }, detailLevel: "default", modules: validPayload.modules, theme: "impact" }));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("Cache-Control")).toBe("private, no-store");

    organizationBuilderMock.mockResolvedValueOnce(orgInput);
    revalidateOrganizationScopeMock.mockReset().mockRejectedValueOnce(new organizationErrorClasses.ErrorType(503));
    const unavailable = await POST(postRequest({ input: { type: "organization", scope: orgScope }, detailLevel: "default", modules: validPayload.modules, theme: "impact" }));
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
