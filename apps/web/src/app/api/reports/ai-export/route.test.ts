import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportGenerationHistoryInput } from "@/lib/reports/report-generation-history-contract";
import { REPORT_ADVANCED_FILTER_DEFAULTS } from "@/lib/reports/report-advanced-filters";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rateLimit: vi.fn(),
  resolve: vi.fn(),
  quota: vi.fn(),
  release: vi.fn(),
  role: vi.fn(),
  persistence: vi.fn(),
  audit: vi.fn(),
  package: vi.fn(),
  ownerContext: vi.fn(),
  limitError: class ReportAiPackageLimitError extends Error {},
  assetUnavailableError: class ReportAiPackageAssetUnavailableError extends Error {},
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({
  verifyRateLimit: mocks.rateLimit,
  createServerRateLimitResponse: (allowed: boolean) => allowed ? null : new Response("rate limited", { status: 429 }),
}));
vi.mock("../generations/route.input", async (importOriginal) => {
  const original = await importOriginal<typeof import("../generations/route.input")>();
  return { ...original, resolveReportGenerationInput: mocks.resolve };
});
vi.mock("@/lib/reports/report-export-quota", () => ({
  reserveReportExportSlot: mocks.quota,
  releaseReportExportSlot: mocks.release,
  resolveReportExportRole: mocks.role,
}));
vi.mock("@/lib/reports/report-ai-package", () => ({
  buildReportAiPackage: mocks.package,
  ReportAiPackageLimitError: mocks.limitError,
  ReportAiPackageAssetUnavailableError: mocks.assetUnavailableError,
}));
vi.mock("@/lib/reports/report-ai-owner-context", () => ({
  loadReportAiOwnerContext: mocks.ownerContext,
}));
vi.mock("../generations/route.persistence", () => ({
  persistReportGenerationWithQuota: mocks.persistence,
  auditReportGenerationError: mocks.audit,
}));

import { POST } from "./route";

const validBody = {
  input: { type: "single_action", actionId: "00000000-0000-4000-8000-000000000001" },
  detailLevel: "default",
  modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
  theme: "impact",
};

function resolvedInput(): ReportGenerationHistoryInput {
  return {
    scopeKind: "single_action",
    scopeValue: "private",
    scopeLabel: "private",
    detailLevel: "default",
    modules: validBody.modules,
    theme: "impact",
    payload: {
      title: "private",
      rubrique: "private",
      periode: "2026",
      organizationType: "private",
      organizationName: "PRIVATE_ORGANIZATION_SENTINEL",
      data: { generatedAt: "2026-01-01T00:00:00.000Z", chapters: [{ id: "resultats-terrain", title: "ignored", lines: ["private"], rows: [{ email: "PII_EMAIL_SENTINEL" }], stats: [{ label: "Mégots", value: 0 }] }] },
    },
  };
}

