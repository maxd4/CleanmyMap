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

function restorePreparationDraftField(
  next: FormState & Record<string, unknown>,
  key: string,
  value: unknown,
): boolean {
  if (key === "collectionDeclaration") {
    if (value === null) next.collectionDeclaration = null;
    else if (value && typeof value === "object" && !Array.isArray(value)) {
      const draft = value as Record<string, unknown>;
      if ((draft.mode === "simple" || draft.mode === "detailed") && draft.detailedKg &&
          typeof draft.detailedKg === "object" && typeof draft.remainderKg === "string" &&
          typeof draft.specialKg === "string" && isCollectionRouting(draft.wasteRouting) && isCollectionRouting(draft.buttsRouting)) {
        const masses = draft.detailedKg as Record<string, unknown>;
        next.collectionDeclaration = {
          privatePrice: isPrivatePriceDraft(draft.privatePrice) ? draft.privatePrice : { status: "unknown", euros: "" },
          mode: draft.mode, remainderKg: draft.remainderKg, specialKg: draft.specialKg,
          detailedKg: Object.fromEntries(COLLECTION_MATERIALS.flatMap(([slug]) => typeof masses[slug] === "string" ? [[slug, masses[slug]]] : [])),
          wasteRouting: draft.wasteRouting, buttsRouting: draft.buttsRouting,
        };
      }
    }
    return true;
  }
  if (key === "organizerReferenceStatus") {
    if (value === "referenced" || value === "declared_unreferenced") next.organizerReferenceStatus = value;
    return true;
  }
  if (key === "accessibilityStatus") {
    const normalized = normalizeAccessibilityStatus(value);
    if (normalized) next.accessibilityStatus = normalized;
    return true;
  }
  if (key === "organizationalRelations") {
    next.organizationalRelations = normalizeActionOrganizationalRelations(value, {
      preserveDraftValues: true,
    }) ?? {};
    return true;
  }
  if (key === "organizerTypeDrafts") {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const source = value as Record<string, unknown>;
      next.organizerTypeDrafts = Object.fromEntries(
        ORGANIZER_TYPE_VALUES.flatMap((organizerType) => {
          const candidate = source[organizerType];
          if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
          const draft = candidate as Record<string, unknown>;
          if (
            (draft.organizerId !== null && typeof draft.organizerId !== "string") ||
            typeof draft.organizerName !== "string" ||
            typeof draft.associationName !== "string" ||
            (draft.organizerReferenceStatus !== undefined && draft.organizerReferenceStatus !== null && draft.organizerReferenceStatus !== "referenced" && draft.organizerReferenceStatus !== "declared_unreferenced")
          ) return [];
          return [[organizerType, {
            organizerId: draft.organizerId as string | null,
            organizerName: draft.organizerName.slice(0, 120),
            associationName: draft.associationName.slice(0, 120),
            ...(draft.organizerReferenceStatus === "referenced" || draft.organizerReferenceStatus === "declared_unreferenced" ? { organizerReferenceStatus: draft.organizerReferenceStatus } : {}),
          }]];
        }),
      );
    }
    return true;
  }
  if (key === "suggestedMaterials") {
    const normalized = normalizeSuggestedMaterials(value);
    if (normalized) next.suggestedMaterials = normalized;
    return true;
  }
  if (key === "equipmentInventory") {
    const normalized = normalizeEquipmentInventory(value);
    if (normalized) next.equipmentInventory = normalized;
    return true;
  }
  if (key === "refreshmentsProvided") {
    const normalized = normalizeRefreshmentsProvided(value);
    if (normalized) next.refreshmentsProvided = normalized;
    return true;
  }
  if (key === "preparationChecklist") {
    const normalized = normalizePreparationChecklist(value);
    if (normalized) next.preparationChecklist = normalized;
    return true;
  }
  if (key === "accessMode") {
    if (value === "public" || value === "invite_link" || value === "internal") next.accessMode = value;
    return true;
  }
  if (key === "routePlannerOptions") {
    if (value && typeof value === "object" && !Array.isArray(value)) next.routePlannerOptions = normalizeRouteOptions(value);
    return true;
  }
  if (key === "routePlanningMode") {
    if (isRoutePlanningMode(value)) next.routePlanningMode = value;
    return true;
  }
  if (key === "operationalRoute") {
    next.operationalRoute = normalizeOperationalRoute(value);
    return true;
  }
  if (key === "routeCalibrationContext") {
    next.routeCalibrationContext = isRouteCalibrationContext(value) ? value : null;
    return true;
  }
  if (key === "plannerProof") {
    next.plannerProof = isRoutePlannerProofShape(value) ? value : null;
    return true;
  }
  return false;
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

function isPrivatePriceDraft(value: unknown): value is NonNullable<NonNullable<FormState["collectionDeclaration"]>["privatePrice"]> {
  if (!value || typeof value !== "object") return false;
  const price = value as Record<string, unknown>;
  return ["unknown", "free", "paid"].includes(String(price.status)) && typeof price.euros === "string";
}
