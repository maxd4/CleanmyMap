import type { SupabaseClient } from "@supabase/supabase-js";
import { trackActionCreated } from "@/lib/gamification/progression";
import { trackNewPlaceVisited } from "@/lib/gamification/reconciliation/progression-tracking";
import type { CreateActionPayload } from "@/lib/actions/types";
import { resolveOrganizationActionIdentity } from "@/lib/organizations/service";
import {
  resolveActionOrganizers,
  resolveActionParticipants,
  resolveDefaultActionOrganizerIds,
} from "@/lib/actions/participation/organizers";
import { createAction } from "@/lib/actions/store";
import { ActionRouteReconstructionError } from "@/lib/actions/geometry/route-reconstruction-error";
import {
  createSignalement,
  SignalementCreationValidationError,
  type CreatedSignalement,
} from "@/lib/actions/signalement/create-signalement";
import { logFailure } from "@/lib/logging/failure-log";
import {
  PlannerSnapshotTrustError,
  promoteVerifiedPlannerContext,
} from "@/lib/route/route-planner-trust";
import {
  buildActionRetentionLoop,
  invalidateActionSnapshots,
  persistInitialFormalities,
} from "@/lib/actions/create-submission-effects";
import { recordGpxGeometryContributionIfPresent } from "@/lib/actions/geometry/action-geometry-contribution-workflow";

export class ActionCreationValidationError extends Error {
  constructor(public readonly fieldErrors: Record<string, string[]>) {
    super("Action creation payload could not be resolved.");
    this.name = "ActionCreationValidationError";
  }
}

type CreatorIdentity = {
  userId: string;
  displayName: string;
  handle: string;
  username: string | null;
  email: string | null;
};

export type CreateActionSubmissionParams = {
  supabase: SupabaseClient;
  userId: string;
  payload: CreateActionPayload;
  /** Request correlation supplied by retry-capable clients; never action content. */
  idempotencyKey?: string;
  creator: CreatorIdentity;
  isCreatorGlobalAdmin: boolean;
  consentGranted: boolean;
  /** Internal server workflows may defer all creation gamification until a canonical eligible reconciliation. */
  deferGamification?: boolean;
};

export type CreateActionSubmissionResult =
  | {
      kind: "signalement";
      id: string;
      source: "trash_spotter_spots";
      signalement: CreatedSignalement;
    }
  | {
      kind: "action";
      id: string;
      source: "actions";
      retentionLoop: Awaited<ReturnType<typeof buildActionRetentionLoop>>;
      geometryContribution?: {
        accepted: boolean;
        persisted: boolean;
        traceCount?: number;
        status: "accepted" | "partial_or_refused" | "not_requested";
      };
    };

async function persistCreatedGpxContributions(params: {
  supabase: SupabaseClient;
  userId: string;
  actionId: string;
  payload: CreateActionPayload;
}): Promise<Extract<CreateActionSubmissionResult, { kind: "action" }>["geometryContribution"]> {
  if (!Array.isArray(params.payload.preparationData?.gpxImport?.files)) {
    // Legacy single-segment creations are owned by the compatibility trigger.
    // New multi-file candidates are persisted only by this segment workflow.
    return { accepted: false, persisted: false, status: "not_requested" };
  }
  const result = await recordGpxGeometryContributionIfPresent({
    supabase: params.supabase,
    actionId: params.actionId,
    userId: params.userId,
    updateData: {
      geometry_source: params.payload.geometrySource,
      derived_geometry_geojson: params.payload.manualDrawing
        ? JSON.stringify({
            type: params.payload.manualDrawing.kind === "polyline" ? "LineString" : "Polygon",
            coordinates: params.payload.manualDrawing.coordinates.map(([latitude, longitude]) => [longitude, latitude]),
          })
        : undefined,
      preparation_data: params.payload.preparationData,
    },
  });
  if (!result || result instanceof Response) {
    return result instanceof Response
      ? { accepted: false, persisted: false, status: "partial_or_refused" }
      : { accepted: false, persisted: false, status: "not_requested" };
  }
  return { ...result, status: result.accepted ? "accepted" : "partial_or_refused" };
}

