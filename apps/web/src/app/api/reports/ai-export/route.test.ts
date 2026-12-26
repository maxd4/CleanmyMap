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
  markdown: vi.fn(),
  ownerContext: vi.fn(),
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
vi.mock("@/lib/reports/ai-markdown-export", () => ({
  buildAiMarkdownExport: mocks.markdown,
  MAX_AI_MARKDOWN_EXPORT_BYTES: 1024 * 1024,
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
    mocks.markdown.mockReturnValue("# Brief contrôlé");
    mocks.auth.mockResolvedValue({ ok: true, userId: "reader" });
    mocks.rateLimit.mockResolvedValue({ allowed: true, retryAfter: 0 });
    mocks.resolve.mockImplementation(async () => ({ input: resolvedInput() }));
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
    expect(mocks.markdown).toHaveBeenCalledWith(expect.objectContaining({ scopeKind: "single_action" }), undefined, expect.any(Object));
    expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ kind: "single_action" }), expect.any(String), "reader", expect.any(String), { auditFailures: false });
    expect(mocks.quota).not.toHaveBeenCalled();
    expect(mocks.persistence).not.toHaveBeenCalled();
  });

  it("forwards the ephemeral Markdown presentation without adding it to the resolved snapshot", async () => {
    const presentation = { mode: "one_page", style: "monochrome", locale: "en" } as const;
    await POST(request({ ...validBody, aiPresentation: presentation }));

    expect(mocks.markdown).toHaveBeenCalledWith(expect.objectContaining({ scopeKind: "single_action" }), presentation, expect.any(Object));
    expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({
      kind: "single_action",
      request: expect.objectContaining({ aiPresentation: presentation }),
    }), expect.any(String), "reader", expect.any(String), { auditFailures: false });
  });

  it("refuses an oversized Markdown document with 413 and no truncation", async () => {
    const oversized = "x".repeat(1024 * 1024 + 1);
    mocks.markdown.mockReturnValueOnce(oversized);

    const response = await POST(request(validBody));
    const body = await response.text();

    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(body).not.toContain(oversized);
    expect(mocks.quota).not.toHaveBeenCalled();
    expect(mocks.persistence).not.toHaveBeenCalled();
  });

  it("measures the export limit in UTF-8 bytes rather than character count", async () => {
    mocks.markdown.mockReturnValueOnce("é".repeat(524_289));
    const response = await POST(request(validBody));
    expect(response.status).toBe(413);
    expect(response.headers.get("content-disposition")).toBeNull();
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
    expect(mocks.markdown).not.toHaveBeenCalled();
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
    mocks.markdown.mockImplementationOnce(() => { throw new Error("builder failed"); });

    const response = await POST(request(validBody));
    expect(response.status).toBe(500);
    expect(mocks.release).toHaveBeenCalledWith({ userId: "reader", reservation });
  });
});
