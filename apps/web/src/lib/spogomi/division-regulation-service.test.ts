import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { divisionRegulationInputSchema, updateSpogomiDivisionRegulation } from "./division-regulation-service";

vi.mock("./preparation/preparation-event-access", () => ({
  loadSpogomiEventForOrganizer: vi.fn(),
}));

import { loadSpogomiEventForOrganizer } from "./preparation/preparation-event-access";

const baseInput = {
  expectedRevision: 4,
  regulationVersion: "casual-test-v1",
  regulationStatus: "complete" as const,
  regulationSourceReference: "synthetic://casual-test-v1",
  maximumTeams: null,
  teamSize: { casual: { minMembers: 2, maxMembers: 4 } },
  rounding: { decimals: 1, mode: "half_up" as const },
  penalties: [],
  eligibility: { minimumPresentParticipants: 1, requiresAllCategories: true },
  tiebreakers: ["sporting_score" as const],
  categories: [{ id: null, code: "mass", label: "Masse", measurementKind: "mass" as const, unit: "g", coefficient: 1, coefficientStatus: "confirmed" as const, environmentalCategorySlug: "mass", displayOrder: 0, isComplete: true }],
  environmentMappings: [{ id: null, categoryRuleId: null, categoryCode: "mass", environmentalCategorySlug: "mass", sourceField: "mass_grams" as const, sourceUnit: "g", targetUnit: "grams" as const, unitFactorToTarget: 1, countsTowardTotal: true, isMegots: false, mappingStatus: "mapped" as const, exclusionReason: null }],
};

describe("SPOGOMI division regulation service", () => {
  it("parses a complete synthetic Casual configuration without assigning official provenance", () => {
    const parsed = divisionRegulationInputSchema.safeParse(baseInput);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.regulationSourceReference).toBe("synthetic://casual-test-v1");
  });

  it("rejects unknown fields at the API boundary", () => {
    const parsed = divisionRegulationInputSchema.safeParse({ ...baseInput, unexpectedPermission: true });
    expect(parsed.success).toBe(false);
  });

  it("checks organizer access before invoking the service-only RPC", async () => {
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValueOnce(false);
    const rpc = vi.fn();
    await expect(updateSpogomiDivisionRegulation({ supabase: { rpc } as never, eventId: "event-1", divisionId: "division-1", userId: "user-1", input: baseInput })).rejects.toThrow(/Forbidden/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a missing event and maps every persisted regulation error class", async () => {
    const rpc = vi.fn();
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValueOnce(null as never);
    await expect(updateSpogomiDivisionRegulation({ supabase: { rpc } as never, eventId: "missing", divisionId: "division-1", userId: "user-1", input: baseInput })).rejects.toThrow(/Not found/);
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValue({ id: "event-1" } as never);
    for (const [error, pattern] of [
      [{ code: "PT409", message: "stale" }, /Conflict/],
      [{ code: "22023", message: "bad rule" }, /Validation: bad rule/],
      [{ code: "42501", message: "forbidden" }, /Forbidden/],
    ] as const) {
      const failedRpc = vi.fn().mockResolvedValue({ data: null, error });
      await expect(updateSpogomiDivisionRegulation({ supabase: { rpc: failedRpc } as never, eventId: "event-1", divisionId: "division-1", userId: "user-1", input: baseInput })).rejects.toThrow(pattern);
    }
  });

  it("preserves incomplete regulations with null optional sections", async () => {
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValueOnce({ id: "event-1" } as never);
    const rpc = vi.fn().mockResolvedValue({ data: { updated: true }, error: null });
    const input = { ...baseInput, regulationVersion: "  casual-test-v1  ", regulationStatus: "incomplete" as const, rounding: null, eligibility: null, regulationSourceReference: "  source  " };
    await expect(updateSpogomiDivisionRegulation({ supabase: { rpc } as never, eventId: "event-1", divisionId: "division-1", userId: "user-1", input })).resolves.toEqual({ updated: true });
    expect(rpc).toHaveBeenCalledWith("spogomi_update_division_regulation", expect.objectContaining({ p_regulation_version: "  casual-test-v1  ", p_regulation_source_reference: "  source  ", p_regulation_config: expect.objectContaining({ rounding: null, eligibility: null }) }));
  });

  it("passes the full division payload and preserves stale-revision conflicts", async () => {
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValueOnce({ id: "event-1" } as never);
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "stale" } });
    await expect(updateSpogomiDivisionRegulation({ supabase: { rpc } as never, eventId: "event-1", divisionId: "division-1", userId: "user-1", input: baseInput })).rejects.toThrow(/révision/);
    expect(rpc).toHaveBeenCalledWith("spogomi_update_division_regulation", expect.objectContaining({ p_categories: baseInput.categories, p_environment_mappings: baseInput.environmentMappings, p_expected_revision: 4 }));
  });

  it("rejects an unconfirmed coefficient before reaching the mutation RPC", async () => {
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValueOnce({ id: "event-1" } as never);
    const rpc = vi.fn();
    await expect(updateSpogomiDivisionRegulation({
      supabase: { rpc } as never,
      eventId: "event-1",
      divisionId: "division-1",
      userId: "user-1",
      input: { ...baseInput, categories: [{ ...baseInput.categories[0], coefficient: null, coefficientStatus: "unknown" }] },
    })).rejects.toThrow(/complete_categories_require_confirmed_coefficients/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a mapping whose environmental slug contradicts its category before the RPC", async () => {
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValueOnce({ id: "event-1" } as never);
    const rpc = vi.fn();
    await expect(updateSpogomiDivisionRegulation({
      supabase: { rpc } as never,
      eventId: "event-1",
      divisionId: "division-1",
      userId: "user-1",
      input: { ...baseInput, environmentMappings: [{ ...baseInput.environmentMappings[0], environmentalCategorySlug: "cigarette_butt", isMegots: true }] },
    })).rejects.toThrow(/mapping_environmental_category_mismatch/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a contradictory isMegots flag before the RPC", async () => {
    vi.mocked(loadSpogomiEventForOrganizer).mockResolvedValueOnce({ id: "event-1" } as never);
    const rpc = vi.fn();
    await expect(updateSpogomiDivisionRegulation({
      supabase: { rpc } as never,
      eventId: "event-1",
      divisionId: "division-1",
      userId: "user-1",
      input: { ...baseInput, environmentMappings: [{ ...baseInput.environmentMappings[0], isMegots: true }] },
    })).rejects.toThrow(/mapping_megots_classification_mismatch/);
    expect(rpc).not.toHaveBeenCalled();
  });
});
