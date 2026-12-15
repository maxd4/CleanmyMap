import { describe, expect, it } from "vitest";
import { collectionStructureOptions, collectionStructureShares, PRIMARY_ACTION_STRUCTURE_KEY } from "./collection-structures";

const relations = {
  coorganizers: [{ structureKey: "11111111-1111-4111-8111-111111111111", organizerType: "association" as const, organizerId: null, name: "Association", expectedParticipants: 0 }],
  partners: [
    { structureKey: "22222222-2222-4222-8222-222222222222", directoryEntryId: "directory-only", organizerType: "collective" as const, name: "Collectif", role: "funding" as const },
    { organizerType: "company" as const, name: "Soutien libre", role: "material" as const },
  ],
};

describe("collection structures", () => {
  it("keeps a spontaneous action without structures", () => {
    expect(collectionStructureOptions("Créateur", true, relations)).toEqual([]);
    expect(collectionStructureShares([], [])).toEqual([]);
  });
  it("includes directory identities without an organization workspace and excludes unreferenced support", () => {
    const options = collectionStructureOptions("Principal", false, relations);
    expect(options.map(({ name }) => name)).toEqual(["Principal", "Association", "Collectif"]);
    expect(collectionStructureShares(options, [PRIMARY_ACTION_STRUCTURE_KEY])).toMatchObject([{ numerator: 1, denominator: 1 }]);
  });
  it("uses equal exact shares only for explicitly selected structures", () => {
    const options = collectionStructureOptions("Principal", false, relations);
    expect(collectionStructureShares(options, options.map(({ key }) => key)).map(({ denominator }) => denominator)).toEqual([3, 3, 3]);
    expect(collectionStructureShares(options, [options[0]!.key, options[2]!.key]).map(({ denominator }) => denominator)).toEqual([2, 2]);
    expect(collectionStructureShares(options, undefined)).toEqual([]);
  });
});
