import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), rpc: vi.fn(), report: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/organizations/report", () => ({ loadOrganizationReport: mocks.report }));
vi.mock("@/lib/organizations/environmental-contributions", () => ({ projectEnvironmentalContributions: vi.fn(async (rows: unknown[]) => rows) }));
const org = "00000000-0000-4000-8000-000000000001";
const post = (body: object) => new Request("https://example.test/api", { method: "POST", body: JSON.stringify(body) });
beforeEach(() => {
  vi.resetAllMocks(); mocks.auth.mockResolvedValue({ ok: true, userId: "verified-actor" });
  mocks.rate.mockResolvedValue(null); mocks.rpc.mockResolvedValue({ data: [], error: null });
});
describe("collective report boundary", () => {
  it("returns only scoped longitudinal projections when explicitly requested", async () => {
    mocks.report.mockResolvedValue([{ actionId: "private-action-id", date: "2026-03-01", massKg: 4,
      impactMassKg: null, massSource: "declared", butts: 2, participations: 1, durationMinutes: null }]);
    mocks.rpc.mockResolvedValue({ data: [{ id: org, title: "private title" }], error: null });
    const { GET } = await import("./route");
    const response = await GET(new Request(`https://example.test/api?organizationId=${org}&includeSeries=1&from=2026-01-01&to=2026-12-31`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const parsed: unknown = await response.json();
    const body = z.object({ longitudinalSeries: z.array(z.object({ collections: z.array(z.object({ measures: z.object({
      massKg: z.object({ value: z.number().nullable(), status: z.string() }),
    }) })) })) }).parse(parsed);
    expect(body.longitudinalSeries[0].collections[0].measures.massKg).toMatchObject({ value: 4, status: "estimated" });
    expect(JSON.stringify(body.longitudinalSeries)).not.toContain("private-action-id");
    expect(mocks.report).toHaveBeenCalledWith("verified-actor", { organizationId: org, siteId: null,
      campaignId: null, from: "2026-01-01", to: "2026-12-31" });
  });
  it("preserves a 403 when another organization cannot be read", async () => {
    mocks.report.mockRejectedValueOnce(new (await import("@/lib/organizations/service")).OrganizationServiceError(403));
    const { GET } = await import("./route");
    const response = await GET(new Request(`https://example.test/api?organizationId=${org}&includeSeries=1&from=2026-01-01&to=2026-12-31`));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(JSON.stringify(await response.json())).not.toContain("longitudinalSeries");
  });
  it("creates only an aggregate draft from the authorized report scope", async () => {
    const scope = { organizationId: org, siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" };
    mocks.report.mockResolvedValue([{ date: "2026-01-01", massKg: 4, impactMassKg: null, massSource: null,
      butts: 10, participations: 2, durationMinutes: 60, actionId: "private" }]);
    const { POST } = await import("./route");
    expect((await POST(post({ operation: "impact_draft", scope, title: "Impact" }))).status).toBe(200);
    expect(mocks.report).toHaveBeenCalledWith("verified-actor", scope);
    const call = mocks.rpc.mock.calls[0];
    expect(call[0]).toBe("create_organization_impact_report");
    expect(call[1].p_actor).toBe("verified-actor");
    expect(JSON.stringify(call[1].p_metrics)).not.toContain("private");
  });
  it("denies anonymous requests before accessing data", async () => {
    mocks.auth.mockResolvedValue({ ok: false });
    const { POST } = await import("./route");
    expect((await POST(post({}))).status).toBe(401); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("uses the verified session actor and defaults to private", async () => {
    const { POST } = await import("./route");
    const response = await POST(post({ operation: "version", organizationId: org, reportId: null,
      title: "Test", source: "authorized_declarations", expected: null }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("write_organization_environmental_report", expect.objectContaining({
      p_actor: "verified-actor", p_org: org, p_publish: false,
    }));
  });
  it("rejects supplied actors and maps database denials", async () => {
    const { POST } = await import("./route");
    const body = { operation: "publication", organizationId: org, reportId: org, version: null };
    expect((await POST(post({ ...body, actor: "other" }))).status).toBe(400);
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect((await POST(post(body))).status).toBe(403);
  });
});
