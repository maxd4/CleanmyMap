import { isOrganizerType } from "./organizer-type";
import type { OrganizerType } from "./organizer-type";

type ActionOrganizationalInitiator =
  | { kind: "organizer" }
  | { kind: "external_structure"; organizerType: Exclude<OrganizerType, "spontaneous">; name: string; structureKey?: string };

export type ActionOrganizationalPartner = {
  organizerType: Exclude<OrganizerType, "spontaneous">;
  name: string;
  role: "material" | "logistics" | "funding" | "participants" | "other";
  structureKey?: string;
  directoryEntryId?: string;
};

type ActionCoorganizingStructure = {
  structureKey: string;
  organizerType: Exclude<OrganizerType, "spontaneous">;
  organizerId: string | null;
  name: string;
  expectedParticipants: number;
};

type ActionParticipantOrigin = { category: string };

export type ActionOrganizationalRelations = {
  initiator?: ActionOrganizationalInitiator;
  partners?: ActionOrganizationalPartner[];
  participantOrigins?: ActionParticipantOrigin[];
  coorganizers?: ActionCoorganizingStructure[];
  primaryExpectedParticipants?: number;
  independentExpectedParticipants?: number;
  expectedTeamCount?: number;
  /** Explicit collection contributors. Absence preserves the historical undeclared state. */
  collectionContributorKeys?: string[];
};

const PARTNER_ROLES = new Set(["material", "logistics", "funding", "participants", "other"]);

function isNonSpontaneousOrganizerType(value: unknown): value is Exclude<OrganizerType, "spontaneous"> {
  return isOrganizerType(value) && value !== "spontaneous";
}

function isPartnerRole(value: unknown): value is ActionOrganizationalPartner["role"] {
  return typeof value === "string" && PARTNER_ROLES.has(value);
}

function isExpectedCount(value: unknown, preserveDraftValues: boolean): value is number {
  return typeof value === "number"
    && (preserveDraftValues || (Number.isInteger(value) && value >= 0 && value <= 10000));
}

function normalizeInitiator(value: unknown): ActionOrganizationalInitiator | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  if (candidate.kind === "organizer") return { kind: "organizer" };
  if (candidate.kind !== "external_structure"
    || !isNonSpontaneousOrganizerType(candidate.organizerType)
    || typeof candidate.name !== "string") return undefined;
  const name = candidate.name.trim();
  const structureKey = typeof candidate.structureKey === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate.structureKey)
    ? candidate.structureKey
    : undefined;
  if ((!structureKey && name.length === 0) || name.length > 120) return undefined;
  return { kind: "external_structure", organizerType: candidate.organizerType, name, ...(structureKey ? { structureKey } : {}) };
}

function normalizePartner(value: unknown): ActionOrganizationalPartner | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (!isNonSpontaneousOrganizerType(candidate.organizerType)
    || typeof candidate.name !== "string"
    || !isPartnerRole(candidate.role)) return null;
  const name = candidate.name.trim();
  if (!name || name.length > 120) return null;
  const structureKey = typeof candidate.structureKey === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate.structureKey)
    ? candidate.structureKey
    : undefined;
  const directoryEntryId = typeof candidate.directoryEntryId === "string"
    && candidate.directoryEntryId.trim().length <= 200
    ? candidate.directoryEntryId.trim()
    : "";
  return {
    organizerType: candidate.organizerType,
    name,
    role: candidate.role,
    ...(structureKey ? { structureKey } : {}),
    ...(directoryEntryId ? { directoryEntryId } : {}),
  };
}

function normalizeParticipantOrigins(value: unknown): ActionParticipantOrigin[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item) => {
    const category = item && typeof item === "object" && !Array.isArray(item)
      ? (item as Record<string, unknown>).category
      : null;
    if (typeof category !== "string") return [];
    const normalized = category.trim();
    const key = normalized.toLocaleLowerCase();
    if (!normalized || normalized.length > 80 || seen.has(key)) return [];
    seen.add(key);
    return [{ category: normalized }];
  }).slice(0, 12);
}

type ParsedCoorganizer = { value: ActionCoorganizingStructure; legacyTeamCount: number | null };

