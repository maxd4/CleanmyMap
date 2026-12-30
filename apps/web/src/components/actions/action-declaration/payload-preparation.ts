import type { ActionPreparationData } from "../../../lib/actions/types";
import { resolveFinalActionGeometry } from "../../../lib/actions/geometry/final-geometry";
import { resolveActionRouteTopology } from "../../../lib/actions/route-topology";
import { resolveRouteTargetDistance } from "../../../lib/actions/route-target-distance";
import type { FinalActionGeometry } from "../../../lib/actions/geometry/final-geometry";
import type { FormState } from "./model";
import {
  buildVolunteerParticipationFromForm,
} from "./payload-measurements";
import { toOptionalNumber } from "./payload-numbers";
import { normalizeVolunteerParticipation } from "../../../lib/actions/volunteer-participation";
import {
  buildPreparationGuidanceFields,
  stripHistoricalDerivedGuidance,
} from "./payload-preparation-guidance";
import {
  normalizeAccessibilityStatus,
  normalizeEquipmentInventory,
  normalizeActionEquipmentNeeds,
  normalizePreparationChecklist,
  normalizeRefreshmentsProvided,
  normalizeSuggestedMaterials,
  normalizeActionOrganizationalRelationsForFrame,
  normalizeActionOrganizationalRelations,
} from "../../../lib/actions/preparation-contract";
import { normalizeActionInterventionMode } from "@/lib/actions/intervention-mode";
import { normalizeActionFieldRoleCodes } from "@/lib/actions/field-roles";
import type { DeclarationMode } from "./types";
import { parseOrganizerAccounts } from "./payload-identity";

function buildPreparationRouteFields(
  form: FormState,
  routeTopology: ReturnType<typeof resolveActionRouteTopology>,
  finalGeometry: FinalActionGeometry | null,
  resolvedTarget: ReturnType<typeof resolveRouteTargetDistance>,
) {
  const interventionMode = normalizeActionInterventionMode(form.interventionMode);
  if (interventionMode?.mode === "fixed_area") {
    return {
      interventionMode,
      ...(form.geometryMethod ? { geometryMethod: form.geometryMethod } : {}),
      ...buildPreparationLocationFields(form, routeTopology, false),
    };
  }
  return {
    ...(interventionMode ? { interventionMode } : {}),
    ...buildPreparationLocationFields(form, routeTopology, true),
    ...buildPreparationDistanceFields(form, resolvedTarget),
    ...buildPreparationGeometryFields(form, routeTopology, finalGeometry),
    routeCalibrationContext: form.routeCalibrationContext ?? undefined,
    // Keep the planned operational copy even when a GPX/GPS/manual geometry
    // is selected. Planned loops remain distinct from observed geometry.
    operationalRoute: form.operationalRoute ?? finalGeometry?.operationalRoute ?? undefined,
  };
}

function buildPreparationLocationFields(
  form: FormState,
  routeTopology: ReturnType<typeof resolveActionRouteTopology>,
  includesRoute: boolean,
) {
  return {
    ...(includesRoute ? { zoneCiblePrevue:
      form.recordType !== "action"
        ? form.arrivalLocationLabel.trim() || undefined
        : routeTopology === "point_to_point"
          ? form.arrivalLocationLabel.trim() || undefined
          : undefined } : {}),
    ...(includesRoute ? { routeTopology } : {}),
    ...(form.geometryMethod ? { geometryMethod: form.geometryMethod } : {}),
    actionDate: form.actionDate.trim() || undefined,
    meetingTime: form.meetingTime.trim() || undefined,
    departureTime: form.departureTime.trim() || undefined,
    durationMinutesDeclared: form.durationMinutes.trim() !== "",
    declaredTotalDistanceMeters: toOptionalNumber(form.declaredTotalDistanceMeters),
    declaredStepCount: toOptionalNumber(form.declaredStepCount),
    declaredActivitySummarySource:
      form.durationMinutes.trim() || form.declaredTotalDistanceMeters.trim() || form.declaredStepCount.trim()
        ? form.declaredActivitySummarySource
        : undefined,
  };
}

