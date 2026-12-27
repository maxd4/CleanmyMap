import { COLLECTION_MATERIALS, type CollectionRouting } from "@/lib/waste/collection-declaration";
import {
  normalizeAccessibilityStatus,
  normalizeEquipmentInventory,
  normalizePreparationChecklist,
  normalizeRefreshmentsProvided,
  normalizeSuggestedMaterials,
  normalizeActionOrganizationalRelations,
} from "@/lib/actions/preparation-contract";
import type { FormState } from "./types";
import { ORGANIZER_TYPE_VALUES } from "@/lib/actions/organizer-type";
import {
  ACTION_WASTE_CHARACTERIZATION_SLUGS,
  isActionWasteCharacterizationSlug,
} from "@/lib/waste";
import { normalizeRouteOptions } from "@/components/sections/rubriques/route/route-draft-storage";
import { isRoutePlanningMode } from "@/lib/route/route-planner-snapshot-validation";
import { normalizeOperationalRoute } from "@/lib/route/route-operational";
import { isRouteCalibrationContext } from "@/lib/route/route-calibration-validation";
import { isRoutePlannerProofShape } from "@/lib/route/route-planner-proof-contract";

function restoreCollectionDeclaration(next: FormState & Record<string, unknown>, value: unknown): void {
  if (value === null) {
    next.collectionDeclaration = null;
    return;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const draft = value as Record<string, unknown>;
  const validMode = draft.mode === "simple" || draft.mode === "detailed";
  const validDraft = validMode && draft.detailedKg && typeof draft.detailedKg === "object" &&
    typeof draft.remainderKg === "string" && typeof draft.specialKg === "string" &&
    isCollectionRouting(draft.wasteRouting) && isCollectionRouting(draft.buttsRouting);
  if (!validDraft) return;
  const masses = draft.detailedKg as Record<string, unknown>;
  next.collectionDeclaration = {
    privatePrice: { status: "unknown", euros: "" },
    mode: draft.mode as "simple" | "detailed", remainderKg: draft.remainderKg as string, specialKg: draft.specialKg as string,
    detailedKg: Object.fromEntries(COLLECTION_MATERIALS.flatMap(([slug]) => typeof masses[slug] === "string" ? [[slug, masses[slug]]] : [])),
    wasteRouting: draft.wasteRouting as CollectionRouting, buttsRouting: draft.buttsRouting as CollectionRouting,
  };
}

function restoreOrganizerTypeDrafts(next: FormState & Record<string, unknown>, value: unknown): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const source = value as Record<string, unknown>;
  next.organizerTypeDrafts = Object.fromEntries(ORGANIZER_TYPE_VALUES.flatMap((organizerType) => {
    const candidate = source[organizerType];
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const draft = candidate as Record<string, unknown>;
    const validOrganizer = (draft.organizerId === null || typeof draft.organizerId === "string") &&
      typeof draft.organizerName === "string" && typeof draft.associationName === "string";
    const validReference = draft.organizerReferenceStatus === undefined || draft.organizerReferenceStatus === null ||
      draft.organizerReferenceStatus === "referenced" || draft.organizerReferenceStatus === "declared_unreferenced";
    if (!validOrganizer || !validReference) return [];
    return [[organizerType, {
      organizerId: draft.organizerId as string | null,
      organizerName: (draft.organizerName as string).slice(0, 120),
      associationName: (draft.associationName as string).slice(0, 120),
      ...(draft.organizerReferenceStatus === "referenced" || draft.organizerReferenceStatus === "declared_unreferenced" ? { organizerReferenceStatus: draft.organizerReferenceStatus } : {}),
    }]];
  }));
}

function restoreDraftIdentityField(next: FormState & Record<string, unknown>, key: string, value: unknown): boolean {
  switch (key) {
    case "collectionDeclaration": restoreCollectionDeclaration(next, value); return true;
    case "organizerReferenceStatus":
      if (value === "referenced" || value === "declared_unreferenced") next.organizerReferenceStatus = value;
      return true;
    case "accessibilityStatus": {
      const normalized = normalizeAccessibilityStatus(value);
      if (normalized) next.accessibilityStatus = normalized;
      return true;
    }
    case "organizationalRelations":
      next.organizationalRelations = normalizeActionOrganizationalRelations(value, { preserveDraftValues: true }) ?? {};
      return true;
    case "organizerTypeDrafts": restoreOrganizerTypeDrafts(next, value); return true;
    default: return false;
  }
}