function parseCoorganizer(value: unknown, preserveDraftValues: boolean): ParsedCoorganizer | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const structureKey = typeof candidate.structureKey === "string" ? candidate.structureKey.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(structureKey)
    || !isNonSpontaneousOrganizerType(candidate.organizerType)
    || typeof candidate.name !== "string") return null;
  const name = candidate.name.trim().slice(0, 120);
  const expectedParticipants = candidate.expectedParticipants;
  if ((!name && !preserveDraftValues)
    || typeof expectedParticipants !== "number"
    || (!preserveDraftValues && (!Number.isInteger(expectedParticipants) || expectedParticipants < 0 || expectedParticipants > 10000))) return null;
  const expectedTeams = isExpectedCount(candidate.expectedTeams, preserveDraftValues) ? candidate.expectedTeams : null;
  const organizerId = typeof candidate.organizerId === "string" && candidate.organizerId.trim()
    ? candidate.organizerId.trim()
    : null;
  return {
    value: { structureKey, organizerType: candidate.organizerType, organizerId, name, expectedParticipants },
    legacyTeamCount: expectedTeams,
  };
}

function normalizeCoorganizers(value: unknown, preserveDraftValues: boolean): ParsedCoorganizer[] {
  if (!Array.isArray(value)) return [];
  const seenKeys = new Set<string>();
  return value.flatMap((item): ParsedCoorganizer[] => {
    const candidate = parseCoorganizer(item, preserveDraftValues);
    if (!candidate || seenKeys.has(candidate.value.structureKey)) return [];
    seenKeys.add(candidate.value.structureKey);
    return [candidate];
  });
}

function addPartnerRelations(source: Record<string, unknown>, result: ActionOrganizationalRelations): void {
  if (!Array.isArray(source.partners)) return;
  const partners = source.partners.flatMap((item) => {
    const partner = normalizePartner(item);
    return partner ? [partner] : [];
  }).slice(0, 10);
  if (partners.length) result.partners = partners;
}

function addCollectionContributorKeys(source: Record<string, unknown>, result: ActionOrganizationalRelations): void {
  if (!Array.isArray(source.collectionContributorKeys)) return;
  result.collectionContributorKeys = [...new Set(source.collectionContributorKeys.filter((key): key is string =>
    typeof key === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)
  ))].slice(0, 20);
}

function addParticipantOrigins(source: Record<string, unknown>, result: ActionOrganizationalRelations): void {
  if (!Array.isArray(source.participantOrigins)) return;
  const participantOrigins = normalizeParticipantOrigins(source.participantOrigins);
  if (participantOrigins.length) result.participantOrigins = participantOrigins;
}

function addExpectedParticipantCounts(source: Record<string, unknown>, result: ActionOrganizationalRelations, preserveDraftValues: boolean): void {
  for (const field of ["primaryExpectedParticipants", "independentExpectedParticipants"] as const) {
    const count = source[field];
    if (isExpectedCount(count, preserveDraftValues)) result[field] = count;
  }
}

function addExpectedTeamCounts(source: Record<string, unknown>, result: ActionOrganizationalRelations, preserveDraftValues: boolean): void {
  const legacyTeamCounts: number[] = [];
  for (const field of ["primaryExpectedTeams", "independentExpectedTeams"] as const) {
    const count = source[field];
    if (isExpectedCount(count, preserveDraftValues)) legacyTeamCounts.push(count);
  }
  const expectedTeamCount = source.expectedTeamCount;
  if (isExpectedCount(expectedTeamCount, preserveDraftValues)) result.expectedTeamCount = expectedTeamCount;
  if (Array.isArray(source.coorganizers)) {
    const coorganizers = normalizeCoorganizers(source.coorganizers, preserveDraftValues);
    if (coorganizers.length) result.coorganizers = coorganizers.slice(0, 9).map(({ value }) => value);
    legacyTeamCounts.push(...coorganizers.flatMap(({ legacyTeamCount }) => legacyTeamCount === null ? [] : [legacyTeamCount]));
  }
  if (result.expectedTeamCount === undefined && legacyTeamCounts.length > 0) {
    result.expectedTeamCount = legacyTeamCounts.reduce((total, count) => total + count, 0);
  }
}

export function normalizeActionOrganizationalRelations(
  value: unknown,
  options: { preserveDraftValues?: boolean } = {},
): ActionOrganizationalRelations | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  const preserveDraftValues = options.preserveDraftValues === true;
  const result: ActionOrganizationalRelations = {};
  const initiator = normalizeInitiator(source.initiator);
  if (initiator) result.initiator = initiator;
  addPartnerRelations(source, result);
  addCollectionContributorKeys(source, result);
  addParticipantOrigins(source, result);
  addExpectedParticipantCounts(source, result, preserveDraftValues);
  addExpectedTeamCounts(source, result, preserveDraftValues);
  return Object.keys(result).length ? result : undefined;
}
