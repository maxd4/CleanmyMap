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
  // Keep every declared key available until the saved selection is applied.
  const seenKeys = new Set<string>();
  return options.filter((option) => {
    if (seenKeys.has(option.key)) return false;
    seenKeys.add(option.key);
    return true;
  });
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


/** Resolve only explicit directory bridges, using the same ID ordering as SQL. */
export function collectionDirectoryIdentities(entries: ReadonlyArray<{ id: string; organizerDirectoryId?: unknown }>): Record<string, string> {
  const result: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const entry of entries) {
    const organizer = typeof entry.organizerDirectoryId === "string" ? entry.organizerDirectoryId : "";
    if (!organizer || !entry.id) continue;
    if (!result[organizer] || entry.id < result[organizer]) result[organizer] = entry.id;
  }
  return result;
}

export function collectionOrganizerIds(primary: string | null | undefined, relations: ActionOrganizationalRelations | null | undefined): string[] {
  return [...new Set([primary, ...(relations?.coorganizers ?? []).map((c) => c.organizerId)]
    .map(normalizeIdentifier).filter((id): id is string => id !== null))].sort();
}
