import { validateCollectionDeclaration } from "@/lib/waste/collection-declaration";
import type { ActionRow } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionMetadata, ActionUpdateInput } from "./action-update-audit";
import { extractActionMetadataFromNotes } from "./metadata";
import { isActionDateInFuture, resolveActionTemporalInstants } from "./temporal";
import { getTimeContractValidationMessage } from "./time-contract";
import { prepareActionUpdateBody } from "./action-update-preparation";
import { buildActionUpdateFields, getExplicitDrawing } from "./action-update-fields";
import {
  AmbiguousCigaretteButtsLotsUpdateError,
  buildActionUpdateMeasurements,
} from "./action-update-measurements";
import { CigaretteButtsLotsTotalLimitError } from "@/lib/waste/cigarette-butts";
import {
  buildActionUpdateNotes,
  preserveManualDrawing,
} from "./action-update-notes";
import { preserveObservedRouteGeometry } from "./action-update-geometry";
import {
  geometryRepresentativeCoordinates,
  getAcceptedActionDrawing,
  isManualDrawingReplacementBlocked,
} from "./action-observed-geometry";
import {
  getVolunteerTotalAndKnownCategoryValidationMessage,
  getCollectorsCountValidationMessage,
  getVolunteerForecastValidationMessage,
  resolvePersistedVolunteerParticipation,
} from "./volunteer-participation";
import { resolveActionContext } from "./action-context";
import { compareWasteCharacterizationToTotal } from "@/lib/waste";
import { projectCollectionBreakdown } from "@/lib/waste/collection-declaration";

export class ActionUpdateValidationError extends Error {
  constructor(
    public readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = "ActionUpdateValidationError";
  }
}

export class ActionUpdateConflictError extends Error {
  constructor(message = "L'action a changé pendant la modification. Rechargez-la avant de réessayer.") {
    super(message);
    this.name = "ActionUpdateConflictError";
  }
}

export type PreparedActionUpdate = {
  body: ActionUpdateInput;
  currentMetadata: ActionMetadata;
  updateData: Record<string, unknown>;
};

function getExplicitActionContext(body: ActionUpdateInput) {
  const preparationContextProvided = body.preparationData !== undefined && Object.prototype.hasOwnProperty.call(body.preparationData ?? {}, "actionContextSelection");
  return {
    provided: Object.prototype.hasOwnProperty.call(body, "actionContext") || preparationContextProvided,
    value: body.actionContext !== undefined ? body.actionContext : preparationContextProvided ? body.preparationData?.actionContextSelection : undefined,
  };
}

function buildActionContextUpdate(params: {
  current: ActionRow;
  body: ActionUpdateInput;
  nextActionPhase: ActionRow["action_phase"];
  nextParticipation: ReturnType<typeof buildActionUpdateMeasurements>["nextVolunteerParticipation"];
  nextVolunteersCount: number | null;
  userId?: string;
}): Record<string, unknown> {
  const { current, body, nextActionPhase, nextParticipation, nextVolunteersCount, userId } = params;
  const explicitContext = getExplicitActionContext(body);
  const shouldResolve = explicitContext.provided || (nextActionPhase === "post_action_complete" && (current.action_phase !== "post_action_complete" || body.volunteersCount !== undefined || body.volunteerParticipation !== undefined));
  if (!shouldResolve || (!explicitContext.provided && current.action_context_source === "explicit")) return {};

  const classification = nextActionPhase === "pre_action" && explicitContext.value == null
    ? { context: null, source: null }
    : resolveActionContext({ composition: { volunteersCount: nextVolunteersCount, childrenCount: nextParticipation?.childrenCount, retiredCount: nextParticipation?.retiredCount }, explicitContext: explicitContext.value });
  const explicitSchool = classification.source === "explicit" && classification.context === "school";
  return {
    action_context: classification.context,
    action_context_source: classification.source,
    school_context_confirmed: explicitSchool ? true : null,
    school_context_confirmed_at: explicitSchool ? new Date().toISOString() : null,
    school_context_confirmed_by_clerk_id:
      explicitSchool ? userId ?? current.created_by_clerk_id : null,
  };
}

function isNewFinalization(
  current: ActionRow,
  nextActionPhase: ActionRow["action_phase"],
): boolean {
  return (
    nextActionPhase === "post_action_complete" &&
    current.action_phase !== "post_action_complete"
  );
}