function buildPreparationDistanceFields(
  form: FormState,
  resolvedTarget: ReturnType<typeof resolveRouteTargetDistance>,
) {
  return {
    routeTargetDistanceKm: resolvedTarget.distanceKm,
    routeTargetDistanceSource: resolvedTarget.source,
    ...(resolvedTarget.source === "derived"
      ? { routeTargetDistancePolicyVersion: resolvedTarget.policyVersion }
      : {}),
    midRouteCoordinates: form.midRouteCoordinates ?? undefined,
  };
}

function buildPreparationGeometryFields(
  form: FormState,
  routeTopology: ReturnType<typeof resolveActionRouteTopology>,
  finalGeometry: FinalActionGeometry | null,
) {
  return {
    arrivalCoordinates:
      form.recordType === "action" && routeTopology === "point_to_point"
        ? form.arrivalCoordinates ?? undefined
        : undefined,
    plannedRouteGpx: form.plannedRouteGpx ?? (form.gpxImport?.intent === "planned" ? form.gpxImport : undefined),
    routeObservedDistanceKm:
      finalGeometry?.source === "gpx_import" && form.gpxImport?.intent === "observed"
        ? form.gpxImport.observedDistanceKm
        : undefined,
    gpxImport:
      finalGeometry?.source === "gpx_import" && form.gpxImport?.intent === "observed"
        ? form.gpxImport
        : undefined,
  };
}

function buildPreparationParticipationFields(
  form: FormState,
  volunteerParticipationInput: ReturnType<typeof buildVolunteerParticipationFromForm>,
  volunteerParticipation: ReturnType<typeof normalizeVolunteerParticipation>,
  declarationMode: DeclarationMode,
) {
  return {
    volunteersExpected:
      declarationMode === "complete"
        ? volunteerParticipation.participantsCount ?? undefined
        : toOptionalNumber(form.volunteersCount) ??
          volunteerParticipation.participantsCount ??
          undefined,
    volunteerParticipation:
      volunteerParticipationInput as ActionPreparationData["volunteerParticipation"],
    actionContextSelection: form.actionContext || null,
    schoolContextConfirmed: form.schoolContextConfirmed,
    groupJoinEnabled: form.groupJoinEnabled,
    expectedWasteCategories:
      form.wasteCategories && form.wasteCategories.length > 0
        ? [...form.wasteCategories]
        : undefined,
  };
}

function buildFieldRoleIntentions(
  form: FormState,
): ActionPreparationData["fieldRoleIntentions"] {
  const selectedOrganizerIds = new Set(parseOrganizerAccounts(form.organizerAccounts));
  const intentions = Object.entries(form.fieldRoleSelections)
    .filter(([userId]) => selectedOrganizerIds.has(userId))
    .map(([userId, roleCodes]) => ({
      userId,
      roleCodes: normalizeActionFieldRoleCodes(roleCodes),
      status: "pending" as const,
    }))
    .filter(({ roleCodes }) => roleCodes.length > 0)
    .slice(0, 20);
  return intentions.length > 0 ? intentions : undefined;
}

function buildPreparationContentFields(
  form: FormState,
) {
  const legacyVolunteerCount = /^(0|[1-9]\d*)$/.test(form.volunteersCount) ? Number(form.volunteersCount) : undefined;
  const organizationalRelations = normalizeActionOrganizationalRelationsForFrame(form.organizerType || null, form.organizationalRelations, legacyVolunteerCount);
  return {
    ...buildPreparationIdentityFields(form),
    ...buildPreparationAccessibilityFields(form),
    ...buildPreparationMaterialsFields(form),
    ...buildPreparationCoordinationFields(form),
    organizationalRelations,
  };
}

