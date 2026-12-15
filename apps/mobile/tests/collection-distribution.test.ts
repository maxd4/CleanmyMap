import { describe, expect, it, vi } from "vitest";
import { decodeMobileCollectionView } from "../features/actions/collection-distribution";

vi.mock("../shared/lib/mobile-api-client", () => ({ mobileRequest: vi.fn() }));

const valid = {
  sourceRevision: "a".repeat(32), expectedRevision: 2, decision: "organization",
  organizationId: "00000000-0000-4000-8000-000000000001", wasteKg: null, butts: 10, wasteKind: null, buttsKind: "individual",
  options: [{ id: "00000000-0000-4000-8000-000000000001", name: null }],
};

describe("mobile collection distribution", () => {
  it("preserves unknown metrics and the decision revision", () => {
    expect(decodeMobileCollectionView(valid)).toEqual(valid);
  });
  it("rejects malformed or negative source data", () => {
    for (const patch of [{ sourceRevision: "" }, { expectedRevision: -1 }, { wasteKg: -1 }, { options: [{}] }]) {
      expect(() => decodeMobileCollectionView({ ...valid, ...patch })).toThrow();
    }
  });
});