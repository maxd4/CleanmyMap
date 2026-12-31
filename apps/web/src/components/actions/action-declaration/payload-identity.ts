import { appendEventRefToNotes } from "../../../lib/actions/event-link";
import type { CreateActionPayload } from "../../../lib/actions/types";
import { normalizeActionInterventionMode } from "@/lib/actions/intervention-mode";
import { buildOrganizerPayloadFields, resolveOrganizerPayload } from "./organizer-payload";
import type { CreateActionPayloadParams, CreateActionPayloadParts } from "./payload-contract";
import { SPONTANEOUS_PENDING_ORGANIZER_LABEL } from "@/lib/actions/organizer-type";

const MAX_ORGANIZER_ACCOUNTS = 20;

export function parseOrganizerAccounts(input: string): string[] {
  return [...new Set(
    input
      .split(/[,;\n]+/)
      .map((token) => token.trim())
      .map((token) => token.replace(/^@+/, ""))
      .filter((token) => token.length > 0),
  )];
}

export function mergeOrganizerAccountSelection(
  currentInput: string,
  selectedAccountIds?: readonly string[],
  options?: { persistedPrimaryId?: string | null },
): string[] {
  const currentIds = parseOrganizerAccounts(currentInput);
  const selectedId = parseOrganizerAccounts((selectedAccountIds ?? []).join(", "))[0];
  const persistedPrimaryId = parseOrganizerAccounts(options?.persistedPrimaryId ?? "")[0];
  let nextIds = currentIds;
  if (selectedId) {
    if (currentIds.length >= MAX_ORGANIZER_ACCOUNTS && !currentIds.includes(selectedId)) {
      nextIds = currentIds;
    } else {
      nextIds = [selectedId, ...currentIds.filter((accountId) => accountId !== selectedId)];
    }
  }
  if (persistedPrimaryId && nextIds.includes(persistedPrimaryId)) {
    nextIds = [persistedPrimaryId, ...nextIds.filter((accountId) => accountId !== persistedPrimaryId)];
  }
  return nextIds.slice(0, MAX_ORGANIZER_ACCOUNTS);
}

export function preservePersistedOrganizerPrimary(
  currentInput: string,
  persistedPrimaryId: string | null | undefined,
): string[] {
  const primaryId = parseOrganizerAccounts(persistedPrimaryId ?? "")[0];
  if (!primaryId) return parseOrganizerAccounts(currentInput);
  const currentIds = parseOrganizerAccounts(currentInput).filter((accountId) => accountId !== primaryId);
  return [primaryId, ...currentIds].slice(0, MAX_ORGANIZER_ACCOUNTS);
}

export function preserveSpontaneousOrganizerName(
  currentName: string,
  nextName: string,
  organizerAccountIds: readonly string[],
): string {
  const normalizedNextName = nextName.trim();
  if (normalizedNextName !== SPONTANEOUS_PENDING_ORGANIZER_LABEL || organizerAccountIds.length === 0) {
    return normalizedNextName;
  }
  const normalizedCurrentName = currentName.trim();
  return normalizedCurrentName && normalizedCurrentName !== SPONTANEOUS_PENDING_ORGANIZER_LABEL
    ? normalizedCurrentName
    : organizerAccountIds[0];
}

export function normalizeParticipantAccounts(
  accounts: readonly string[] | null | undefined,
): string[] {
  return [
    ...new Set(
      (accounts ?? [])
        .map((token) => token.trim())
        .map((token) => token.replace(/^@+/, ""))
        .filter((token) => token.length > 0),
    ),
  ];
}

export function resolveCreateActionIdentityParts(
  params: CreateActionPayloadParams,
): Pick<
  CreateActionPayloadParts,
  "isSpontaneousAction" | "organizerName" | "associationName"
> {
  return resolveOrganizerPayload(params.form, params.isEntrepriseMode);
}

export function buildCreateActionPayloadIdentityFields(
  params: CreateActionPayloadParams,
  parts: CreateActionPayloadParts,
): Partial<CreateActionPayload> {
  const { form, declarationMode, linkedEventId } = params;
  const { departureLocationLabel, arrivalLocationLabel, routeTopology, routeLocationLabel } = parts;
  const organizerAccounts = parseOrganizerAccounts(form.organizerAccounts);
  const isFixedArea = normalizeActionInterventionMode(form.interventionMode)?.mode === "fixed_area";

  return {
    actorName: form.actorName.trim() || undefined,
    associationName: parts.associationName,
    ...buildOrganizerPayloadFields(form, parts.organizerName),
    actionContext: form.actionContext || undefined,
    schoolContextConfirmed: form.schoolContextConfirmed,
    groupJoinEnabled: form.groupJoinEnabled,
    cleanmymapCollaborationDeclared: form.organizerType === "spontaneous" ? false : form.cleanmymapCollaborationDeclared,
    accessMode: form.accessMode,
    actionPhase: declarationMode === "quick" ? "pre_action" : "post_action_complete",
    actionDate: form.actionDate,
    locationLabel: isFixedArea ? departureLocationLabel || form.locationLabel.trim() : routeLocationLabel,
    departureLocationLabel: departureLocationLabel || undefined,
    arrivalLocationLabel: isFixedArea
      ? undefined
      : form.recordType !== "action" || routeTopology === "point_to_point"
        ? arrivalLocationLabel || undefined
        : undefined,
    ...(isFixedArea ? {} : { routeTopology }),
    routeStyle: "souple",
    routeAdjustmentMessage: form.routeAdjustmentMessage.trim() || undefined,
    recordType: form.recordType,
    notes: appendEventRefToNotes(form.notes.trim() || undefined, linkedEventId),
    organizerAccounts: organizerAccounts.length ? organizerAccounts : undefined,
    participantAccounts: normalizeParticipantAccounts(form.participantAccounts),
    ...(form.placeType ? { placeType: form.placeType } : {}),
    submissionMode: declarationMode,
  };
}