function buildPreparationIdentityFields(form: FormState) {
  return {
    plogging: form.plogging,
    ...(form.organizerReferenceStatus ? { organizerReferenceStatus: form.organizerReferenceStatus } : {}),
    actionTitle: form.actionTitle.trim() || undefined,
    shortDescription: form.shortDescription.trim() || undefined,
    plannedRouteDescription: form.plannedRouteDescription?.trim() || undefined,
    observedRouteDescription: form.observedRouteDescription?.trim() || undefined,
    routeReferenceImageMediaId: form.routeReferenceImageMediaId ?? null,
    communeZoneLabel: form.communeZoneLabel.trim() || undefined,
    ...(form.actionCountryCode ? { actionCountryCode: form.actionCountryCode } : {}),
    pointDeRendezVous: form.departureLocationLabel.trim() || undefined,
    midRouteLocationLabel: form.midRouteLocationLabel?.trim() || undefined,
    ...(form.plannedObjective ? { plannedObjective: form.plannedObjective } : {}),
    ...(form.placeType ? { placeType: form.placeType } : {}),
    ...(form.estimatedDifficulty ? { estimatedDifficulty: form.estimatedDifficulty } : {}),
    ...buildPreparationGuidanceFields(form),
  };
}

function buildPreparationAccessibilityFields(form: FormState) {
  return {
    accessibilityStatus: form.accessibilityStatus,
    accessibilityPausePlan: form.accessibilityPausePlan.trim() || undefined,
    accessibilityEarlyDeparturePlan: form.accessibilityEarlyDeparturePlan.trim() || undefined,
    accessibilityAlternativeMissions: form.accessibilityAlternativeMissionsText.split(/\r?\n/).map((mission) => mission.trim()).filter(Boolean).slice(0, 8),
    accessibilityConditionsSource: form.accessibilityConditionsSource.trim() || undefined,
    accessibilityConditionsVerifiedAt: form.accessibilityConditionsVerifiedAt || undefined,
    ...(form.accessibilityAlternativeRouteVersionId
      ? { accessibilityAlternativeRouteVersionId: form.accessibilityAlternativeRouteVersionId }
      : {}),
  };
}

function buildPreparationMaterialsFields(form: FormState) {
  const equipmentInventory = normalizeEquipmentInventory(form.equipmentInventory);
  const refreshmentsProvided = normalizeRefreshmentsProvided(form.refreshmentsProvided);
  return {
    formalitiesContext: form.formalitiesContext ?? undefined,
    formalitiesSupportNeeds: form.formalitiesSupportNeeds,
    materialsProvided: form.materialsProvided.trim() || undefined,
    suggestedMaterials: form.suggestedMaterials.length > 0 ? [...form.suggestedMaterials] : undefined,
    ...(equipmentInventory ? { equipmentInventory } : {}),
    equipmentNeeds: normalizeActionEquipmentNeeds(form.equipmentNeeds) ?? [],
    ...(refreshmentsProvided ? { refreshmentsProvided } : {}),
  };
}

function buildPreparationCoordinationFields(form: FormState) {
  return {
    participantMessage: form.participantMessage.trim() || undefined,
    fieldRoleIntentions: buildFieldRoleIntentions(form),
    logisticsNotes: form.logisticsNotes.trim() || undefined,
    preparationChecklist:
      form.preparationChecklist.length > 0 ? [...form.preparationChecklist] : undefined,
    checklistBeforeDeparture: form.checklistBeforeDeparture.trim() || undefined,
  };
}

function resolvePreparationContext(
  form: FormState,
  finalGeometry: FinalActionGeometry | null,
) {
  const routeTopology = resolveActionRouteTopology({
    topology: form.routeTopology,
    arrivalLocationLabel: form.arrivalLocationLabel,
    recordType: form.recordType,
  });
  // Preparation retains its own category-based forecast contract. The declared
  // present total only governs the final participation payload.
  const volunteerParticipationInput = buildVolunteerParticipationFromForm(form);
  const volunteerParticipation = normalizeVolunteerParticipation(volunteerParticipationInput);
  const targetSource: "derived" | "manual" = form.routeTargetDistanceKmManuallySet ? "manual" : "derived";
  const resolvedTarget = resolveRouteTargetDistance({
    durationMinutes: form.durationMinutes,
    routeTargetDistanceKm: form.routeTargetDistanceKm,
    routeTargetDistanceSource: targetSource,
  });
  return {
    routeTopology,
    volunteerParticipationInput,
    volunteerParticipation,
    resolvedTarget,
    finalGeometry,
  };
}

