import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
import { contributionCommand, readContributionHistory, readEnvironmentalContributions, writeEnvironmentalContribution } from "./environmental-contributions.server";
const id = "00000000-0000-4000-8000-000000000001";
const snapshot = { kind: "funding", status: "declared", date: "2026-12-15", scope: "operational",
  project: "goodplanet", offerId: "goodplanet", currency: "EUR", committedMinor: 10000, paidMinor: 5000 } as const;
beforeEach(() => { vi.resetAllMocks(); });
describe("contribution persistence boundary", () => {
  it("creates a server-derived tariff and hashes the optional source reference", async () => {
    const command = contributionCommand.parse({ operation: "create", scope: { kind: "personal" }, requestId: id,
      snapshot, reason: "Donation", sourceReference: "private-reference" });
    mocks.rpc.mockResolvedValue({ data: id, error: null });
    expect(await writeEnvironmentalContribution("owner", command)).toBe(id);
    const [name, args] = mocks.rpc.mock.calls[0];
    expect(name).toBe("write_environmental_contribution");
    expect(args).toMatchObject({ k: "personal", owner_id: "owner", actor: "owner", request_id: id,
      command: { snapshot: { paidMinor: 5000, tariff: { id: "goodplanet", perTonne: 28 } } } });
    expect(args.command.sourceKey).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(args)).not.toContain("private-reference");
  });
  it("rejects forged tariff and propagates permissions and revision conflicts", async () => {
    const base = { operation: "create", scope: { kind: "personal" }, requestId: id, snapshot, reason: "Donation" };
    expect(contributionCommand.safeParse({ ...base, snapshot: { ...snapshot, tariff: { perTonne: 1 } } }).success).toBe(false);
    for (const [code, status] of [["42501", 403], ["PT409", 409]] as const) {
      mocks.rpc.mockResolvedValueOnce({ data: null, error: { code } });
      await expect(writeEnvironmentalContribution("owner", contributionCommand.parse(base))).rejects.toMatchObject({ status });
    }
  });
  it("scopes reads and history to the authenticated actor and rejects malformed data", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    expect(await readEnvironmentalContributions({ kind: "organization", id }, "manager")).toEqual([]);
    expect(mocks.rpc).toHaveBeenLastCalledWith("read_environmental_contributions", { k: "organization", owner_id: id, actor: "manager" });
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    expect(await readContributionHistory({ kind: "personal" }, "owner", id)).toEqual([]);
    expect(mocks.rpc).toHaveBeenLastCalledWith("read_environmental_contribution_history", { k: "personal", owner_id: "owner", actor: "owner", p_id: id });
    mocks.rpc.mockResolvedValueOnce({ data: [{ id }], error: null });
    await expect(readEnvironmentalContributions({ kind: "personal" }, "owner")).rejects.toThrow();
  });
  it("uses explicit scoped transfer and stable request identifiers", async () => {
    const command = contributionCommand.parse({ operation: "transfer", scope: { kind: "personal" }, requestId: id,
      id, expected: 2, destination: { kind: "organization", id }, reason: "Transfer" });
    mocks.rpc.mockResolvedValue({ data: id, error: null });
    await writeEnvironmentalContribution("owner", command);
    await writeEnvironmentalContribution("owner", command);
    expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
    expect(mocks.rpc.mock.calls[0][1].command).toMatchObject({ destinationKind: "organization", destinationKey: id });
  });
});
