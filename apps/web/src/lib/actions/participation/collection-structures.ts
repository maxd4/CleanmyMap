import type { ActionOrganizationalRelations } from "../preparation-contract";

export const PRIMARY_ACTION_STRUCTURE_KEY = "00000000-0000-4000-8000-000000000001";
export const INDEPENDENT_ACTION_STRUCTURE_KEY = "00000000-0000-4000-8000-000000000002";

export type CollectionStructure = {
  key: string;
  name: string;
  role: "organizer" | "coorganizer" | "partner";
};

/** Only declared organizers and directory-backed partners can collect. */
export function collectionStructureOptions(
  primaryName: string | null | undefined,
  spontaneous: boolean,
  relations: ActionOrganizationalRelations | null | undefined,
): CollectionStructure[] {
  if (spontaneous) return [];
  const options: CollectionStructure[] = [];
  if (primaryName?.trim()) options.push({ key: PRIMARY_ACTION_STRUCTURE_KEY, name: primaryName.trim(), role: "organizer" });
  for (const structure of relations?.coorganizers ?? []) {
    if (structure.name.trim()) options.push({ key: structure.structureKey, name: structure.name.trim(), role: "coorganizer" });
  }
  for (const partner of relations?.partners ?? []) {
    if (partner.directoryEntryId && partner.structureKey && partner.name.trim()) {
      options.push({ key: partner.structureKey, name: partner.name.trim(), role: "partner" });
    }
  }
  return [...new Map(options.map((option) => [option.key, option])).values()];
}

/** The exact share is 1/N. Display rounding never changes the allocation. */
export function collectionStructureShares(options: CollectionStructure[], selected: string[] | undefined) {
  const keys = new Set(selected ?? []);
  const contributors = options.filter(({ key }) => keys.has(key));
  return contributors.map((structure) => ({ ...structure, numerator: 1 as const, denominator: contributors.length }));
}