function restoreDraftMaterialField(next: FormState & Record<string, unknown>, key: string, value: unknown): boolean {
  switch (key) {
    case "suggestedMaterials": {
      const normalized = normalizeSuggestedMaterials(value);
      if (normalized) next.suggestedMaterials = normalized;
      return true;
    }
    case "equipmentInventory": {
      const normalized = normalizeEquipmentInventory(value);
      if (normalized) next.equipmentInventory = normalized;
      return true;
    }
    case "refreshmentsProvided": {
      const normalized = normalizeRefreshmentsProvided(value);
      if (normalized) next.refreshmentsProvided = normalized;
      return true;
    }
    case "preparationChecklist": {
      const normalized = normalizePreparationChecklist(value);
      if (normalized) next.preparationChecklist = normalized;
      return true;
    }
    case "accessMode":
      if (value === "public" || value === "invite_link" || value === "internal") next.accessMode = value;
      return true;
    default: return false;
  }
}

function restoreDraftRouteField(next: FormState & Record<string, unknown>, key: string, value: unknown): boolean {
  switch (key) {
    case "routePlannerOptions":
      if (value && typeof value === "object" && !Array.isArray(value)) next.routePlannerOptions = normalizeRouteOptions(value);
      return true;
    case "routePlanningMode":
      if (isRoutePlanningMode(value)) next.routePlanningMode = value;
      return true;
    case "operationalRoute": next.operationalRoute = normalizeOperationalRoute(value); return true;
    case "routeCalibrationContext": next.routeCalibrationContext = isRouteCalibrationContext(value) ? value : null; return true;
    case "plannerProof": next.plannerProof = isRoutePlannerProofShape(value) ? value : null; return true;
    default: return false;
  }
}

function restorePreparationDraftField(next: FormState & Record<string, unknown>, key: string, value: unknown): boolean {
  return restoreDraftIdentityField(next, key, value) ||
    restoreDraftMaterialField(next, key, value) ||
    restoreDraftRouteField(next, key, value);
}

export function restoreDraftFields(
  next: FormState & Record<string, unknown>,
  parsed: Record<string, unknown>,
  keys: readonly string[],
): void {
  // Drafts created before version 1 retain their original scalar measurements.
  if (!Object.prototype.hasOwnProperty.call(parsed, "collectionDeclaration")) next.collectionDeclaration = null;
  for (const key of keys) {
    const value = parsed[key];
    if (restorePreparationDraftField(next, key, value)) continue;
    if (key === "participantAccounts") {
      if (Array.isArray(value) && value.every((token) => typeof token === "string")) {
        next.participantAccounts = value;
      }
      continue;
    }
    if (key === "groupJoinEnabled" || key === "routeTargetDistanceKmManuallySet") {
      if (typeof value === "boolean") next[key] = value;
      continue;
    }
    if (key === "cigaretteButtsLots") {
      const historicalLotIds = new Set(
        (next.cigaretteButtsLots ?? [])
          .filter((lot) => lot.historical)
          .map((lot) => lot.id),
      );
      if (
        value === null ||
        (Array.isArray(value) && value.every((lot) => {
          if (!lot || typeof lot !== "object") return false;
          const candidate = lot as Record<string, unknown>;
          return (
            typeof candidate.id === "string" &&
            (candidate.source === "count" || candidate.source === "mass_kg" || candidate.source === "volume_l") &&
            typeof candidate.value === "string" &&
            (candidate.condition === "propre" ||
              candidate.condition === "humide" ||
              candidate.condition === "mouille") &&
            (candidate.historical === undefined || typeof candidate.historical === "boolean")
          );
        }))
      ) {
        next.cigaretteButtsLots = Array.isArray(value)
          ? value.map((lot) => {
              const candidate = lot as Record<string, unknown>;
              const id = candidate.id as string;
              return {
                ...(candidate as unknown as NonNullable<FormState["cigaretteButtsLots"]>[number]),
                ...(candidate.historical === true || historicalLotIds.has(id)
                  ? { historical: true }
                  : {}),
              };
            })
          : null;
      }
      continue;
    }
    if (key === "wasteCharacterizationKg") {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const source = value as Record<string, unknown>;
        next.wasteCharacterizationKg = Object.fromEntries(
          ACTION_WASTE_CHARACTERIZATION_SLUGS.flatMap((slug) => {
            const candidate = source[slug];
            return isActionWasteCharacterizationSlug(slug) && typeof candidate === "string"
              ? [[slug, candidate]]
              : [];
          }),
        ) as FormState["wasteCharacterizationKg"];
      }
      continue;
    }
    if (typeof value === "string") next[key] = value;
  }
}

function isCollectionRouting(value: unknown): value is CollectionRouting {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return ["unknown", "not_planned", "planned", "declared", "verified"].includes(String(r.status)) &&
    ["unknown", "other", "provider"].includes(String(r.destination)) &&
    (r.destinationName === null || typeof r.destinationName === "string");
}
