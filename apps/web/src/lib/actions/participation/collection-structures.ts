import type { ActionOrganizationalRelations } from "../preparation-contract";

export const PRIMARY_ACTION_STRUCTURE_KEY = "00000000-0000-4000-8000-000000000001";
export const INDEPENDENT_ACTION_STRUCTURE_KEY = "00000000-0000-4000-8000-000000000002";

export type CollectionStructure = {
  key: string;
  name: string;
  role: "organizer" | "coorganizer" | "partner";
  identityKey?: string;
};

export type CollectionStructureIdentityContext = {
  primaryOrganizerId?: string | null;
  resolvedDirectoryEntryIdsByOrganizerId?: ReadonlyMap<string, string> | Record<string, string | null | undefined>;
};

function normalizeIdentifier(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function resolveDirectoryEntryId(
  organizerId: string | null,
  context?: CollectionStructureIdentityContext,
): string | null {
  if (!organizerId || !context?.resolvedDirectoryEntryIdsByOrganizerId) return null;
  const mapping = context.resolvedDirectoryEntryIdsByOrganizerId;
  const raw = mapping instanceof Map ? mapping.get(organizerId) : (mapping as Record<string, string | null | undefined>)[organizerId];
  return normalizeIdentifier(raw);
}

function resolveOrganizerIdentityKey(
  organizerId: string | null | undefined,
  fallbackKey: string,
  context?: CollectionStructureIdentityContext,
): string {
  const normalizedOrganizerId = normalizeIdentifier(organizerId);
  if (!normalizedOrganizerId) return `key:${fallbackKey}`;
  const directoryEntryId = resolveDirectoryEntryId(normalizedOrganizerId, context);
  return directoryEntryId ? `dir:${directoryEntryId}` : `org:${normalizedOrganizerId}`;
}

/** Only declared organizers and directory-backed partners can collect. */
export function collectionStructureOptions(
  primaryName: string | null | undefined,
  spontaneous: boolean,
  relations: ActionOrganizationalRelations | null | undefined,
  context?: CollectionStructureIdentityContext,
): CollectionStructure[] {
  if (spontaneous) return [];
  const options: CollectionStructure[] = [];
  if (primaryName?.trim()) {
    options.push({
      key: PRIMARY_ACTION_STRUCTURE_KEY,
      name: primaryName.trim(),
      role: "organizer",
      identityKey: resolveOrganizerIdentityKey(context?.primaryOrganizerId, PRIMARY_ACTION_STRUCTURE_KEY, context),
    });
  }
  for (const structure of relations?.coorganizers ?? []) {
    if (structure.name.trim()) {
      options.push({
        key: structure.structureKey,
        name: structure.name.trim(),
        role: "coorganizer",
        identityKey: resolveOrganizerIdentityKey(structure.organizerId, structure.structureKey, context),
      });
    }
  }
  for (const partner of relations?.partners ?? []) {
    if (partner.directoryEntryId && partner.structureKey && partner.name.trim()) {
      options.push({
        key: partner.structureKey,
        name: partner.name.trim(),
        role: "partner",
        identityKey: `dir:${partner.directoryEntryId.trim()}`,
      });
    }
  }
  const seenKeys = new Set<string>();
  const seenIdentities = new Set<string>();
  const deduplicated: CollectionStructure[] = [];
  for (const option of options) {
    const identity = option.identityKey ?? `key:${option.key}`;
    if (seenKeys.has(option.key) || seenIdentities.has(identity)) continue;
    seenKeys.add(option.key);
    seenIdentities.add(identity);
    deduplicated.push(option);
  }
  return deduplicated;
}

/** The exact share is 1/N. Display rounding never changes the allocation. */
export function collectionStructureShares(options: CollectionStructure[], selected: string[] | undefined) {
  const keys = new Set(selected ?? []);
  const seenIdentities = new Set<string>();
  const contributors: CollectionStructure[] = [];
  for (const option of options) {
    if (!keys.has(option.key)) continue;
    const identity = option.identityKey ?? `key:${option.key}`;
    if (seenIdentities.has(identity)) continue;
    seenIdentities.add(identity);
    contributors.push(option);
  }
  return contributors.map((structure) => ({ ...structure, numerator: 1 as const, denominator: contributors.length }));
}