export function buildPreparationDataFromForm(
  form: FormState,
  finalGeometry: FinalActionGeometry | null = resolveFinalActionGeometry({
    geometryMethod: form.geometryMethod,
    gpxImport: form.gpxImport,
    operationalRoute: form.operationalRoute,
  }),
  declarationMode: DeclarationMode = "quick",
): ActionPreparationData {
  const context = resolvePreparationContext(form, finalGeometry);
  return {
    ...buildPreparationContentFields(form),
    ...buildPreparationRouteFields(
      form,
      context.routeTopology,
      context.finalGeometry,
      context.resolvedTarget,
    ),
    ...buildPreparationParticipationFields(
      form,
      context.volunteerParticipationInput,
      context.volunteerParticipation,
      declarationMode,
    ),
  };
}

function buildHydratedLocationFields(
  form: FormState,
  preparationData: ActionPreparationData,
  routeTopology: ReturnType<typeof resolveActionRouteTopology>,
) {
  return {
    organizerReferenceStatus: preparationData.organizerReferenceStatus ?? form.organizerReferenceStatus,
    actionCountryCode: preparationData.actionCountryCode ?? form.actionCountryCode,
    actionTitle: preparationData.actionTitle ?? form.actionTitle,
    shortDescription: preparationData.shortDescription ?? form.shortDescription,
    communeZoneLabel: preparationData.communeZoneLabel ?? form.communeZoneLabel,
    departureLocationLabel: preparationData.pointDeRendezVous ?? form.departureLocationLabel,
    midRouteLocationLabel: preparationData.midRouteLocationLabel ?? form.midRouteLocationLabel,
    arrivalLocationLabel:
      form.recordType === "action" && routeTopology === "loop"
        ? ""
        : preparationData.zoneCiblePrevue ?? form.arrivalLocationLabel,
    routeTopology,
  };
}

function buildHydratedTimingFields(
  form: FormState,
  preparationData: ActionPreparationData,
  resolvedTarget: ReturnType<typeof resolveRouteTargetDistance>,
) {
  return {
    actionDate: form.actionDate.trim() || preparationData.actionDate || "",
    meetingTime: form.meetingTime.trim() || preparationData.meetingTime || "",
    departureTime: form.departureTime.trim() || preparationData.departureTime || "",
    durationMinutes:
      preparationData.durationMinutesDeclared === false
        ? ""
        : form.durationMinutes.trim() ||
          (typeof preparationData.estimatedDurationMinutes === "number"
            ? String(preparationData.estimatedDurationMinutes)
            : ""),
    declaredTotalDistanceMeters:
      typeof preparationData.declaredTotalDistanceMeters === "number"
        ? String(preparationData.declaredTotalDistanceMeters)
        : "",
    declaredStepCount:
      typeof preparationData.declaredStepCount === "number"
        ? String(preparationData.declaredStepCount)
        : "",
    declaredActivitySummarySource:
      preparationData.declaredActivitySummarySource ?? "unknown",
    routeTargetDistanceKm: String(resolvedTarget.distanceKm),
    routeTargetDistanceKmManuallySet: resolvedTarget.source === "manual",
  };
}

function buildHydratedDescriptionFields(
  form: FormState,
  preparationData: ActionPreparationData,
) {
  return {
    plannedObjective: preparationData.plannedObjective ?? form.plannedObjective,
    placeType: preparationData.placeType ?? form.placeType,
    estimatedDifficulty: preparationData.estimatedDifficulty ?? form.estimatedDifficulty,
    ...buildHydratedAccessibilityFields(form, preparationData),
    ...buildHydratedMaterialFields(form, preparationData),
    ...buildHydratedCoordinationFields(form, preparationData),
  };
}

