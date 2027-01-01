import { z } from "zod";
import { isMetropolitanCommune, isMetropolitanDepartment } from "./metropolitan-contacts-contract";
import type { ResolvedActionTerritory } from "@/lib/geo/action-territory-resolver";
import { parseCountryCode } from "@/lib/user-location-preference";
import type {
  ActionFormalitiesFacts,
  FormalitiesTerritory,
} from "./qualification";

export const actionFormalitiesFactsSchema = z
  .object({
    territory: z
      .object({
        countryCode: z.string().nullable().default(null).transform((value) => value === null ? null : parseCountryCode(value)),
        locationStatus: z.enum(["unknown", "country_selected", "administrative_area_resolved", "uncertain"]).optional(),
        administrativeAreas: z.array(z.object({
          source: z.enum(["organizer_selected", "geo.api.gouv.fr", "persisted_department"]),
          type: z.enum(["country", "region", "department", "commune", "epci", "arrondissement"]),
          code: z.string().trim().min(1).max(40),
          label: z.string().trim().min(1).max(120),
          parentCode: z.string().max(40).nullable(),
        }).strict()).max(8).optional(),
        jurisdictionEvidence: z.literal("metropolitan_point").optional(),
        code: z.string().trim().min(1).max(40),
        label: z.string().trim().min(1).max(120),
        commune: z
          .object({ codeInsee: z.string().trim().min(1).max(20), label: z.string().trim().min(1).max(120) })
          .nullable()
          .optional(),
        department: z
          .object({ code: z.string().trim().min(1).max(20), label: z.string().trim().min(1).max(120) })
          .nullable()
          .optional(),
        region: z
          .object({ code: z.string().trim().min(1).max(20), label: z.string().trim().min(1).max(120) })
          .nullable()
          .optional(),
        specialTerritory: z
          .object({ code: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(120) })
          .nullable()
          .optional(),
        epci: z.object({ code: z.string().regex(/^\d{9}$/), label: z.string().trim().min(1).max(120) }).nullable().optional(),
        arrondissement: z
          .object({ code: z.string().trim().min(1).max(20), label: z.string().trim().min(1).max(120) })
          .nullable()
          .optional(),
      })
      .strict(),
    publicSpace: z.enum(["public_domain", "private_domain", "unknown"]),
    manager: z
      .object({
        kind: z.enum([
          "paris_city",
          "state",
          "sncf",
          "haropa",
          "other_public",
          "private",
          "unknown",
        ]),
        label: z.string().trim().max(200).nullable(),
      })
      .strict(),
    isCleanwalk: z.boolean(),
    isPublicRoadwayActivity: z.union([z.boolean(), z.literal("unknown")]),
    // This is a declared fact, never inferred from the action geometry.
    isOpenToPublicSpace: z.union([z.boolean(), z.literal("unknown")]).optional().default("unknown"),
    // Optional only for reading persisted v1 snapshots; new derived facts always provide it.
    isCortegeOrGathering: z.union([z.boolean(), z.literal("unknown")]).optional().default("unknown"),
    isItinerant: z.union([z.boolean(), z.literal("unknown")]),
    isClaiming: z.union([z.boolean(), z.literal("unknown")]),
    hasInstallations: z.union([z.boolean(), z.literal("unknown")]),
    requiresPhysicalOccupation: z.union([z.boolean(), z.literal("unknown")]),
    localCustomaryUse: z.union([z.boolean(), z.literal("unknown")]),
    largeCrowdOrComplexInstallations: z.union([
      z.boolean(),
      z.literal("unknown"),
    ]),
  })
  .strict();

export type FormalitiesFactsSnapshot = Pick<
  ActionFormalitiesFacts,
  | "territory"
  | "publicSpace"
  | "manager"
  | "isCleanwalk"
  | "isPublicRoadwayActivity"
  | "isOpenToPublicSpace"
  | "isCortegeOrGathering"
  | "isItinerant"
  | "isClaiming"
  | "hasInstallations"
  | "requiresPhysicalOccupation"
  | "localCustomaryUse"
  | "largeCrowdOrComplexInstallations"
>;

function buildCommuneTerritoryPart(
  resolved: ResolvedActionTerritory | null | undefined,
): FormalitiesTerritory["commune"] {
  return resolved?.commune
    ? { codeInsee: resolved.commune.code, label: resolved.commune.name }
    : null;
}

