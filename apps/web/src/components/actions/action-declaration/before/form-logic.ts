import { buildCreateActionPayload } from "../payload";
import type { FormState } from "../model";
import type { ActionPhotoAsset, ActionVisionEstimate, CreateActionPayload } from "@/lib/actions/types";
import { ACTION_DURATION_MAX_MINUTES, getTimeContractValidationIssues } from "@/lib/actions/time-contract";
import type { ActionBeforeDeclarationFormProps } from "./model";
import { toOptionalNumber } from "../payload-numbers";
import { normalizeActionInterventionMode } from "@/lib/actions/intervention-mode";
import { resolveActionExpectedParticipants } from "@/lib/actions/preparation-contract";

export type BeforeValidationField =
  | "actionTitle"
  | "actionDate"
  | "associationName"
  | "organizerType"
  | "departureLocationLabel"
  | "arrivalLocationLabel"
  | "meetingTime"
  | "departureTime"
  | "durationMinutes"
  | "eventStartTime"
  | "eventEndTime"
  | "volunteersCount";

export type BeforeValidationIssue = {
  field: BeforeValidationField;
  message: string;
};

export function validateBeforeActionForm(form: FormState): BeforeValidationIssue[] {
  const issues: BeforeValidationIssue[] = [];
  if (!form.actionTitle.trim()) issues.push({ field: "actionTitle", message: "Indiquez un titre pour enregistrer le pré-formulaire." });
  if (!form.actionDate.trim()) issues.push({ field: "actionDate", message: "Indiquez la date prévue avant d'enregistrer le pré-formulaire." });
  if (!form.associationName.trim()) issues.push({ field: "associationName", message: "Sélectionnez une structure ou un cadre d'engagement." });
  if (!form.organizerType) issues.push({ field: "organizerType", message: "Sélectionnez un type de structure avant d'enregistrer le pré-formulaire." });
  if (!form.departureLocationLabel.trim()) issues.push({ field: "departureLocationLabel", message: "Indiquez le point de rendez-vous avant d'enregistrer." });
  const isMultiZone = normalizeActionInterventionMode(form.interventionMode)?.mode === "multi_zone";
  if (!isMultiZone && form.recordType === "action" && form.routeTopology === "point_to_point" && !form.arrivalLocationLabel.trim()) {
    issues.push({ field: "arrivalLocationLabel", message: "Indiquez l'arrivée pour un parcours départ → arrivée." });
  }
  const durationInput = form.durationMinutes.trim();
  const duration = toOptionalNumber(durationInput);
  if (
    durationInput &&
    (duration === undefined || !Number.isInteger(duration) || duration < 0 || duration > ACTION_DURATION_MAX_MINUTES)
  ) {
    issues.push({
      field: "durationMinutes",
      message: "La durée estimée doit être comprise entre 0 et 24 heures.",
    });
  }
  const timeIssues = getTimeContractValidationIssues({
    actionDurationMinutes: duration,
    startTime: form.eventStartTime,
    endTime: form.eventEndTime,
    meetingTime: form.meetingTime,
    departureTime: form.departureTime,
  });
  for (const issue of timeIssues) {
    issues.push({ field: issue.field, message: issue.message });
  }

  const volunteerForecast = validateVolunteerForecastForm(form);
  issues.push(...volunteerForecast);
  return issues;
}

function parseVolunteerCount(value: string): number | undefined {
  const parsed = toOptionalNumber(value);
  return parsed !== undefined && Number.isInteger(parsed) && parsed >= 0 && parsed <= 10000
    ? parsed
    : undefined;
}

function validateVolunteerForecastForm(form: FormState): BeforeValidationIssue[] {
  const issues: BeforeValidationIssue[] = [];
  const totalInput = form.volunteersCount.trim();
  const total = parseVolunteerCount(totalInput);

  if (totalInput && total === undefined) {
    issues.push({
      field: "volunteersCount",
      message: "Le nombre de bénévoles attendus doit être un entier positif ou nul.",
    });
  }

  const relations = form.organizationalRelations;
  const structures = relations?.coorganizers ?? [];
  if (structures.some((structure) => !structure.name.trim())) {
    issues.push({
      field: "associationName",
      message: "Renseignez le nom de chaque structure coorganisatrice ou supprimez sa ligne avant l'enregistrement.",
    });
  }
  const counts = [
    relations?.primaryExpectedParticipants,
    relations?.independentExpectedParticipants,
    ...structures.map((structure) => structure.expectedParticipants),
  ].filter((count): count is number => count !== undefined);
  if (counts.some((count) => !Number.isInteger(count) || count < 0 || count > 10000)) {
    issues.push({
      field: "volunteersCount",
      message: "Chaque effectif doit être un entier compris entre 0 et 10 000.",
    });
  }
  const resolvedTotal = resolveActionExpectedParticipants({ legacyTotal: total, relations }).total;
  if (resolvedTotal !== undefined && resolvedTotal > 10000) {
    issues.push({
      field: "volunteersCount",
      message: "L'effectif prévisionnel total ne peut pas dépasser 10 000.",
    });
  }

  return issues;
}

function resolveOrganizationLinkFromLocation(): CreateActionPayload["organizationLink"] {
  if (typeof window === "undefined") return undefined;
  const params = new URLSearchParams(window.location.search);
  if (params.has("actionId")) return undefined;
  const organizationId = params.get("organizationId") ?? "";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(organizationId)) return undefined;
  const requestedSiteId = params.get("siteId");
  return {
    organizationId,
    siteId: requestedSiteId && uuid.test(requestedSiteId) ? requestedSiteId : null,
  };
}

export function buildBeforeActionPayload({
  form,
  linkedEventId,
  userMetadata,
  organizationLink,
}: {
  form: FormState;
  linkedEventId?: string;
  userMetadata: ActionBeforeDeclarationFormProps["userMetadata"];
  organizationLink?: ActionBeforeDeclarationFormProps["organizationLink"];
}): CreateActionPayload {
  const payload = buildCreateActionPayload({
    form: { ...form, childrenCount: "", adultCount: "", retiredCount: "" },
    declarationMode: "quick",
    isEntrepriseMode: false,
    effectiveManualDrawingEnabled: false,
    drawingIsValid: false,
    manualDrawing: null,
    linkedEventId,
    photos: [] as ActionPhotoAsset[],
    visionEstimate: null as ActionVisionEstimate | null,
    userMetadata,
  });
  const resolvedOrganizationLink = organizationLink === undefined
    ? resolveOrganizationLinkFromLocation()
    : organizationLink;
  const actionOrganizationLink = resolvedOrganizationLink
    ? { organizationId: resolvedOrganizationLink.organizationId, siteId: resolvedOrganizationLink.siteId }
    : undefined;
  return {
    ...payload,
    ...(typeof window !== "undefined" && !new URLSearchParams(window.location.search).has("actionId")
      && !new URLSearchParams(window.location.search).has("duplicateFrom")
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(new URLSearchParams(window.location.search).get("aiBilan") ?? "")
      ? { personalAiDeclarationId: new URLSearchParams(window.location.search).get("aiBilan")! } : {}),
    ...(actionOrganizationLink ? { organizationLink: actionOrganizationLink } : {}),
    actorName:
      userMetadata.displayName?.trim() ||
      userMetadata.handle?.trim() ||
      userMetadata.username?.trim() ||
      userMetadata.userId,
  };
}