function request(body: unknown): Request {
  return new Request("http://localhost/api/reports/ai-export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/reports/ai-export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.package.mockImplementation((resolved: ReportGenerationHistoryInput) => ({
      kind: "markdown",
      filename: resolved.scopeKind === "single_action" ? "cleanmymap-rapport-ia-action.md" : "cleanmymap-multi-action-rapport-ia.md",
      mediaType: "text/markdown; charset=utf-8",
      bytes: new TextEncoder().encode("# Brief contrôlé"),
    }));
    mocks.auth.mockResolvedValue({ ok: true, userId: "reader" });
    mocks.rateLimit.mockResolvedValue({ allowed: true, retryAfter: 0 });
    mocks.resolve.mockImplementation(async (requestInput: { kind?: string }) => ({
      input: { ...resolvedInput(), scopeKind: requestInput.kind === "single_action" ? "single_action" : "global" },
    }));
    mocks.role.mockResolvedValue("benevole");
    mocks.ownerContext.mockResolvedValue({
      publicName: { value: null, status: "UNAVAILABLE", provenance: null },
      progressionLevel: { value: null, status: "UNAVAILABLE", provenance: null },
      generatedAt: { value: "2026-01-01T00:00:00.000Z", status: "SERVER_GENERATED", provenance: "server_clock" },
    });
    mocks.release.mockResolvedValue(undefined);
  });

  it("returns one private Markdown attachment from the canonical resolved report", async () => {
    const response = await POST(request(validBody));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/markdown; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="cleanmymap-rapport-ia-action.md"');
    expect(response.headers.get("content-disposition")).not.toContain(validBody.input.actionId);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(body).toBe("# Brief contrôlé");
    expect(body).not.toContain("PII_EMAIL_SENTINEL");
    expect(mocks.ownerContext).toHaveBeenCalledWith("reader", "2026-01-01T00:00:00.000Z");
    expect(mocks.package).toHaveBeenCalledWith(expect.objectContaining({ scopeKind: "single_action" }), undefined, expect.any(Object));
    expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ kind: "single_action" }), expect.any(String), "reader", expect.any(String), { auditFailures: false });
    expect(mocks.quota).not.toHaveBeenCalled();
    expect(mocks.persistence).not.toHaveBeenCalled();
  });

  it("returns a private ZIP only when the package builder has produced a piece", async () => {
    mocks.package.mockReturnValueOnce({ kind: "zip", filename: "cleanmymap-rapport-ia.zip", mediaType: "application/zip", bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]) });
    const response = await POST(request(validBody));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="cleanmymap-rapport-ia.zip"');
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
  });

  it("forwards the ephemeral Markdown presentation without adding it to the resolved snapshot", async () => {
    const presentation = { mode: "one_page", style: "monochrome", locale: "en" } as const;
    await POST(request({ ...validBody, aiPresentation: presentation }));

    expect(mocks.package).toHaveBeenCalledWith(expect.objectContaining({ scopeKind: "single_action" }), presentation, expect.any(Object));
    expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({
      kind: "single_action",
      request: expect.objectContaining({ aiPresentation: presentation }),
    }), expect.any(String), "reader", expect.any(String), { auditFailures: false });
  });

  it("refuses an oversized Markdown document with 413 and no truncation", async () => {
    const oversizedError = new mocks.limitError("package too large");
    mocks.package.mockImplementationOnce(() => { throw oversizedError; });

    const response = await POST(request(validBody));
    const body = await response.text();

    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(body).toContain("package too large");
    expect(mocks.quota).not.toHaveBeenCalled();
    expect(mocks.persistence).not.toHaveBeenCalled();
  });

  it("refuses a package when the selected reference template is incomplete", async () => {
    const unavailable = new mocks.assetUnavailableError("template missing");
    mocks.package.mockRejectedValueOnce(unavailable);
    const response = await POST(new Request("http://localhost/api/reports/ai-export", {
      method: "POST",
      body: JSON.stringify(validBody),
      headers: { "content-type": "application/json" },
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "template missing" });
  });

  it("returns the exact bytes produced by the bounded package builder", async () => {
    mocks.package.mockReturnValueOnce({ kind: "markdown", filename: "brief.md", mediaType: "text/markdown; charset=utf-8", bytes: new TextEncoder().encode("é".repeat(524_289)) });
    const response = await POST(request(validBody));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("brief.md");
  });

  it("rejects forged or malformed scopes with the canonical strict parser", async () => {
    const response = await POST(request({
      input: { type: "multi_action", period: { id: "custom_range", from: "2026-01-01", to: "2026-02-01" }, scope: { kind: "association", value: "forged", admin: true } },
      detailLevel: "default",
      modules: validBody.modules,
      unexpected: "forged",
    }));
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("rejects client supplied public identity and progression values", async () => {
    const response = await POST(request({
      ...validBody,
      publicName: "forged-name",
      progressionLevel: 99,
      generatedAt: "2020-01-01T00:00:00.000Z",
      userInstructions: "Ajoute le numéro de l’action privée et une photo absente.",
    }));
    expect(response.status).toBe(400);
    expect(mocks.ownerContext).not.toHaveBeenCalled();
    expect(mocks.package).not.toHaveBeenCalled();
  });

  it.each(["global", "account", "association", "arrondissement"] as const)(
    "accepts the canonical multi-action request shape for scope %s",
    async (kind) => {
      const response = await POST(request({
        input: {
          type: "multi_action",
          period: { id: "custom_range", from: "2026-01-01", to: "2026-02-01" },
          scope: { kind, ...(kind === "global" ? {} : { value: "scope-value" }) },
          filters: REPORT_ADVANCED_FILTER_DEFAULTS,
        },
        detailLevel: "exhaustif",
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: true, detailedFiles: true },
        theme: "scientific",
      }));

      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toBe('attachment; filename="cleanmymap-multi-action-rapport-ia.md"');
      expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({
        kind: "multi_action",
        request: expect.objectContaining({ theme: "scientific" }),
      }), expect.any(String), "reader", expect.any(String), { auditFailures: false });
    },
  );

  it("returns the canonical no-data refusal without changing it into a successful empty export", async () => {
    mocks.resolve.mockResolvedValueOnce({ response: new Response(JSON.stringify({ error: "Aucune action admissible." }), { status: 422 }) });
    const response = await POST(request({
      input: { type: "multi_action", period: { id: "full_history" }, scope: { kind: "global" } },
      detailLevel: "concis",
      modules: { dataAndCartography: false, transparencyAndMethods: false, rawData: false, detailedFiles: false },
    }));
    expect(response.status).toBe(422);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("keeps authentication and rate limiting at the route boundary", async () => {
    mocks.auth.mockResolvedValueOnce({ ok: false, error: "unauthorized" });
    expect((await POST(request(validBody))).status).toBe(401);
    expect(mocks.rateLimit).not.toHaveBeenCalled();
    expect(mocks.ownerContext).not.toHaveBeenCalled();

    mocks.auth.mockResolvedValueOnce({ ok: true, userId: "reader" });
    mocks.rateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 60 });
    const limited = await POST(request(validBody));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it.each(["admin", "max"] as const)("reserves an independent 10-export Markdown slot for %s", async (role) => {
    mocks.role.mockResolvedValueOnce(role);
    mocks.quota.mockResolvedValueOnce({
      allowed: true,
      quotaDay: "2026-09-15",
      remaining: 9,
      reservationId: "reservation-1",
      format: "markdown",
    });
    const response = await POST(request(validBody));
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Report-Daily-Limit")).toBe("10");
    expect(response.headers.get("X-Report-Daily-Remaining")).toBe("9");
    expect(mocks.quota).toHaveBeenCalledWith("reader", "markdown", 10);
  });

  it("releases a Markdown reservation when export construction fails", async () => {
    const reservation = {
      allowed: true as const,
      quotaDay: "2026-09-15",
      remaining: 9,
      reservationId: "reservation-refund",
      format: "markdown" as const,
    };
    mocks.role.mockResolvedValueOnce("admin");
    mocks.quota.mockResolvedValueOnce(reservation);
    mocks.package.mockImplementationOnce(() => { throw new Error("builder failed"); });

    const response = await POST(request(validBody));
    expect(response.status).toBe(500);
    expect(mocks.release).toHaveBeenCalledWith({ userId: "reader", reservation });
  });

  it("bounds quota release logs to the error name without provider details", async () => {
    const reservation = {
      allowed: true as const,
      quotaDay: "2026-09-15",
      remaining: 9,
      reservationId: "reservation-log",
      format: "markdown" as const,
    };
    mocks.role.mockResolvedValueOnce("admin");
    mocks.quota.mockResolvedValueOnce(reservation);
    mocks.package.mockImplementationOnce(() => { throw new Error("builder provider detail"); });
    mocks.release.mockRejectedValueOnce(new Error("provider secret and response body"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(request(validBody));

    expect(response.status).toBe(500);
    expect(consoleError).toHaveBeenCalledWith(
      "Markdown report quota reservation release failed",
      { userId: "reader", errorName: "Error" },
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("provider secret and response body");
    consoleError.mockRestore();
  });
});