function buildDepartmentTerritoryPart(
  code: string,
  name: string,
): FormalitiesTerritory["department"] {
  return code ? { code, label: name || code } : null;
}

function buildRegionTerritoryPart(
  resolved: ResolvedActionTerritory | null | undefined,
): FormalitiesTerritory["region"] {
  return resolved?.region
    ? { code: resolved.region.code, label: resolved.region.name }
    : null;
}

function buildSpecialTerritoryPart(
  resolved: ResolvedActionTerritory | null | undefined,
  isParis: boolean,
): FormalitiesTerritory["specialTerritory"] {
  if (isParis) {
    return {
      code: resolved?.specialTerritory?.code ?? "FR-PARIS",
      label: resolved?.specialTerritory?.name ?? "Paris",
    };
  }
  return resolved?.specialTerritory
    ? { code: resolved.specialTerritory.code, label: resolved.specialTerritory.name }
    : null;
}

function buildTerritoryLabel(
  resolved: ResolvedActionTerritory | null | undefined,
  departmentName: string,
  isParis: boolean,
): string {
  if (isParis) {
    return "Paris (75)";
  }
  return (resolved?.commune?.name ?? departmentName) || "Territoire à préciser";
}

function resolveDepartment(params: {
  departmentCode?: string | null;
  departmentName?: string | null;
  resolvedTerritory?: ResolvedActionTerritory | null;
}): { code: string; name: string } {
  return {
    code: params.resolvedTerritory?.department?.code ?? params.departmentCode?.trim() ?? "",
    name: params.resolvedTerritory?.department?.name ?? params.departmentName?.trim() ?? "",
  };
}

function isParisTerritory(
  resolved: ResolvedActionTerritory | null | undefined,
  departmentCode: string,
): boolean {
  return resolved?.specialTerritory?.code === "FR-PARIS" || departmentCode === "75";
}

function buildTerritoryCode(departmentCode: string, isParis: boolean): string {
  if (isParis) {
    return "FR-75";
  }
  return departmentCode ? `FR-${departmentCode}` : "FR-unknown";
}

function buildAdministrativeAreas(
  countryCode: string | null,
  explicitCountryCode: string | null,
  resolved: ResolvedActionTerritory | null | undefined,
  hasCountryConflict: boolean,
): FormalitiesTerritory["administrativeAreas"] {
  const areas: NonNullable<FormalitiesTerritory["administrativeAreas"]> = [];
  if (countryCode) {
    areas.push({
      source: explicitCountryCode ? "organizer_selected" : "geo.api.gouv.fr",
      type: "country",
      code: countryCode,
      label: countryCode,
      parentCode: null,
    });
  }
  if (countryCode !== "FR" || hasCountryConflict || !resolved) return areas;
  const hierarchy = [
    { type: "region", area: resolved.region, parentCode: "FR" },
    { type: "department", area: resolved.department, parentCode: resolved.region?.code ?? "FR" },
    { type: "commune", area: resolved.commune, parentCode: resolved.department?.code ?? null },
    { type: "epci", area: resolved.epci, parentCode: resolved.commune?.code ?? null },
    { type: "arrondissement", area: resolved.arrondissement, parentCode: resolved.commune?.code ?? null },
  ] as const;
  for (const { type, area, parentCode } of hierarchy) {
    if (area) areas.push({ source: resolved.source, type, code: area.code, label: area.name, parentCode });
  }
  return areas;
}

function resolveFormalitiesCountry(params: {
  actionCountryCode?: string | null;
  resolvedPoint?: boolean;
  resolvedTerritory?: ResolvedActionTerritory | null;
}) {
  const explicitCountryCode = parseCountryCode(params.actionCountryCode);
  const hasExplicitCountryValue = Boolean(params.actionCountryCode?.trim());
  const resolvedCountry = params.resolvedPoint && params.resolvedTerritory?.source === "geo.api.gouv.fr" ? "FR" : null;
  return {
    countryCode: hasExplicitCountryValue ? explicitCountryCode : resolvedCountry,
    explicitCountryCode,
    hasConflict: hasExplicitCountryValue && (!explicitCountryCode || Boolean(resolvedCountry && explicitCountryCode !== resolvedCountry)),
  };
}

