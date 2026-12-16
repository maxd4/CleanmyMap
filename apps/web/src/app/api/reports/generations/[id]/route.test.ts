import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const requireAuthenticatedAccessMock = vi.hoisted(() => vi.fn());
const getSnapshotMock = vi.hoisted(() => vi.fn());
const OrganizationServiceErrorMock = vi.hoisted(() => class OrganizationServiceError extends Error { constructor(public status: number) { super(); } });

vi.mock("@/lib/authz", () => ({
  requireAuthenticatedAccess: requireAuthenticatedAccessMock,
}));
vi.mock("@/lib/organizations/service", () => ({
  OrganizationServiceError: OrganizationServiceErrorMock,
}));

vi.mock("@/lib/reports/report-generation-history-store", () => ({
  getReportGenerationSnapshotById: getSnapshotMock,
  InvalidReportGenerationIdError: class InvalidReportGenerationIdError extends Error {},
}));
vi.mock("@/lib/reports/organization-report-history-access", () => ({ getAccessibleReportGenerationSnapshot: getSnapshotMock }));

vi.mock("@/lib/reports/report-generation-payload", () => ({
  InvalidReportGenerationSnapshotError: class InvalidReportGenerationSnapshotError extends Error {},
}));

import { GET, POST } from "./route";
import {
  InvalidReportGenerationIdError,
} from "@/lib/reports/report-generation-history-store";
import { InvalidReportGenerationSnapshotError } from "@/lib/reports/report-generation-payload";

const id = "11111111-1111-4111-8111-111111111111";
const generation = {
  id,
  filename: "rapport_reporting_six_months.pdf",
  generatedAt: "2026-08-27T10:30:00.000Z",
  scopeLabel: "Global",
  detailLevel: "default",
  snapshot: {
    title: "Rapport historique",
    rubrique: "reporting",
    periode: "six_months",
    organizationType: "Global",
    data: { generatedAt: "2026-08-27T10:30:00.000Z", summary: ["Historique"] },
  },
};

function request() {
  return new Request(`http://localhost/api/reports/generations/${id}`);
}

describe("GET /api/reports/generations/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    getSnapshotMock.mockResolvedValue(generation);
  });

  it("requires admin access before loading a snapshot", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });

    const response = await GET(request(), { params: Promise.resolve({ id }) });

    expect(response.status).toBe(401);
    expect(getSnapshotMock).not.toHaveBeenCalled();
  });

  it("returns only the requested immutable generation snapshot", async () => {
    const response = await GET(request(), { params: Promise.resolve({ id }) });

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(getSnapshotMock).toHaveBeenCalledWith("user-1", id);
    await expect(response.json()).resolves.toEqual({ generation });
  });

  it("maps invalid IDs, missing rows and invalid snapshots to explicit responses", async () => {
    getSnapshotMock.mockRejectedValueOnce(new InvalidReportGenerationIdError());
    const invalidIdResponse = await GET(request(), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });
    expect(invalidIdResponse.status).toBe(400);

    getSnapshotMock.mockResolvedValueOnce(null);
    const missingResponse = await GET(request(), { params: Promise.resolve({ id }) });
    expect(missingResponse.status).toBe(404);

    getSnapshotMock.mockRejectedValueOnce(new InvalidReportGenerationSnapshotError());
    const invalidSnapshotResponse = await GET(request(), {
      params: Promise.resolve({ id }),
    });
    expect(invalidSnapshotResponse.status).toBe(422);

    getSnapshotMock.mockRejectedValueOnce(new OrganizationServiceErrorMock(403));
    const forbiddenResponse = await GET(request(), { params: Promise.resolve({ id }) });
    expect(forbiddenResponse.status).toBe(403);
    expect(forbiddenResponse.headers.get("Cache-Control")).toBe("private, no-store");

    getSnapshotMock.mockRejectedValueOnce(new OrganizationServiceErrorMock(409));
    const conflictResponse = await GET(request(), { params: Promise.resolve({ id }) });
    expect(conflictResponse.status).toBe(409);
    expect(conflictResponse.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("does not disclose another user's generation and maps storage failures", async () => {
    getSnapshotMock.mockResolvedValueOnce(null);
    const missingResponse = await GET(request(), { params: Promise.resolve({ id }) });
    expect(missingResponse.status).toBe(404);
    expect(getSnapshotMock).toHaveBeenCalledWith("user-1", id);

    getSnapshotMock.mockRejectedValueOnce(new Error("history unavailable"));
    const unavailableResponse = await GET(request(), { params: Promise.resolve({ id }) });
    expect(unavailableResponse.status).toBe(503);
    await expect(unavailableResponse.json()).resolves.toEqual({
      error: "Impossible de charger le rapport historique.",
    });
  });
});

describe("POST /api/reports/generations/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects an anonymous derivation before rate limiting or source resolution", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });

    const response = await POST(
      new Request(`http://localhost/api/reports/generations/${id}`, { method: "POST" }),
      { params: Promise.resolve({ id }) },
    );

    expect(response.status).toBe(401);
    expect(getSnapshotMock).not.toHaveBeenCalled();
  });
});