function validationError(field: string, message: string): ActionCreationValidationError {
  return new ActionCreationValidationError({ [field]: [message] });
}

async function createSignalementSubmission(
  params: CreateActionSubmissionParams,
): Promise<Extract<CreateActionSubmissionResult, { kind: "signalement" }>> {
  const payload = params.payload;
  if (payload.locationLabel.trim().length < 2) {
    throw validationError(
      "locationLabel",
      "Le lieu propre doit être renseigné.",
    );
  }

  let signalement: CreatedSignalement;
  try {
    signalement = await createSignalement(params.supabase, {
      userId: params.userId,
      type: payload.recordType === "spot" ? "spot" : "clean_place",
      label: payload.locationLabel,
      latitude: payload.latitude,
      longitude: payload.longitude,
      notes: payload.notes,
      wasteCategories:
        payload.recordType === "spot"
          ? payload.preparationData?.expectedWasteCategories
          : undefined,
      actorName: payload.actorName ?? params.creator.displayName,
      consentGranted: params.consentGranted,
    });
  } catch (error) {
    if (error instanceof SignalementCreationValidationError) {
      throw new ActionCreationValidationError(error.fieldErrors);
    }
    throw error;
  }

  return {
    kind: "signalement",
    id: signalement.id,
    source: "trash_spotter_spots",
    signalement,
  };
}

async function runActionCreationProgressionSideEffects(params: {
  supabase: SupabaseClient;
  userId: string;
  actionId: string;
  locationLabel: string;
}): Promise<void> {
  try {
    await trackActionCreated(params.supabase, {
      userId: params.userId,
      actionId: params.actionId,
    });
  } catch (error) {
    logFailure(
      "Actions/Create",
      "Action creation progression tracking failed",
      error,
      { actionId: params.actionId, userId: params.userId },
    );
  }

  try {
    await trackNewPlaceVisited(params.supabase, {
      userId: params.userId,
      locationLabel: params.locationLabel,
    });
  } catch (error) {
    logFailure(
      "Actions/Create",
      "New place progression tracking failed",
      error,
      { actionId: params.actionId, userId: params.userId },
    );
  }
}

type OrganizerResolution = Awaited<ReturnType<typeof resolveActionOrganizers>>;
type ParticipantResolution = Awaited<ReturnType<typeof resolveActionParticipants>>;

type ResolveActionPartiesParams = {
  supabase: SupabaseClient;
  userId: string;
  payload: CreateActionPayload;
  creator: CreatorIdentity;
  isCreatorGlobalAdmin: boolean;
};

function validateSpontaneousOrganizerSelection(payload: CreateActionPayload) {
  if (payload.organizerType !== "spontaneous" || (payload.organizerAccounts ?? []).length > 0) {
    return;
  }
  const organizerName = payload.organizerName?.trim() ?? "";
  if (!organizerName) {
    throw validationError(
      "organizerAccounts",
      "Sélectionnez un compte utilisateur ou renseignez un nom ou pseudo descriptif pour le brouillon.",
    );
  }
  if (
    payload.submissionMode !== "quick" &&
    payload.actionPhase !== "pre_action" &&
    payload.actionPhase !== "post_action_draft"
  ) {
    throw validationError(
      "organizerAccounts",
      "Une déclaration finale exige un compte utilisateur organisateur réel ; le nom déclaré reste descriptif.",
    );
  }
}

function resolveOrganizerAccountTokens(
  params: ResolveActionPartiesParams,
  isSpontaneousAction: boolean,
): string[] {
  const providedOrganizerAccounts = params.payload.organizerAccounts ?? [];
  if (providedOrganizerAccounts.length > 0 || isSpontaneousAction) {
    return providedOrganizerAccounts;
  }
  return resolveDefaultActionOrganizerIds({
    creatorUserId: params.userId,
    creatorIsGlobalAdmin: params.isCreatorGlobalAdmin,
  });
}

