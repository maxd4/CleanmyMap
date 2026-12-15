import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
const org = "00000000-0000-4000-8000-000000000001";
const post = (body: object) => new Request("https://example.test/api", { method: "POST", body: JSON.stringify(body) });
beforeEach(() => {
  vi.resetAllMocks(); mocks.auth.mockResolvedValue({ ok: true, userId: "verified-actor" });
  mocks.rate.mockResolvedValue(null); mocks.rpc.mockResolvedValue({ data: [], error: null });
});
describe("collective report boundary", () => {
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