function deriveJurisdictionEvidence(
  countryCode: string | null,
  hasCountryConflict: boolean,
  resolvedPoint: boolean | undefined,
  resolved: ResolvedActionTerritory | null | undefined,
): "metropolitan_point" | undefined {
  if (countryCode !== "FR" || hasCountryConflict || !resolvedPoint || resolved?.source !== "geo.api.gouv.fr") return undefined;
  if (!isMetropolitanCommune(resolved.commune?.code) || !isMetropolitanDepartment(resolved.department?.code)) return undefined;
  return "metropolitan_point";
}

function buildFrenchTerritoryParts(
  countryCode: string | null,
  resolved: ResolvedActionTerritory | null | undefined,
  department: { code: string; name: string },
  isParis: boolean,
): Pick<FormalitiesTerritory, "code" | "label" | "commune" | "department" | "region" | "specialTerritory" | "epci" | "arrondissement"> {
  if (countryCode !== "FR") {
    return {
      code: countryCode ?? "unknown",
      label: countryCode ? `${countryCode} — localisation administrative à préciser` : "Territoire à préciser",
      commune: null,
      department: null,
      region: null,
      specialTerritory: null,
      arrondissement: null,
    };
  }
  return {
    code: buildTerritoryCode(department.code, isParis),
    label: buildTerritoryLabel(resolved, department.name, isParis),
    commune: buildCommuneTerritoryPart(resolved),
    department: buildDepartmentTerritoryPart(department.code, department.name),
    region: buildRegionTerritoryPart(resolved),
    specialTerritory: buildSpecialTerritoryPart(resolved, isParis),
    ...(resolved?.epci ? { epci: { code: resolved.epci.code, label: resolved.epci.name } } : {}),
    arrondissement: resolved?.arrondissement ? { code: resolved.arrondissement.code, label: resolved.arrondissement.name } : null,
  };
}

function buildFormalitiesTerritory(params: {
  actionCountryCode?: string | null;
  departmentCode?: string | null;
  departmentName?: string | null;
  resolvedTerritory?: ResolvedActionTerritory | null;
  resolvedPoint?: boolean;
}): FormalitiesTerritory {
  const resolved = params.resolvedTerritory;
  const department = resolveDepartment(params);
  const isParis = isParisTerritory(resolved, department.code);
  const country = resolveFormalitiesCountry({ ...params, resolvedTerritory: resolved });
  const countryCode = country.countryCode;
  const frenchParts = buildFrenchTerritoryParts(countryCode, resolved, department, isParis);
  const administrativeAreas = buildAdministrativeAreas(countryCode, country.explicitCountryCode, resolved, country.hasConflict);

  return {
    countryCode,
    locationStatus: country.hasConflict ? "uncertain" : resolved?.source === "geo.api.gouv.fr"
      ? "administrative_area_resolved"
      : countryCode ? "country_selected" : "unknown",
    ...(administrativeAreas?.length ? { administrativeAreas } : {}),
    ...(deriveJurisdictionEvidence(countryCode, country.hasConflict, params.resolvedPoint, resolved)
      ? { jurisdictionEvidence: "metropolitan_point" as const } : {}),
    ...frenchParts,
  };
}

export function snapshotFormalitiesFacts(
  facts: ActionFormalitiesFacts,
): FormalitiesFactsSnapshot {
  return structuredClone(facts);
}

export function deriveActionFormalitiesFacts(params: {
  actionCountryCode?: string | null;
  departmentCode?: string | null;
  departmentName?: string | null;
  resolvedTerritory?: ResolvedActionTerritory | null;
  resolvedPoint?: boolean;
  placeType?: string | null;
  plannedObjective?: string | null;
}): ActionFormalitiesFacts {
  const objective = params.plannedObjective?.trim().toLowerCase() ?? "";

  return {
    territory: buildFormalitiesTerritory(params),
    publicSpace: "unknown",
    manager: { kind: "unknown", label: null },
    isCleanwalk: ["nettoyage", "collecte_mégots", "action_mixte"].includes(objective),
    isPublicRoadwayActivity: "unknown",
    isOpenToPublicSpace: "unknown",
    isCortegeOrGathering: "unknown",
    isItinerant: "unknown",
    isClaiming: "unknown",
    hasInstallations: "unknown",
    requiresPhysicalOccupation: "unknown",
    localCustomaryUse: "unknown",
    largeCrowdOrComplexInstallations: "unknown",
  };
}
