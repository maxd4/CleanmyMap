import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { propertyTestOptions } from "@/__tests__/support/property-test-options";
import { summarizeCollectionAttributions, type CollectionAttribution } from "./action-collection-balance";

const attribution = fc.record({
  wasteKind: fc.constantFrom("individual", "quote_part"),
  cigaretteButtsKind: fc.constantFrom("individual", "quote_part"),
  wasteInconsistent: fc.boolean(),
  cigaretteButtsInconsistent: fc.boolean(),
  wasteKg: fc.option(fc.double({ min: 0, max: 10_000, noNaN: true, noDefaultInfinity: true }), { nil: undefined }),
  cigaretteButts: fc.option(fc.integer({ min: 0, max: 100_000 }), { nil: undefined }),
}) satisfies fc.Arbitrary<CollectionAttribution>;

describe("collection attribution aggregation properties", () => {
  it("is invariant to attribution input order", async () => {
    await fc.assert(fc.property(fc.array(attribution, { maxLength: 40 }), (rows) => {
      expect(summarizeCollectionAttributions(rows)).toEqual(
        summarizeCollectionAttributions([...rows].reverse()),
      );
    }), propertyTestOptions);
  });
});
