import { describe, expect, it } from "vitest";
import { collectionDirectoryIdentities, collectionOrganizerIds, collectionStructureOptions, collectionStructureShares, PRIMARY_ACTION_STRUCTURE_KEY } from "./collection-structures";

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

  it("deduplicates the same canonical organizer across organizer, coorganizer, and directory partner roles", () => {
    const duplicateRelations = {
      coorganizers: [
        { structureKey: "11111111-1111-4111-8111-111111111111", organizerType: "association" as const, organizerId: "org-primary", name: "Principal (coorg)", expectedParticipants: 0 },
        { structureKey: "11111111-1111-4111-8111-111111111112", organizerType: "company" as const, organizerId: "org-second", name: "Partenaire B", expectedParticipants: 0 },
        { structureKey: "11111111-1111-4111-8111-111111111113", organizerType: "company" as const, organizerId: "org-second", name: "Partenaire B doublon", expectedParticipants: 0 },
      ],
      partners: [
        { structureKey: "22222222-2222-4222-8222-222222222221", directoryEntryId: "dir-primary", organizerType: "association" as const, name: "Principal (annuaire)", role: "participants" as const },
        { structureKey: "22222222-2222-4222-8222-222222222222", directoryEntryId: "dir-third", organizerType: "collective" as const, name: "Collectif C", role: "other" as const },
      ],
    };
    const options = collectionStructureOptions("Principal", false, duplicateRelations, {
      primaryOrganizerId: "org-primary",
      resolvedDirectoryEntryIdsByOrganizerId: { "org-primary": "dir-primary" },
    });
    expect(options).toHaveLength(6);
    const shares = collectionStructureShares(options, options.map(({ key }) => key));
    expect(shares.map(({ denominator }) => denominator)).toEqual([3, 3, 3]);
    expect(shares.reduce((sum, { numerator, denominator }) => sum + numerator / denominator, 0)).toBeCloseTo(1, 10);
  });

  it("keeps a selected historical secondary key when the primary alias is unselected", () => {
    const secondary = "11111111-1111-4111-8111-111111111111";
    const options = collectionStructureOptions("Principal", false, {
      coorganizers: [{ structureKey: secondary, organizerType: "association", organizerId: "org", name: "Alias", expectedParticipants: 0 }],
      partners: [{ structureKey: "22222222-2222-4222-8222-222222222222", directoryEntryId: "dir", organizerType: "association", name: "Partenaire", role: "other" }],
    }, { primaryOrganizerId: "org", resolvedDirectoryEntryIdsByOrganizerId: { org: "dir" } });
    expect(collectionStructureShares(options, [secondary])).toMatchObject([{ key: secondary, denominator: 1 }]);
    expect(collectionStructureShares(options, [secondary, options[2]!.key])).toHaveLength(1);
  });

  it("resolves explicit bridges deterministically without matching names", () => {
    expect(collectionDirectoryIdentities([
      { id: "z", organizerDirectoryId: "org" }, { id: "a", organizerDirectoryId: "org" },
      { id: "other", organizerDirectoryId: null }, { id: "unlinked" },
    ])).toEqual({ org: "a" });
    expect(collectionOrganizerIds(" org ", { coorganizers: [
      { structureKey: "a", organizerType: "association", organizerId: "org", name: "A", expectedParticipants: 0 },
      { structureKey: "b", organizerType: "association", organizerId: "other", name: "A", expectedParticipants: 0 },
    ] })).toEqual(["org", "other"]);
  });

  it("never merges homonyms or unresolved structures without an organization identifier", () => {
    const homonymRelations = {
      coorganizers: [
        { structureKey: "11111111-1111-4111-8111-111111111121", organizerType: "association" as const, organizerId: null, name: "Collectif Local", expectedParticipants: 0 },
        { structureKey: "11111111-1111-4111-8111-111111111122", organizerType: "association" as const, organizerId: null, name: "Collectif Local", expectedParticipants: 0 },
      ],
      partners: [],
    };
    const options = collectionStructureOptions("Collectif Local", false, homonymRelations, { primaryOrganizerId: null });
    expect(options).toHaveLength(3);
    const shares = collectionStructureShares(options, options.map(({ key }) => key));
    expect(shares.map(({ denominator }) => denominator)).toEqual([3, 3, 3]);
  });

  it("deduplicates selected shares by canonical identityKey even when options were pre-built", () => {
    const shares = collectionStructureShares(
      [
        { key: PRIMARY_ACTION_STRUCTURE_KEY, name: "Principal", role: "organizer", identityKey: "dir:entry-1" },
        { key: "11111111-1111-4111-8111-111111111111", name: "Principal alias", role: "coorganizer", identityKey: "dir:entry-1" },
        { key: "22222222-2222-4222-8222-222222222222", name: "Partenaire", role: "partner", identityKey: "dir:entry-2" },
      ],
      [PRIMARY_ACTION_STRUCTURE_KEY, "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
    );
    expect(shares.map(({ key, denominator }) => ({ key, denominator }))).toEqual([
      { key: PRIMARY_ACTION_STRUCTURE_KEY, denominator: 2 },
      { key: "22222222-2222-4222-8222-222222222222", denominator: 2 },
    ]);
  });
});