function buildHydratedAccessibilityFields(form: FormState, preparationData: ActionPreparationData) {
  return {
    accessibility: preparationData.accessibility ?? form.accessibility,
    accessibilityStatus:
      normalizeAccessibilityStatus(preparationData.accessibilityStatus) ?? form.accessibilityStatus,
    accessibilityAlternativeRouteVersionId:
      typeof preparationData.accessibilityAlternativeRouteVersionId === "string"
        ? preparationData.accessibilityAlternativeRouteVersionId
        : "",
    accessibilityPausePlan: preparationData.accessibilityPausePlan ?? "",
    accessibilityEarlyDeparturePlan: preparationData.accessibilityEarlyDeparturePlan ?? "",
    accessibilityAlternativeMissionsText: preparationData.accessibilityAlternativeMissions?.join("\n") ?? "",
    accessibilityConditionsSource: preparationData.accessibilityConditionsSource ?? "",
    accessibilityConditionsVerifiedAt: preparationData.accessibilityConditionsVerifiedAt ?? "",
    accessibilityRouteVersionOptions: (preparationData.routeVersioning?.history ?? []).map((version) => ({
      versionId: version.versionId,
      label: `Version du ${new Date(version.appliedAt).toLocaleDateString("fr-FR")}`,
    })),
    formalitiesContext: preparationData.formalitiesContext ?? form.formalitiesContext,
    formalitiesSupportNeeds: preparationData.formalitiesSupportNeeds ?? [],
  };
}

function buildHydratedMaterialFields(form: FormState, preparationData: ActionPreparationData) {
  return {
    safetyInstructions:
      stripHistoricalDerivedGuidance(
        preparationData.safetyInstructions,
        "safetyInstructions",
      ) ?? form.safetyInstructions,
    recommendedMaterials:
      stripHistoricalDerivedGuidance(
        preparationData.recommendedMaterials,
        "recommendedMaterials",
      ) ?? form.recommendedMaterials,
    materialsProvided: preparationData.materialsProvided ?? form.materialsProvided,
    suggestedMaterials:
      normalizeSuggestedMaterials(preparationData.suggestedMaterials) ?? form.suggestedMaterials,
    equipmentInventory:
      normalizeEquipmentInventory(preparationData.equipmentInventory) ?? form.equipmentInventory,
    equipmentNeeds: normalizeActionEquipmentNeeds(preparationData.equipmentNeeds) ?? form.equipmentNeeds,
    refreshmentsProvided:
      normalizeRefreshmentsProvided(preparationData.refreshmentsProvided) ?? form.refreshmentsProvided,
  };
}

function buildHydratedCoordinationFields(form: FormState, preparationData: ActionPreparationData) {
  return {
    participantMessage: preparationData.participantMessage ?? form.participantMessage,
    logisticsNotes: preparationData.logisticsNotes ?? form.logisticsNotes,
    preparationChecklist:
      normalizePreparationChecklist(preparationData.preparationChecklist) ?? form.preparationChecklist,
    checklistBeforeDeparture: preparationData.checklistBeforeDeparture ?? form.checklistBeforeDeparture,
    organizationalRelations: normalizeActionOrganizationalRelations(preparationData.organizationalRelations) ?? {},
  };
}

