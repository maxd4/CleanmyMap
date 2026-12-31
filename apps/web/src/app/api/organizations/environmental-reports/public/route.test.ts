import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), rows: vi.fn(), contract: vi.fn(), dto: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/actions/persistence/queries", () => ({ fetchActionRows: mocks.rows }));
vi.mock("@/lib/actions/unified-source/contracts", () => ({ toActionContract: mocks.contract }));
vi.mock("@/lib/actions/public-dto", () => ({ toPublicActionListItem: mocks.dto }));
vi.mock("@/lib/organizations/environmental-contributions", () => ({ projectEnvironmentalContributions: vi.fn() }));
beforeEach(() => { vi.resetAllMocks(); });
describe("public organization directory", () => {
  it("returns only canonical public action fields and never the raw record", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const projection = { totals: { actionCount: 1, wasteKg: { value: 0, known: 1, total: 1 },
      cigaretteButts: { value: null, known: 0, total: 1 }, participants: { value: null, known: 0, total: 1 },
      period: { from: "2026-01-01", to: "2026-01-01" } }, actions: [{ id, date: "2026-01-01", titleKey: "citizen",
      territory: "Paris", role: "organizer", measures: { wasteKg: 0, cigaretteButts: null, participants: null },
      provenance: "real", status: "approved" }], offset: 0, pageSize: 20, hasMore: false };
    mocks.rpc.mockImplementation(async (name: string) => name === "public_organization_directory_contribution_page"
      ? { data: projection } : { data: true });
    const { GET } = await import("./route");
    const response = await GET(new Request("https://example.test/api?entryId=entry&view=directory"));
    expect(await response.json()).toEqual({ managed: true, ...projection });
    expect(mocks.rpc).toHaveBeenCalledWith("public_organization_directory_contribution_page", { p_entry: "entry", p_offset: 0, p_page_size: 20 });
    expect(mocks.rows).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("fails closed when the publication scope is unavailable", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    const { GET } = await import("./route");
    expect((await GET(new Request("https://example.test/api?entryId=entry&view=directory"))).status).toBe(503);
    expect(mocks.rows).not.toHaveBeenCalled();
  });
  it("passes bounded pagination and rejects malformed public projections", async () => {
    const { GET } = await import("./route");
    const invalid = await GET(new Request("https://example.test/api?entryId=entry&view=directory&offset=-1"));
    expect(invalid.status).toBe(400);
    mocks.rpc.mockImplementation(async (name: string) => name === "public_organization_directory_contribution_page"
      ? { data: { totals: {}, actions: [{ actor_name: "private" }], offset: 20, pageSize: 20, hasMore: false } } : { data: true });
    const response = await GET(new Request("https://example.test/api?entryId=entry&view=directory_contributions&offset=20&pageSize=10"));
    expect(response.status).toBe(503);
    expect(mocks.rpc).toHaveBeenCalledWith("public_organization_directory_contribution_page", { p_entry: "entry", p_offset: 20, p_page_size: 10 });
  });
  it("loads management access separately without requesting action details", async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    const { GET } = await import("./route");
    const response = await GET(new Request("https://example.test/api?entryId=entry&view=directory_managed"));
    expect(await response.json()).toEqual({ managed: false });
    expect(mocks.rpc).toHaveBeenCalledWith("public_organization_directory_managed", { p_entry: "entry" });
  });
  it("rechecks contribution consent before returning associated actions", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    let scopes = 0;
    mocks.rpc.mockImplementation(async (name: string) => name === "public_environmental_reports_by_entry"
      ? { data: [{ id }] } : { data: ++scopes === 1 ? [{ report_id: id, action_id: id, phase: "post_action_complete" }] : [] });
    mocks.rows.mockResolvedValue([]);
    const { GET } = await import("./route");
    expect((await GET(new Request("https://example.test/api?entryId=entry&view=contributions"))).status).toBe(503);
  });
});
