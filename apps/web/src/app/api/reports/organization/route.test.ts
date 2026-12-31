import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAuthenticatedAccess: vi.fn(),
  rateLimit: vi.fn(),
  loadOrganizationReport: vi.fn(),
  readOrganization: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.requireAuthenticatedAccess }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rateLimit }));
vi.mock("@/lib/organizations/report", () => ({ loadOrganizationReport: mocks.loadOrganizationReport }));
vi.mock("@/lib/organizations/service", () => ({
  OrganizationServiceError: class OrganizationServiceError extends Error { constructor(public status: number) { super(); } },
  readOrganization: mocks.readOrganization,
}));

const scope = {
  organizationId: "00000000-0000-4000-8000-000000000001", siteId: null, campaignId: null,
  from: "2026-01-01", to: "2026-12-31",
};

beforeEach(() => {
  mocks.requireAuthenticatedAccess.mockResolvedValue({ ok: true, userId: "clerk-session-user" });
  mocks.rateLimit.mockResolvedValue(null);
  mocks.loadOrganizationReport.mockResolvedValue([{ actionId: "00000000-0000-4000-8000-000000000099", date: "2026-06-01", massKg: 0, impactMassKg: null, massSource: null, butts: null, participations: 0, durationMinutes: null }]);
  mocks.readOrganization.mockResolvedValue({ role: "owner" });
});

afterEach(() => vi.clearAllMocks());

