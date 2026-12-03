import {
  EMPTY_ACTION_MEASUREMENT_FIELDS,
  type FormState,
} from "../model";
import type { ActionEditorRecord } from "@/lib/actions/http";
import type { ActionPreparationData, ActionStatus } from "@/lib/actions/types";
import type { ActionPreparationContext } from "@/lib/actions/action-preparation-context";
import type { ActiveRole } from "@/lib/domain-language";
import type { CountryCode } from "@/lib/user-location-preference";
import type { ActionCreationActionBarConfig } from "../../action-creation-action-bar";
import { normalizeParticipantAccounts, parseOrganizerAccounts } from "../payload";
import {
  normalizeAssociationSelectionForPrefill,
} from "@/lib/actions/association-options";
import type { ActionCreationSectionId } from "@/lib/actions/action-creation-sections";
import { normalizeActionEquipmentNeeds, normalizeActionOrganizationalRelations, resolveActionExpectedParticipants } from "@/lib/actions/preparation-contract";

export type SelectOption = {
  value: string;
  label: string;
};

export type ActionBeforeDeclarationFormProps = {
  actorNameOptions: string[];
  defaultActorName: string;
  isAuthenticated: boolean;
  /** Default country hint for address search; it never constrains manual coordinates. */
  countryCode?: CountryCode;
  userMetadata: {
    userId: string;
    activeRole?: ActiveRole;
    handle?: string;
    username?: string;
    displayName?: string;
    email?: string;
  };
  linkedEventId?: string;
  initialActionId?: string | null;
  duplicateFromActionId?: string | null;
  /** Verified organization context for atomic canonical creation; ignored on edits. */
  organizationLink?: { organizationId: string; siteId: string | null; organizationName?: string } | null;
  /** Keep the current host route when this canonical form is embedded in another workspace. */
  preserveCurrentRoute?: boolean;
  initialRecordType?: "action";
  onPassToComplete: (actionId: string) => void | Promise<void>;
  onFormChange?: (form: FormState) => void;
  onActionPersisted?: (actionId: string) => void;
  onFormalitiesReadiness?: (readiness: { known: boolean; blocked: boolean }) => void;
  signInHref?: string;
  signUpHref?: string;
  guidedWorkflow?: boolean;
  guidedReadiness?: "unknown" | "ready" | "blocked";
  preparationContext?: ActionPreparationContext;
  activeSection?: "all" | ActionCreationSectionId;
  onEditDefinition?: (field?: string) => void;
  actionBar?: ActionCreationActionBarConfig;
};

export type PublicationSummaryItem = {
  label: string;
  value: string;
};

type PublicationSummarySource = FormState | ActionEditorRecord;

export type ResumablePreAction = Pick<ActionEditorRecord, "actionPhase" | "status">;

export function isResumablePreAction(action: ResumablePreAction): boolean {
  return (
    action.actionPhase === "pre_action" &&
    (action.status === "pending" || action.status === "approved")
  );
}

export type TerminalPreActionStatus = Extract<ActionStatus, "rejected" | "cancelled">;

function preparationDataFrom(source: PublicationSummarySource): ActionPreparationData {
  if ("preparationData" in source) {
    return source.preparationData ?? {};
  }

  const volunteersExpected = source.volunteersCount.trim() === ""
    ? undefined
    : Number(source.volunteersCount);

  return {
    actionTitle: source.actionTitle,
    shortDescription: source.shortDescription,
    communeZoneLabel: source.communeZoneLabel,
    pointDeRendezVous: source.departureLocationLabel,
    zoneCiblePrevue: source.arrivalLocationLabel,
    actionDate: source.actionDate,
    meetingTime: source.meetingTime,
    departureTime: source.departureTime,
    ...(source.plannedObjective ? { plannedObjective: source.plannedObjective } : {}),
    ...(source.placeType ? { placeType: source.placeType } : {}),
    ...(source.estimatedDifficulty ? { estimatedDifficulty: source.estimatedDifficulty } : {}),
    accessibility: source.accessibility,
    accessibilityStatus: source.accessibilityStatus,
    safetyInstructions: source.safetyInstructions,
    recommendedMaterials: source.recommendedMaterials,
    materialsProvided: source.materialsProvided,
    suggestedMaterials: source.suggestedMaterials,
    equipmentInventory: source.equipmentInventory,
    equipmentNeeds: source.equipmentNeeds,
    refreshmentsProvided: source.refreshmentsProvided,
    preparationChecklist: source.preparationChecklist,
    participantMessage: source.participantMessage,
    logisticsNotes: source.logisticsNotes,
    checklistBeforeDeparture: source.checklistBeforeDeparture,
    ...(typeof volunteersExpected === "number" && Number.isFinite(volunteersExpected)
      ? { volunteersExpected }
      : {}),
    groupJoinEnabled: source.groupJoinEnabled,
    expectedWasteCategories: source.wasteCategories,
    operationalRoute: source.operationalRoute ?? undefined,
    routeCalibrationContext: source.routeCalibrationContext ?? undefined,
  };
}

function textValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function buildPublicationSummary(
  source: PublicationSummarySource,
): PublicationSummaryItem[] {
  const preparation = preparationDataFrom(source);
  const actionDate = "actionDate" in source ? source.actionDate : preparation.actionDate;
  const meetingTime = "meetingTime" in source ? source.meetingTime : preparation.meetingTime;
  const departureTime = "departureTime" in source ? source.departureTime : preparation.departureTime;
  const location = textValue(
    "departureLocationLabel" in source
      ? source.departureLocationLabel
      : preparation.pointDeRendezVous ?? preparation.communeZoneLabel,
    "Lieu non renseigné",
  );
  const title = textValue(preparation.actionTitle, "Titre à renseigner");
  const organizer = textValue(
    "organizerName" in source ? source.organizerName : undefined,
    "Organisateur à renseigner",
  );
  return [
    { label: "Titre", value: title },
    {
      label: "Date / heure",
      value: [actionDate, meetingTime ? `rendez-vous ${meetingTime}` : null, departureTime ? `départ ${departureTime}` : null]
        .filter(Boolean)
        .join(" · ") || "Date et horaires à renseigner",
    },
    { label: "Lieu", value: location },
    { label: "Organisateur", value: organizer },
  ];
}

export function actionWorkflowStateLabel(source: PublicationSummarySource): string {
  if (!("actionPhase" in source)) {
    return "Brouillon";
  }

  if (source.status === "cancelled") return "Action annulée";
  if (source.status === "rejected") return "Pré-action rejetée";
  if (source.actionPhase === "post_action_complete") {
    return source.status === "approved"
      ? "Action finalisée et validée"
      : "Action finalisée, validation en attente";
  }
  if (source.actionPhase === "post_action_draft") {
    return "Formulaire complet en brouillon";
  }
  return source.publishedAt
    ? "Pré-action publiée"
    : "Brouillon de pré-action";
}

export type BeforeActionFieldUpdater = <K extends keyof FormState>(
  key: K,
  value: FormState[K],
) => void;

export const PLANNED_OBJECTIVE_OPTIONS: SelectOption[] = [
  { value: "repérage", label: "Repérage" },
  { value: "nettoyage", label: "Nettoyage" },
  { value: "collecte_mégots", label: "Collecte mégots" },
  { value: "action_mixte", label: "Action mixte" },
  { value: "sensibilisation", label: "Sensibilisation" },
  { value: "autre", label: "Autre" },
];

export const DIFFICULTY_OPTIONS: SelectOption[] = [
  { value: "facile", label: "Facile" },
  { value: "moderee", label: "Modérée" },
  { value: "soutenue", label: "Soutenue" },
];