function buildResolvedActionPayload(
  payload: CreateActionPayload,
  isSpontaneousAction: boolean,
  organizerResolution: OrganizerResolution,
): CreateActionPayload {
  if (!isSpontaneousAction) return payload;
  const referenceStatus = organizerResolution.organizers.length > 0
    ? "referenced"
    : "declared_unreferenced";
  return {
    ...payload,
    organizerId: null,
    organizerName:
      organizerResolution.organizers[0]?.displayName ??
      payload.organizerName?.trim() ?? "",
    associationName: "Action spontanée",
    preparationData: {
      ...(payload.preparationData ?? {}),
      organizerReferenceStatus: referenceStatus,
    },
  };
}

async function resolveActionParties(params: ResolveActionPartiesParams): Promise<{
  payload: CreateActionPayload;
  organizerResolution: OrganizerResolution;
  participantResolution: ParticipantResolution;
}> {
  const isSpontaneousAction = params.payload.organizerType === "spontaneous";
  validateSpontaneousOrganizerSelection(params.payload);
  const organizerAccounts = resolveOrganizerAccountTokens(params, isSpontaneousAction);
  const organizerResolution = await resolveActionOrganizers({
    supabase: params.supabase,
    creator: params.creator,
    organizerAccounts,
    includeCreatorAsPrimary: false,
  });
  if (organizerResolution.unresolvedTokens.length > 0) {
    throw new ActionCreationValidationError({
      organizerAccounts: [
        `Comptes organisateurs introuvables: ${organizerResolution.unresolvedTokens.join(", ")}`,
      ],
    });
  }

  const participantResolution = await resolveActionParticipants({
    supabase: params.supabase,
    creator: params.creator,
    participantAccounts: params.payload.participantAccounts,
    organizerIds: organizerResolution.organizers.map(
      (organizer) => organizer.userId,
    ),
  });
  if (participantResolution.unresolvedTokens.length > 0) {
    throw new ActionCreationValidationError({
      participantAccounts: [
        `Comptes participants introuvables: ${participantResolution.unresolvedTokens.join(", ")}`,
      ],
    });
  }

  return {
    payload: buildResolvedActionPayload(params.payload, isSpontaneousAction, organizerResolution),
    organizerResolution,
    participantResolution,
  };
}

async function resolveStandardActionContext(params: {
  supabase: SupabaseClient;
  userId: string;
  payload: CreateActionPayload;
  creator: CreatorIdentity;
  isCreatorGlobalAdmin: boolean;
}): Promise<{
  payload: CreateActionPayload;
  organizerResolution: OrganizerResolution;
  participantResolution: ParticipantResolution;
}> {
  let payload = params.payload;
  if (!payload.organizerType && !payload.organizationLink) {
    throw validationError(
      "organizerType",
      "Sélectionnez un type de structure.",
    );
  }

  try {
    payload = promoteVerifiedPlannerContext(payload);
  } catch (error) {
    if (error instanceof PlannerSnapshotTrustError) {
      const message = error.reason === "missing"
        ? "Le snapshot planner doit être accompagné de sa preuve serveur."
        : "Le snapshot planner ne peut pas être vérifié.";
      throw validationError("plannerSnapshotProof", message);
    }
    throw error;
  }

  if (payload.organizationLink) {
    const identity = await resolveOrganizationActionIdentity(
      params.userId,
      payload.organizationLink.organizationId,
      payload.organizationLink.siteId,
    );
    payload = {
      ...payload,
      organizerType: "company",
      organizerId: identity.organizerId,
      organizerName: identity.organizerName,
      associationName: identity.organizerName,
    };
  }

  const { payload: resolvedPayload, organizerResolution, participantResolution } =
    await resolveActionParties({
      supabase: params.supabase,
      userId: params.userId,
      payload,
      creator: params.creator,
      isCreatorGlobalAdmin: params.isCreatorGlobalAdmin,
    });
  return { payload: resolvedPayload, organizerResolution, participantResolution };
}

function resolveOrganizerRequirement(
  payload: CreateActionPayload,
  organizerResolution: OrganizerResolution,
) {
  return payload.organizerType === "spontaneous" && organizerResolution.organizers.length === 0
    ? "optional" as const
    : undefined;
}

type CreatedAction = Awaited<ReturnType<typeof createAction>>;