describe("POST /api/reports/organization", () => {
  it("refuses anonymous requests before resolving any private scope", async () => {
    mocks.requireAuthenticatedAccess.mockResolvedValue({ ok: false, status: 401 });
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("rejects a global scope and never falls back to a public report", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope: { organizationId: null, from: scope.from, to: scope.to }, format: "summary" }),
    }));
    expect(response.status).toBe(400);
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON before resolving an organization scope", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{",
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Périmètre invalide." });
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("refuses an organization B actor requesting organization A without returning report rows", async () => {
    mocks.requireAuthenticatedAccess.mockResolvedValue({ ok: true, userId: "actor-from-organization-b" });
    mocks.loadOrganizationReport.mockRejectedValueOnce(new (await import("@/lib/organizations/service")).OrganizationServiceError(403));
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, format: "summary" }),
    }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Périmètre non autorisé." });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("returns only the bounded canonical aggregate under the session identity", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, format: "summary" }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({
      actions: 1, massKg: { value: 0, known: 1, total: 1 },
      longitudinalSeries: [{ collections: [{ measures: { massKg: { value: 0, status: "estimated" } } }] }],
      eligibleCollections: [{ actionId: "00000000-0000-4000-8000-000000000099", date: "2026-06-01" }],
    });
    expect(mocks.loadOrganizationReport).toHaveBeenCalledWith("clerk-session-user", scope);
    expect(mocks.readOrganization).toHaveBeenCalledTimes(2);
  });

  it("rejects collection-level selectors that could reconstruct private rows", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, actionId: "00000000-0000-4000-8000-000000000099", format: "summary" }),
    }));
    expect(response.status).toBe(400);
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("revalidates membership and role after report generation", async () => {
    mocks.readOrganization.mockResolvedValueOnce({ role: "owner", site_id: null }).mockResolvedValueOnce({ role: "member", site_id: null });
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope, format: "summary" }),
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Périmètre trop large ou modifié. Réduisez la période ou actualisez." });
  });

  it("compares periods only inside the same organization, site and campaign", async () => {
    const comparisonScope = { ...scope, from: "2025-01-01", to: "2025-12-31" };
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope, comparisonScope, format: "summary" }),
    }));
    expect(response.status).toBe(200);
    expect(mocks.loadOrganizationReport).toHaveBeenCalledTimes(2);
    const result: unknown = await response.json();
    expect(result).toHaveProperty("comparison.status", "unavailable");
    expect(result).toHaveProperty("comparison.metrics.massDeclaredKg.current", null);
  });

  it("allows site comparisons to managers and refuses them for local managers", async () => {
    const comparisonScope = { ...scope, siteId: "00000000-0000-4000-8000-000000000031" };
    const { POST } = await import("./route");
    const body = JSON.stringify({ scope, comparisonScope, format: "summary" });
    const allowed = await POST(new Request("https://example.test/api/reports/organization", { method: "POST", headers: { "content-type": "application/json" }, body }));
    expect(allowed.status).toBe(200);
    expect(mocks.loadOrganizationReport).toHaveBeenCalledTimes(2);
    vi.clearAllMocks();
    mocks.requireAuthenticatedAccess.mockResolvedValue({ ok: true, userId: "clerk-session-user" });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.readOrganization.mockResolvedValue({ role: "site_manager", site_id: "00000000-0000-4000-8000-000000000032" });
    const refused = await POST(new Request("https://example.test/api/reports/organization", { method: "POST", headers: { "content-type": "application/json" }, body }));
    expect(refused.status).toBe(403);
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("bounds a local manager's unscoped report to their assigned site", async () => {
    const assignedSiteId = "00000000-0000-4000-8000-000000000032";
    mocks.readOrganization.mockResolvedValue({ role: "site_manager", site_id: assignedSiteId });
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, format: "summary" }),
    }));
    expect(response.status).toBe(200);
    expect(mocks.loadOrganizationReport).toHaveBeenCalledWith("clerk-session-user", { ...scope, siteId: assignedSiteId });
  });

  it("refuses a local manager's request for another site before loading report data", async () => {
    const assignedSiteId = "00000000-0000-4000-8000-000000000032";
    mocks.readOrganization.mockResolvedValue({ role: "site_manager", site_id: assignedSiteId });
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope: { ...scope, siteId: "00000000-0000-4000-8000-000000000031" }, format: "summary" }),
    }));
    expect(response.status).toBe(403);
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("rejects a site comparison that also changes the date period", async () => {
    const comparisonScope = { ...scope, siteId: "00000000-0000-4000-8000-000000000031", from: "2025-01-01", to: "2025-12-31" };
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope, comparisonScope, format: "summary" }),
    }));
    expect(response.status).toBe(403);
    expect(mocks.readOrganization).not.toHaveBeenCalled();
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("exports only the allowlisted aggregate CSV fields", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, format: "csv" }),
    }));
    const csv = await response.text();
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(csv.split("\r\n")[0]).toBe("period,date,massKg,impactMassKg,massCalculatedKg,massSource,butts,participations,durationMinutes,collectorsCount,collectorsCountProvenance,wasteCategories,wasteBreakdown,wasteMeasurementMethod,placeType,individualHours");
    expect(csv).not.toContain("clerk-session-user");
  });

  it("labels current and comparison rows in an authorized CSV export", async () => {
    mocks.loadOrganizationReport
      .mockResolvedValueOnce([{ actionId: "action-current", date: "2026-06-01", massKg: 1, massSource: "declared", butts: 2 }])
      .mockResolvedValueOnce([{ actionId: "action-comparison", date: "2025-06-01", massKg: 2, massSource: "declared", butts: 3 }]);
    const comparisonScope = { ...scope, from: "2025-01-01", to: "2025-12-31" };
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, comparisonScope, format: "csv" }),
    }));

    expect(response.status).toBe(200);
    const rows = (await response.text()).split("\r\n");
    expect(rows[1]).toContain("current");
    expect(rows[2]).toContain("comparison");
    expect(rows[2]).toContain("2025-06-01");
  });

  it("refuses detailed CSV comparisons when environmental dimensions or coverage are unavailable", async () => {
    const { POST } = await import("./route");
    const comparisonScope = { ...scope, from: "2025-01-01", to: "2025-12-31" };
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, comparisonScope, format: "csv" }),
    }));
    expect(response.status).toBe(409);
    const result: unknown = await response.json();
    expect(result).toHaveProperty("error", "Comparaison non disponible.");
    if (typeof result !== "object" || result === null || !("reasons" in result) || !Array.isArray(result.reasons)) {
      throw new Error("Expected structured comparison reasons.");
    }
    expect(result.reasons).toContain("coverage_insufficient");
    expect(result.reasons).toContain("provenance_unknown");
  });

  it("allows members to read collective aggregates but refuses detailed CSV exports", async () => {
    mocks.readOrganization.mockResolvedValueOnce({ role: "member" }).mockResolvedValueOnce({ role: "member" });
    const { POST } = await import("./route");
    const aggregate = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, format: "summary" }),
    }));
    expect(aggregate.status).toBe(200);
    const memberData: unknown = await aggregate.json();
    expect(memberData).not.toHaveProperty("eligibleCollections");
    expect(JSON.stringify(memberData)).not.toContain("00000000-0000-4000-8000-000000000099");
    vi.clearAllMocks();
    mocks.requireAuthenticatedAccess.mockResolvedValue({ ok: true, userId: "clerk-session-user" });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.readOrganization.mockResolvedValueOnce({ role: "member" });
    const response = await POST(new Request("https://example.test/api/reports/organization", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope, format: "csv" }),
    }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Périmètre non autorisé." });
    expect(mocks.loadOrganizationReport).not.toHaveBeenCalled();
  });

  it("preserves no-store on rate-limit and scope errors", async () => {
    const { POST } = await import("./route");
    mocks.rateLimit.mockResolvedValueOnce(new Response("limited", { status: 429 }));
    const limited = await POST(new Request("https://example.test/api/reports/organization", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope, format: "summary" }) }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe("private, no-store");
    mocks.loadOrganizationReport.mockRejectedValueOnce(new (await import("@/lib/organizations/service")).OrganizationServiceError(403));
    const denied = await POST(new Request("https://example.test/api/reports/organization", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope, format: "summary" }) }));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "Périmètre non autorisé." });
  });

  it("maps unexpected projection failures without exposing their details", async () => {
    mocks.loadOrganizationReport.mockRejectedValueOnce(new Error("private backend detail"));
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/reports/organization", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope, format: "summary" }) }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Bilan indisponible." });
  });
});