export function sanitizePreActionForm(form: FormState): FormState {
  const next: FormState = {
    ...form,
    routeStyle: "souple",
    routeAdjustmentMessage: "",
    plannedRouteDescription: form.plannedRouteDescription?.trim() ?? "",
    observedRouteDescription: "",
    notes: "",
    ...EMPTY_ACTION_MEASUREMENT_FIELDS,
    wasteMegotsKg: "",
    wasteMegotsCondition: "propre",
    wastePlastiqueKg: "",
    wasteVerreKg: "",
    wasteMetalKg: "",
    wasteMixteKg: "",
    triQuality: "moyenne",
  };

  next.actionTitle = next.actionTitle.trim();
  next.shortDescription = next.shortDescription.trim();
  next.communeZoneLabel = next.communeZoneLabel.trim();
  next.actionDate = next.actionDate.trim();
  next.meetingTime = next.meetingTime.trim();
  next.departureTime = next.departureTime.trim();
  next.eventStartTime = next.eventStartTime.trim();
  next.eventEndTime = next.eventEndTime.trim();
  next.locationLabel = next.departureLocationLabel.trim() || next.actionTitle;
  next.departureLocationLabel = next.departureLocationLabel.trim();
  next.accessibility = next.accessibility.trim();
  next.accessibilityAlternativeRouteVersionId = next.accessibilityAlternativeRouteVersionId.trim();
  next.safetyInstructions = next.safetyInstructions.trim();
  next.recommendedMaterials = next.recommendedMaterials.trim();
  next.groupJoinEnabled = Boolean(next.groupJoinEnabled);
  next.accessMode = next.accessMode === "invite_link" || next.accessMode === "internal" ? next.accessMode : "public";
  next.organizerAccounts = parseOrganizerAccounts(next.organizerAccounts).join(", ");
  next.participantAccounts = normalizeParticipantAccounts(next.participantAccounts);
  next.volunteersCount = next.volunteersCount.trim();
  next.childrenCount = next.childrenCount.trim();
  next.adultCount = next.adultCount.trim();
  next.retiredCount = next.retiredCount.trim();
  next.actorName = next.actorName.trim();
  const enteredAssociationName = next.associationName.trim();
  const normalizedAssociation = normalizeAssociationSelectionForPrefill(next.associationName);
  next.associationName = normalizedAssociation ?? next.associationName.trim();
  next.organizerName = next.organizerName.trim();
  if (next.organizerType === "spontaneous") {
    next.organizerId = null;
    next.associationName = "Action spontanée";
  }
  if (next.organizerType !== "spontaneous" && !next.organizerName) {
    next.organizerName = enteredAssociationName;
  }
  next.organizerId = next.organizerId?.trim() || null;
  next.durationMinutes = next.durationMinutes.trim();
  const organizationalRelations = normalizeActionOrganizationalRelations(next.organizationalRelations);
  if (organizationalRelations) {
    next.organizationalRelations = organizationalRelations;
    const hasStructureForecast =
      organizationalRelations.primaryExpectedParticipants !== undefined ||
      organizationalRelations.independentExpectedParticipants !== undefined ||
      Boolean(organizationalRelations.coorganizers?.length);
    if (hasStructureForecast) {
      const legacyTotal = /^(0|[1-9]\d*)$/.test(next.volunteersCount) ? Number(next.volunteersCount) : undefined;
      const resolved = resolveActionExpectedParticipants({ legacyTotal, relations: organizationalRelations });
      if (resolved.total !== undefined && resolved.total <= 10000) next.volunteersCount = String(resolved.total);
    }
  }
  next.equipmentNeeds = normalizeActionEquipmentNeeds(next.equipmentNeeds) ?? [];

  return next;
}

const PRE_ACTION_EDITING_TEXT_FIELDS = [
  "actionTitle",
  "shortDescription",
  "communeZoneLabel",
  "actionDate",
  "meetingTime",
  "departureTime",
  "eventStartTime",
  "eventEndTime",
  "locationLabel",
  "departureLocationLabel",
  "accessibility",
  "accessibilityAlternativeRouteVersionId",
  "safetyInstructions",
  "recommendedMaterials",
  "organizerAccounts",
  "volunteersCount",
  "childrenCount",
  "adultCount",
  "retiredCount",
  "actorName",
  "associationName",
  "organizerName",
  "durationMinutes",
  "plannedRouteDescription",
] as const satisfies readonly (keyof FormState)[];

/** Apply business invariants without rewriting text the user is still editing. */
export function sanitizePreActionFormForEditing(form: FormState): FormState {
  const relations = normalizeActionOrganizationalRelations(form.organizationalRelations, {
    preserveDraftValues: true,
  });
  const { organizationalRelations: omittedRelations, ...editingBase } = form;
  void omittedRelations;
  const next = sanitizePreActionForm({ ...editingBase, organizationalRelations: relations ?? {} });
  next.organizationalRelations = relations ?? {};
  for (const field of PRE_ACTION_EDITING_TEXT_FIELDS) {
    next[field] = form[field] as never;
  }
  return next;
}

export function buildPreActionSummaryNote(form: FormState): string | null {
  const chunks = [
    form.actionTitle.trim(),
    form.actionDate.trim(),
    form.departureLocationLabel.trim(),
    form.plannedObjective.trim(),
  ].filter((value) => value.length > 0);
  return chunks.length > 0 ? chunks.join(" · ") : null;
}