async function createPersistedAction(params: {
  supabase: SupabaseClient;
  userId: string;
  payload: CreateActionPayload;
  idempotencyKey?: string;
  organizerResolution: OrganizerResolution;
  participantResolution: ParticipantResolution;
  deferGamification?: boolean;
}): Promise<CreatedAction> {
  try {
    return await createAction(params.supabase, {
      userId: params.userId,
      payload: params.payload,
      organizers: params.organizerResolution.organizers,
      organizerRequirement: resolveOrganizerRequirement(params.payload, params.organizerResolution),
      manualParticipants: params.participantResolution.participants,
      status: "pending",
      clientRequestId: params.idempotencyKey,
      skipTrainingExamples: params.deferGamification,
    });
  } catch (error) {
    if (error instanceof ActionRouteReconstructionError) {
      throw new ActionCreationValidationError(error.fieldErrors);
    }
    throw error;
  }
}

function validateSubmissionAccessMode(payload: CreateActionPayload): void {
  const isSignalement = payload.recordType === "clean_place" || payload.recordType === "spot";
  const invalidInviteLink = (payload.accessMode === "invite_link" || payload.accessMode === "internal") &&
    (isSignalement || payload.actionPhase !== "pre_action");
  const internalWithoutOrganization = payload.accessMode === "internal" && !payload.organizationLink;
  if (invalidInviteLink || internalWithoutOrganization) {
    throw validationError(
      "accessMode",
      internalWithoutOrganization
        ? "Le mode interne exige une collecte créée depuis un espace entreprise autorisé."
        : "Les modes privés sont réservés aux pré-actions.",
    );
  }
}

async function createStandardActionSubmission(
  params: CreateActionSubmissionParams,
): Promise<Extract<CreateActionSubmissionResult, { kind: "action" }>> {
  const context = await resolveStandardActionContext({
    supabase: params.supabase,
    userId: params.userId,
    payload: params.payload,
    creator: params.creator,
    isCreatorGlobalAdmin: params.isCreatorGlobalAdmin,
  });
  return persistStandardActionSubmission({
    supabase: params.supabase,
    userId: params.userId,
    payload: context.payload,
    idempotencyKey: params.idempotencyKey,
    organizerResolution: context.organizerResolution,
    participantResolution: context.participantResolution,
    deferGamification: params.deferGamification,
  });
}

async function persistStandardActionSubmission(params: {
  supabase: SupabaseClient;
  userId: string;
  payload: CreateActionPayload;
  idempotencyKey?: string;
  organizerResolution: OrganizerResolution;
  participantResolution: ParticipantResolution;
  deferGamification?: boolean;
}): Promise<Extract<CreateActionSubmissionResult, { kind: "action" }>> {
  const created = await createPersistedAction(params);
  const geometryContribution = await persistCreatedGpxContributions({
    supabase: params.supabase,
    userId: params.userId,
    actionId: created.id,
    payload: params.payload,
  });

  if (created.replayed) {
    return {
      kind: "action",
      id: created.id,
      source: "actions",
      retentionLoop: null,
      geometryContribution,
    };
  }

  if (params.payload.actionPhase === "pre_action") {
    await persistInitialFormalities({
      supabase: params.supabase,
      actionId: created.id,
      payload: params.payload,
    });
  }

  await invalidateActionSnapshots(created.id);

  if (!params.deferGamification) {
    await runActionCreationProgressionSideEffects({
      supabase: params.supabase,
      userId: params.userId,
      actionId: created.id,
      locationLabel: params.payload.locationLabel,
    });
  }
  const retentionLoop = await buildActionRetentionLoop(
    params.supabase,
    params.userId,
    created.id,
  );

  return {
    kind: "action",
    id: created.id,
    source: "actions",
    retentionLoop,
    geometryContribution,
  };
}

export async function createActionSubmission(
  params: CreateActionSubmissionParams,
): Promise<CreateActionSubmissionResult> {
  const payload = params.payload;
  validateSubmissionAccessMode(payload);
  if (payload.recordType === "clean_place" || payload.recordType === "spot") {
    return createSignalementSubmission(params);
  }
  return createStandardActionSubmission(params);
}