function isBoundedCoordinatePair(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function validateEffectiveActionDate(
  current: ActionRow,
  body: ActionUpdateInput,
  nextActionPhase: ActionRow["action_phase"],
): void {
  const isCompletedActionDateChange =
    current.action_phase === "post_action_complete" &&
    body.actionDate !== undefined;
  if (
    (isNewFinalization(current, nextActionPhase) || isCompletedActionDateChange) &&
    isActionDateInFuture(
      body.actionDate ?? current.action_date,
      new Date(),
      body.actionTimezone !== undefined ? body.actionTimezone ?? undefined : current.action_timezone ?? undefined,
    )
  ) {
    throw new ActionUpdateValidationError(
      "actionDate",
      "Une déclaration finale doit concerner une date déjà passée ou aujourd’hui.",
    );
  }
}

function validateEffectiveActionCoordinates(
  current: ActionRow,
  body: ActionUpdateInput,
): void {
  const representative = geometryRepresentativeCoordinates(
    getAcceptedActionDrawing({
      current,
      drawing: getExplicitDrawing(body),
      source: body.geometrySource,
    }),
  );
  const hasCoordinatePatch = body.latitude !== undefined || body.longitude !== undefined;
  if (!hasCoordinatePatch && !representative) return;

  const nextLatitude = representative?.latitude ?? body.latitude ?? current.latitude;
  const nextLongitude = representative?.longitude ?? body.longitude ?? current.longitude;
  if (!isBoundedCoordinatePair(nextLatitude, nextLongitude)) {
    throw new ActionUpdateValidationError(
      "latitude",
      "Une latitude et une longitude valides doivent être renseignées ensemble.",
    );
  }
}

function validateEffectiveWasteCharacterization(params: {
  current: ActionRow;
  body: ActionUpdateInput;
  currentMetadata: ActionMetadata;
}): void {
  const breakdown = params.body.wasteBreakdown === undefined ? params.currentMetadata.wasteBreakdown : params.body.wasteBreakdown;
  const total = params.body.wasteKg === undefined ? params.current.waste_kg : params.body.wasteKg;
  if (params.currentMetadata.wasteBreakdown?.collectionDeclaration && !breakdown?.collectionDeclaration) {
    throw new ActionUpdateValidationError("wasteBreakdown", "La version de déclaration existante doit être conservée.");
  }
  const collectionMessage = validateCollectionDeclaration(breakdown?.collectionDeclaration, breakdown, total);
  if (collectionMessage) throw new ActionUpdateValidationError("wasteBreakdown", collectionMessage);
  const comparison = compareWasteCharacterizationToTotal(
    params.body.wasteKg ?? params.current.waste_kg,
    breakdown?.characterizationKg,
  );
  if (comparison.status === "warning") {
    throw new ActionUpdateValidationError(
      "wasteBreakdown",
      "La somme des masses caractérisées ne peut pas dépasser la masse totale collectée.",
    );
  }
}

export async function persistActionUpdate(params: {
  supabase: SupabaseClient;
  actionId: string;
  expectedRevision: string | null | undefined;
  updateData: Record<string, unknown>;
}): Promise<{ succeeded: boolean; revision: string | null }> {
  if (Object.keys(params.updateData).length === 0) {
    return { succeeded: false, revision: null };
  }
  if (typeof params.expectedRevision !== "string" || !params.expectedRevision) {
    throw new ActionUpdateConflictError("La révision de l'action est indisponible. Rechargez-la avant de réessayer.");
  }
  const updateResult = await params.supabase
    .from("actions")
    .update(params.updateData)
    .eq("id", params.actionId)
    .eq("updated_at", params.expectedRevision)
    .select("id, updated_at")
    .maybeSingle();
  if (updateResult.error) throw new Error("Action update failed");
  if (!updateResult.data) throw new ActionUpdateConflictError();
  return {
    succeeded: Boolean(updateResult.data),
    revision: typeof updateResult.data?.updated_at === "string" ? updateResult.data.updated_at : null,
  };
}

function validateActionUpdateInput(params: {
  current: ActionRow;
  body: ActionUpdateInput;
  nextActionPhase: ActionRow["action_phase"];
  currentMetadata: ActionMetadata;
}) {
  const { current, body, nextActionPhase, currentMetadata } = params;
  const submittedDrawing = getExplicitDrawing(body);
  if (submittedDrawing && isManualDrawingReplacementBlocked(current, body.geometrySource)) {
    throw new ActionUpdateValidationError("manualDrawing", "Un dessin manuel ne peut pas remplacer un tracé GPX ou GPS déjà observé.");
  }
  validateEffectiveActionDate(current, body, nextActionPhase);
  const temporalFieldsChanged =
    body.actionDate !== undefined ||
    body.actionTimezone !== undefined ||
    body.eventStartTime !== undefined ||
    body.eventEndTime !== undefined;
  if (temporalFieldsChanged) {
    try {
      resolveActionTemporalInstants({
        actionDate: body.actionDate ?? current.action_date,
        actionTimezone: body.actionTimezone !== undefined ? body.actionTimezone : current.action_timezone,
        eventStartTime: body.eventStartTime !== undefined ? body.eventStartTime : current.event_start_time,
        eventEndTime: body.eventEndTime !== undefined ? body.eventEndTime : current.event_end_time,
      });
    } catch (error) {
      throw new ActionUpdateValidationError(
        "actionTimezone",
        error instanceof Error ? error.message : "Les horaires locaux sont invalides pour ce fuseau.",
      );
    }
  }
  validateEffectiveActionCoordinates(current, body);
  validateEffectiveWasteCharacterization({ current, body, currentMetadata });
  if ((body.accessMode === "invite_link" || body.accessMode === "internal") && nextActionPhase !== "pre_action") {
    throw new ActionUpdateValidationError("accessMode", "Le mode privé sur invitation est réservé aux pré-actions.");
  }
  if (nextActionPhase === "pre_action" && body.preparationData) {
    const forecastMessage = getVolunteerForecastValidationMessage({ volunteersExpected: body.preparationData.volunteersExpected, volunteerParticipation: body.preparationData.volunteerParticipation });
    if (forecastMessage) throw new ActionUpdateValidationError("preparationData", forecastMessage);
  }
  if (body.collectorsCount !== undefined && nextActionPhase !== "post_action_complete") {
    throw new ActionUpdateValidationError("collectorsCount", "Le nombre de personnes ayant ramassé ne peut être renseigné qu’au bilan final.");
  }
  if (body.collectorsCountProvenance !== undefined && nextActionPhase !== "post_action_complete") {
    throw new ActionUpdateValidationError("collectorsCountProvenance", "La provenance du nombre de ramasseurs ne peut être renseignée qu’au bilan final.");
  }
  const isFinalization = isNewFinalization(current, nextActionPhase);
  const isParticipantSubmission = nextActionPhase === "post_action_complete" && (body.volunteersCount !== undefined || body.volunteerParticipation !== undefined || body.collectorsCount !== undefined || body.collectorsCountProvenance !== undefined);
  if (isFinalization || isParticipantSubmission) validateParticipantUpdate({ current, body, currentMetadata, isFinalization });
  const temporalMessage = getTimeContractValidationMessage({
    actionDurationMinutes: body.durationMinutes !== undefined ? body.durationMinutes : current.duration_minutes,
    startTime: body.eventStartTime !== undefined ? body.eventStartTime : current.event_start_time,
    endTime: body.eventEndTime !== undefined ? body.eventEndTime : current.event_end_time,
  });
  if (temporalMessage) throw new ActionUpdateValidationError("eventStartTime", temporalMessage);
  return { submittedDrawing };
}

function validateParticipantUpdate(params: {
  current: ActionRow;
  body: ActionUpdateInput;
  currentMetadata: ActionMetadata;
  isFinalization: boolean;
}) {
  const { current, body, currentMetadata, isFinalization } = params;
  const participation = isFinalization
    ? body.volunteerParticipation
    : body.volunteerParticipation !== undefined
      ? body.volunteerParticipation
      : resolvePersistedVolunteerParticipation({ childrenCount: current.children_count, adultCount: current.adult_count, retiredCount: current.retired_count, volunteersCount: current.volunteers_count, legacyParticipation: currentMetadata.volunteerParticipation });
  const compositionMessage = getVolunteerTotalAndKnownCategoryValidationMessage({
    volunteersCount: isFinalization ? body.volunteersCount ?? null : body.volunteersCount ?? current.volunteers_count,
    childrenCount: participation?.childrenCount ?? null,
    retiredCount: participation?.retiredCount ?? null,
  });
  if (compositionMessage) throw new ActionUpdateValidationError("volunteerParticipation", compositionMessage);
  const total = isFinalization ? body.volunteersCount ?? null : body.volunteersCount ?? current.volunteers_count;
  const collectorsCount = body.collectorsCount !== undefined ? body.collectorsCount : current.collectors_count ?? null;
  const collectorsCountMessage = getCollectorsCountValidationMessage({ collectorsCount, volunteersCount: total });
  if (collectorsCountMessage) {
    throw new ActionUpdateValidationError("collectorsCount", collectorsCountMessage);
  }
  const collectorsCountProvenance = body.collectorsCount === null
    ? null
    : body.collectorsCountProvenance ?? currentMetadata.collectorsCountProvenance;
  if (collectorsCountProvenance && collectorsCount === null && collectorsCountProvenance !== "user_unknown") {
    throw new ActionUpdateValidationError("collectorsCountProvenance", "Une provenance ne peut pas être conservée sans nombre de ramasseurs.");
  }
  if (collectorsCountProvenance === "user_unknown" && collectorsCount !== null) {
    throw new ActionUpdateValidationError("collectorsCountProvenance", "Une valeur inconnue ne peut pas être associée à un nombre de ramasseurs.");
  }
  if (
    body.collectorsCountProvenance === "historical_default_accepted" &&
    currentMetadata.collectorsCountProvenance !== "historical_default_accepted" &&
    collectorsCount !== total
  ) {
    throw new ActionUpdateValidationError("collectorsCountProvenance", "L’acceptation du total historique doit porter sur le total présent au moment du choix.");
  }
  if (collectorsCountProvenance === "participant_total_default" && collectorsCount !== total) {
    throw new ActionUpdateValidationError("collectorsCountProvenance", "La valeur préremplie doit correspondre au total présent.");
  }
}

function followParticipantTotalForCollectors(params: {
  body: ActionUpdateInput;
  currentMetadata: ActionMetadata;
  nextActionPhase: ActionRow["action_phase"];
}): ActionUpdateInput {
  const { body, currentMetadata, nextActionPhase } = params;
  if (
    nextActionPhase !== "post_action_complete" ||
    body.volunteersCount === undefined ||
    body.collectorsCount !== undefined ||
    (body.collectorsCountProvenance ?? currentMetadata.collectorsCountProvenance) !== "participant_total_default"
  ) return body;
  return { ...body, collectorsCount: body.volunteersCount };
}

export async function prepareActionUpdate(params: {
  current: ActionRow;
  parsedBody: ActionUpdateInput;
  userId?: string;
}): Promise<PreparedActionUpdate> {
  const { current, parsedBody, userId } = params;
  if (parsedBody.volunteersCount === null) {
    throw new ActionUpdateValidationError(
      "volunteersCount",
      "Renseignez un nombre total de participants entier compris entre 1 et 500.",
    );
  }
  let body: ActionUpdateInput;
  try {
    body = prepareActionUpdateBody(current, parsedBody);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Le contexte historique de calibration ne peut pas être réécrit."
    ) {
      throw new ActionUpdateValidationError("preparationData", error.message);
    }
    throw error;
  }

  const declaration = body.wasteBreakdown?.collectionDeclaration;
  if (declaration && body.wasteBreakdown) {
    body = {
      ...body,
      wasteBreakdown: {
        ...body.wasteBreakdown,
        ...projectCollectionBreakdown(declaration),
        collectionDeclaration: declaration,
      },
    };
  }

  const currentMetadata = extractActionMetadataFromNotes(current.notes);
  const nextActionPhase = body.actionPhase ?? current.action_phase;
  body = followParticipantTotalForCollectors({ body, currentMetadata, nextActionPhase });
  const { submittedDrawing } = validateActionUpdateInput({ current, body, nextActionPhase, currentMetadata });

  const updateData = await buildActionUpdateFields({ current, body });
  let measurements: ReturnType<typeof buildActionUpdateMeasurements>;
  try {
    measurements = buildActionUpdateMeasurements({
      current,
      body,
      currentMetadata,
    });
  } catch (error) {
    if (error instanceof AmbiguousCigaretteButtsLotsUpdateError) {
      throw new ActionUpdateValidationError("cigaretteButtsMeasurements", error.message);
    }
    if (error instanceof CigaretteButtsLotsTotalLimitError) {
      throw new ActionUpdateValidationError("cigaretteButtsLots", error.message);
    }
    throw error;
  }
  Object.assign(updateData, measurements.updateData);
  Object.assign(
    updateData,
    buildActionContextUpdate({
      current,
      body,
      nextActionPhase,
      nextParticipation: measurements.nextVolunteerParticipation,
      nextVolunteersCount:
        typeof measurements.updateData.volunteers_count === "number"
          ? measurements.updateData.volunteers_count
          : current.volunteers_count,
      userId,
    }),
  );

  const notes = buildActionUpdateNotes({
    body,
    currentMetadata,
    hasButtsMeasurementUpdate: measurements.hasButtsMeasurementUpdate,
    nextCigaretteButtsMeasurements: measurements.nextCigaretteButtsMeasurements,
    nextVolunteerParticipation: measurements.nextVolunteerParticipation,
    nextVolunteersCount:
      typeof measurements.updateData.volunteers_count === "number"
        ? measurements.updateData.volunteers_count
        : current.volunteers_count,
  });
  if (notes !== undefined) {
    const replacementDrawing = getAcceptedActionDrawing({
      current,
      drawing: submittedDrawing,
      source: body.geometrySource,
    }) ?? undefined;
    updateData["notes"] = preserveManualDrawing(
      current.notes,
      notes,
      replacementDrawing,
    );
  }

  preserveObservedRouteGeometry(current, updateData);
  return { body, currentMetadata, updateData };
}
