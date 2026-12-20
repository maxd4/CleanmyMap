import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), solve: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ from: mocks.from }) }));
vi.mock("./ai-collection-projection", () => ({ resolveAiCollectionProjection: mocks.solve }));
import { getOwnedPersonalAiActionProjection } from "./personal-ai-action-projection.server";

const id = "00000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ eq: mocks.eq, maybeSingle: mocks.maybeSingle });
  mocks.solve.mockReturnValue({ status: "SOLVED", buttsCount: 2, wasteKg: 3, requiredPersonHours: 4 });
});
describe("owned AI action projection", () => {
  it("binds the private revision to the same owner-scoped snapshot used for the projection", async () => {
    const snapshot = { physicalTotals: { operationalKgCo2e: 12 }, generatedAt: "historical" };
    mocks.maybeSingle.mockResolvedValue({ data: { snapshot, methodology_version: "m", factor_version: "f" }, error: null });
    const result = await getOwnedPersonalAiActionProjection("owner-a", id);
    expect(mocks.eq.mock.calls).toEqual([["id", id], ["owner_clerk_id", "owner-a"], ["status", "ACTIVE"]]);
    expect(mocks.solve).toHaveBeenCalledWith(12);
    expect(result?.revision).toEqual({ snapshot, method: "m", factor: "f" });
    expect(result?.projection.goals).toEqual({ buttsCount: 2, wasteKg: 3, personHours: 4 });
    expect(result?.projection).not.toHaveProperty("snapshot");
  });
  it("rejects invalid IDs, missing access and database errors", async () => {
    expect(await getOwnedPersonalAiActionProjection("owner", "bad")).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect(await getOwnedPersonalAiActionProjection("other", id)).toBeNull();
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: "failure" } });
    await expect(getOwnedPersonalAiActionProjection("owner", id)).rejects.toThrow("Bilan indisponible");
  });
  it("keeps unavailable scientific targets unknown", async () => {
    mocks.solve.mockReturnValue(null);
    mocks.maybeSingle.mockResolvedValue({ data: { snapshot: { physicalTotals: { operationalKgCo2e: null } }, methodology_version: "m", factor_version: "f" }, error: null });
    const result = await getOwnedPersonalAiActionProjection("owner", id);
    expect(result?.projection).toMatchObject({ status: "UNKNOWN", goals: { buttsCount: null, wasteKg: null, personHours: null } });
  });
});