function buildHydratedParticipationFields(
  form: FormState,
  preparationData: ActionPreparationData,
) {
  const participation = preparationData.volunteerParticipation;
  const fieldRoleSelections = Object.fromEntries(
    (preparationData.fieldRoleIntentions ?? []).map((intention) => [
      intention.userId,
      normalizeActionFieldRoleCodes(intention.roleCodes),
    ]),
  );
  return {
    volunteersCount:
      typeof preparationData.volunteersExpected === "number"
        ? String(preparationData.volunteersExpected)
        : form.volunteersCount,
    childrenCount:
      participation?.childrenCount !== null && participation?.childrenCount !== undefined
        ? String(participation.childrenCount)
        : form.childrenCount,
    adultCount:
      participation?.adultCount !== null && participation?.adultCount !== undefined
        ? String(participation.adultCount)
        : form.adultCount,
    retiredCount:
      participation?.retiredCount !== null && participation?.retiredCount !== undefined
        ? String(participation.retiredCount)
        : form.retiredCount,
    groupJoinEnabled:
      typeof preparationData.groupJoinEnabled === "boolean"
        ? preparationData.groupJoinEnabled
        : form.groupJoinEnabled,
    wasteCategories: preparationData.expectedWasteCategories ?? form.wasteCategories,
    actionContext:
      preparationData.actionContextSelection === null ||
      preparationData.actionContextSelection === undefined
        ? form.actionContext
        : preparationData.actionContextSelection,
    schoolContextConfirmed:
      typeof preparationData.schoolContextConfirmed === "boolean"
        ? preparationData.schoolContextConfirmed
        : form.schoolContextConfirmed,
    fieldRoleSelections,
  };
}

function buildHydratedRoutingFields(
  form: FormState,
  preparationData: ActionPreparationData,
  routeTopology: ReturnType<typeof resolveActionRouteTopology>,
  resolvedTarget: ReturnType<typeof resolveRouteTargetDistance>,
) {
  const storedInterventionMode = normalizeActionInterventionMode(preparationData.interventionMode);
  const hasLegacyPlannerRoute = Boolean(preparationData.operationalRoute || preparationData.routeCalibrationContext);
  return {
    interventionMode: storedInterventionMode ?? (hasLegacyPlannerRoute ? null : form.interventionMode),
    ...buildHydratedLocationFields(form, preparationData, routeTopology),
    ...buildHydratedTimingFields(form, preparationData, resolvedTarget),
    ...buildHydratedGeometryFields(form, preparationData),
    operationalRoute: preparationData.operationalRoute ?? form.operationalRoute,
    routeCalibrationContext: preparationData.routeCalibrationContext ?? form.routeCalibrationContext,
  };
}

function buildHydratedGeometryFields(form: FormState, preparationData: ActionPreparationData) {
  const importedPlan = preparationData.gpxImport?.intent === "planned" || preparationData.gpxImport?.provenance === "planned"
    ? preparationData.gpxImport
    : form.plannedRouteGpx;
  return {
    midRouteCoordinates: preparationData.midRouteCoordinates ?? form.midRouteCoordinates,
    arrivalCoordinates: preparationData.arrivalCoordinates ?? form.arrivalCoordinates,
    gpxImport: preparationData.gpxImport ?? form.gpxImport,
    plannedRouteGpx: preparationData.plannedRouteGpx ?? importedPlan,
    plannedRouteDescription: preparationData.plannedRouteDescription ?? form.plannedRouteDescription,
    observedRouteDescription: preparationData.observedRouteDescription ?? form.observedRouteDescription,
    routeReferenceImageMediaId: preparationData.routeReferenceImageMediaId === undefined
      ? form.routeReferenceImageMediaId
      : preparationData.routeReferenceImageMediaId,
  };
}

export function applyPreparationDataToForm(
  form: FormState,
  preparationData: ActionPreparationData | null | undefined,
): FormState {
  if (!preparationData) return form;

  const routeTopology = resolveActionRouteTopology({
    topology: preparationData.routeTopology,
    arrivalLocationLabel: preparationData.zoneCiblePrevue ?? form.arrivalLocationLabel,
    recordType: form.recordType,
  });

  const resolvedTarget = resolveRouteTargetDistance({
    durationMinutes: form.durationMinutes.trim() || preparationData.estimatedDurationMinutes,
    durationMinutesDeclared: preparationData.durationMinutesDeclared,
    routeTargetDistanceKm: preparationData.routeTargetDistanceKm,
    routeTargetDistanceSource: preparationData.routeTargetDistanceSource,
  });
  return {
    ...form,
    plogging: preparationData.plogging === true,
    ...buildHydratedRoutingFields(form, preparationData, routeTopology, resolvedTarget),
    ...buildHydratedDescriptionFields(form, preparationData),
    ...buildHydratedParticipationFields(form, preparationData),
  };
}
