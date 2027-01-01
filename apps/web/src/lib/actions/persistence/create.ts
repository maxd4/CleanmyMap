import type {
  ActionDrawing,
  ActionGeometryMethod,
  ActionGeometrySource,
  ActionStatus,
  ActionSimulatedRouteCoverage,
  ActionCreationOrigin,
  CreateActionPayload,
} from "@/lib/actions/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import type {
  ResolvedActionOrganizer,
  ResolvedActionParticipant,
} from "@/lib/actions/participation/organizers";
import {
  buildInitialActionRegistrationRows,
} from "./participants";
import { reconstructActionRoute } from "@/lib/actions/geometry/route-reconstruction";
import { ActionRouteReconstructionError } from "@/lib/actions/geometry/route-reconstruction-error";
import {
  clearActionRouteArrivalForLoop,
  resolveActionRouteTopology,
} from "@/lib/actions/route-topology";
import { resolveFinalActionGeometry } from "@/lib/actions/geometry/final-geometry";
import type { RouteGeometry } from "@/lib/route/route-contract";
import { hasCryptographicallyVerifiedPlannerRouteInPreparation } from "@/lib/route/route-provenance-server";
import {
  persistResolvedRouteTargetDistance,
  resolveRouteTargetDistance,
} from "@/lib/actions/route-target-distance";
import {
  resolveActionDepartmentForPersistence,
  resolveTrustedActionDepartmentForPersistence,
} from "@/lib/geo/action-department-resolver";
import {
  recordCreateActionTrainingExample,
  recordRepollutionPredictionEvaluationForAction,
} from "./post-processing";
import {
  buildActionInsertPayload,
  buildCreateActionGeometry,
  resolveCreateActionRouteTopology,
} from "./create-contract";
import { resolveCanonicalCreateActionPayload } from "../organizer-directory-registry";
import { parseActionSingleRow, parseActionSupabaseResult } from "../query";

export { buildActionInsertPayload, buildCreateActionGeometry } from "./create-contract";

async function persistCreatedActionPostProcessing(
  supabase: SupabaseClient,
  params: {
    actionId: string;
    payload: CreateActionPayload;
    status?: Exclude<ActionStatus, "cancelled">;
    skipTrainingExamples?: boolean;
  },
): Promise<void> {
  if (params.skipTrainingExamples) return;
  await recordCreateActionTrainingExample(supabase, {
    actionId: params.actionId,
    payload: params.payload,
  });
  if (params.status === "approved") {
    await recordRepollutionPredictionEvaluationForAction(supabase, params.actionId);
  }
}

type ResolvedCreateActionDrawing = {
  drawing: ActionDrawing | null;
  geometrySource: ActionGeometrySource | null;
  routeGeometry: RouteGeometry | null;
  origin: [number, number] | null;
  simulatedRouteCoverage?: ActionSimulatedRouteCoverage;
};

type ActionCreationResult = {
  id: string;
  replayed?: true;
};

type CreateActionRpcRow = {
  action_id: string;
  replayed?: boolean;
};

function isCreateActionRpcRow(value: unknown): value is CreateActionRpcRow {
  return Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).action_id === "string" &&
    ((value as Record<string, unknown>).replayed === undefined || typeof (value as Record<string, unknown>).replayed === "boolean");
}

export class ActionCreationPersistenceError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "ActionCreationPersistenceError";
  }
}

export function organizationLinkRequestId(actorId: string, organizationId: string, clientRequestId: string): string {
  // Deterministic UUID-shaped idempotency/audit key scoped to actor, organization and retry key; this is not a password hash or authentication credential.
  // codeql[js/insufficient-password-hash]
  const hex = createHash("sha256")
    .update(JSON.stringify(["organization-action-link-v1", actorId, organizationId, clientRequestId]))
    .digest("hex")
    .slice(0, 32)
    .split("");
  hex[12] = "5";
  hex[16] = ((parseInt(hex[16] ?? "0", 16) & 0x3) | 0x8).toString(16);
  const value = hex.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function buildCreationFingerprint(params: {
  action: Record<string, unknown>;
  organizers: ResolvedActionOrganizer[];
  registrations: Array<{
    user_id: string;
    registration_status: string;
    registration_source: string;
  }>;
}): string {
  return createHash("sha256")
    .update(JSON.stringify({
      action: params.action,
      organizers: params.organizers.map((organizer) => ({
        userId: organizer.userId,
        displayName: organizer.displayName,
        handle: organizer.handle,
        isPrimary: organizer.isPrimary,
      })),
      registrations: params.registrations.map((registration) => ({
        user_id: registration.user_id,
        registration_status: registration.registration_status,
        registration_source: registration.registration_source,
      })),
    }))
    .digest("hex");
}

function isMissingAtomicCreationRpc(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "42883" || error?.code === "PGRST202" ||
    /create_action_with_relations.*(does not exist|not found)/i.test(error?.message ?? "");
}

export async function persistActionWithRelations(
  supabase: SupabaseClient,
  params: {
    userId: string;
    creationOrigin?: ActionCreationOrigin;
    baseInsert: Record<string, unknown>;
    organizers: ResolvedActionOrganizer[];
    organizerRequirement?: "required" | "optional";
    manualParticipants: ResolvedActionParticipant[];
    clientRequestId?: string;
    personalAiDeclarationId?: string;
    collectiveEnvironmentalLink?: { reportId: string; publishAggregate: boolean };
    organizationLink?: { organizationId: string; siteId: string | null; requestId: string };
  },
): Promise<ActionCreationResult> {
  const registrations = buildInitialActionRegistrationRows({
    actionId: "pending",
    organizers: params.organizers,
    manualParticipants: params.manualParticipants,
  });
  if (params.organizationLink) {
    const capability: unknown = await supabase.rpc("organization_action_creation_enabled");
    const capabilityResult = parseActionSupabaseResult(capability);
    if (capabilityResult.error || capabilityResult.data !== true) {
      throw new ActionCreationPersistenceError(
        "Le rattachement entreprise atomique n’est pas encore disponible; aucune action n’a été créée.",
        capabilityResult.error,
      );
    }
  }
  const aiProjection = params.personalAiDeclarationId
    ? await (await import("@/lib/environmental-impact-estimator/personal-ai-action-projection.server"))
      .getOwnedPersonalAiActionProjection(params.userId, params.personalAiDeclarationId)
    : null;
  if (params.personalAiDeclarationId && !aiProjection) throw new ActionCreationPersistenceError("Bilan IA inaccessible.");
  if (aiProjection) {
    const capability: unknown = await supabase.rpc("personal_ai_action_revision_lock_enabled");
    const result = parseActionSupabaseResult(capability);
    if (result.error || result.data !== true) {
      throw new ActionCreationPersistenceError("Le rattachement scientifique atomique est indisponible.", result.error);
    }
  }
  const action = {
    ...params.baseInsert,
    ...(params.collectiveEnvironmentalLink ? { _collective_environmental_link: { report_id: params.collectiveEnvironmentalLink.reportId, publish_aggregate: params.collectiveEnvironmentalLink.publishAggregate } } : {}),
    ...(aiProjection ? { _personal_ai_link: { declaration_id: params.personalAiDeclarationId, projection: aiProjection.projection } } : {}),
    client_request_id: params.clientRequestId ?? null,
    // This value is assigned at the authenticated server boundary. It is not
    // accepted from the browser payload and the SQL wrapper enforces it again.
    data_provenance: "real" as const,
    ...(params.organizationLink ? {
      _enterprise_organization_link: {
        organization_id: params.organizationLink.organizationId,
        site_id: params.organizationLink.siteId,
        request_id: params.organizationLink.requestId,
      },
    } : {}),
  };
  const fingerprint = params.clientRequestId
    ? buildCreationFingerprint({
        action,
        organizers: params.organizers,
        registrations,
      })
    : null;
  const rawResult: unknown = await supabase.rpc("create_action_with_relations", {
    p_action: aiProjection ? { ...action, _personal_ai_link: {
      declaration_id: params.personalAiDeclarationId, projection: aiProjection.projection, expected_revision: aiProjection.revision,
    } } : action,
    p_organizers: params.organizers.map((organizer) => ({
      organizer_clerk_id: organizer.userId,
      organizer_label: organizer.displayName,
      organizer_handle: organizer.handle,
      is_primary: organizer.isPrimary,
    })),
    p_registrations: registrations,
    p_creator_id: params.userId,
    p_client_request_id: params.clientRequestId ?? null,
    p_client_request_fingerprint: fingerprint,
    p_organizer_required: params.organizerRequirement !== "optional" || params.organizers.length > 0,
    p_creation_origin: params.creationOrigin ?? "native_cleanmymap",
  });
  const result = parseActionSupabaseResult(rawResult);
  if (result.error) {
    if (isMissingAtomicCreationRpc(result.error)) {
      throw new ActionCreationPersistenceError(
        "La migration de création atomique des actions est absente : aucune création non idempotente ne sera tentée.",
        result.error,
      );
    }
    throw result.error;
  }
  const row = parseActionSingleRow(result.data, isCreateActionRpcRow);
  if (!row) {
    throw new ActionCreationPersistenceError(
      "La création atomique de l’action n’a pas renvoyé de référence persistée.",
    );
  }
  return row.replayed ? { id: row.action_id, replayed: true } : { id: row.action_id };
}

export async function resolveCreateActionDrawing(
  payload: CreateActionPayload,
): Promise<ResolvedCreateActionDrawing> {
  const geometryMethod = payload.preparationData?.geometryMethod;
  const activeGeometry = resolveActiveCreateActionGeometry(payload, geometryMethod);
  if (activeGeometry) {
    return {
      drawing: activeGeometry.drawing,
      geometrySource: activeGeometry.source,
      routeGeometry: activeGeometry.operationalRoute?.routes[0]?.geometry ?? null,
      origin: activeGeometry.drawing.coordinates[0] ?? null,
    };
  }

  if (geometryMethod === "location_only") {
    return { drawing: null, geometrySource: null, routeGeometry: null, origin: null };
  }

  throwForUnavailableGeometryMethod(geometryMethod);

  return resolveReconstructedCreateActionDrawing(payload);
}

function resolveActiveCreateActionGeometry(
  payload: CreateActionPayload,
  geometryMethod: ActionGeometryMethod | undefined,
) {
  return resolveFinalActionGeometry({
    geometryMethod,
    gpxDrawing: payload.preparationData?.gpxImport ? payload.manualDrawing : null,
    gpxImport: payload.preparationData?.gpxImport,
    manualDrawing: payload.manualDrawing,
    manualDrawingSource:
      payload.geometrySource === "manual" || payload.geometrySource === "gpx_import"
        ? payload.geometrySource
        : null,
    operationalRoute: payload.preparationData?.operationalRoute,
    operationalRouteVerified: hasCryptographicallyVerifiedPlannerRouteInPreparation(payload.preparationData),
  });
}

async function resolveReconstructedCreateActionDrawing(
  payload: CreateActionPayload,
): Promise<ResolvedCreateActionDrawing> {
  const route = await reconstructActionRoute({
    latitude: payload.latitude,
    longitude: payload.longitude,
    locationLabel: payload.locationLabel,
    departureLocationLabel: payload.departureLocationLabel,
    midpointLocationLabel: payload.preparationData?.midRouteLocationLabel,
    midpointCoordinates: payload.preparationData?.midRouteCoordinates,
    arrivalLocationLabel:
      payload.arrivalLocationLabel ?? payload.preparationData?.zoneCiblePrevue,
    arrivalCoordinates: payload.preparationData?.arrivalCoordinates,
    topology: resolveActionRouteTopology({
      topology: payload.routeTopology ?? payload.preparationData?.routeTopology,
      arrivalLocationLabel:
        payload.arrivalLocationLabel ?? payload.preparationData?.zoneCiblePrevue,
      recordType: payload.recordType ?? "action",
    }),
    durationMinutes: payload.durationMinutes,
    durationMinutesDeclared: payload.preparationData?.durationMinutesDeclared,
    routeTargetDistanceKm: payload.preparationData?.routeTargetDistanceKm,
    routeTargetDistanceSource: payload.preparationData?.routeTargetDistanceSource,
    participantsCount: payload.volunteersCount,
  });
  return route
    ? {
        drawing: route.drawing,
        geometrySource: route.geometrySource,
        routeGeometry: route.routeGeometry,
        origin: route.origin,
        ...(route.simulatedRouteCoverage ? { simulatedRouteCoverage: route.simulatedRouteCoverage } : {}),
      }
    : { drawing: null, geometrySource: null, routeGeometry: null, origin: null };
}

function throwForUnavailableGeometryMethod(
  geometryMethod: ActionGeometryMethod | undefined,
): never | void {
  if (geometryMethod === "manual") {
    throw new ActionRouteReconstructionError({ manualDrawing: ["Un dessin manuel valide est requis pour la source cartographique sélectionnée."] });
  }
  if (geometryMethod === "gpx_import") {
    throw new ActionRouteReconstructionError({ gpxImport: ["Un tracé GPX exploitable est requis pour la source cartographique sélectionnée."] });
  }
  if (geometryMethod === "generator") {
    throw new ActionRouteReconstructionError({ geometryMethod: ["Le parcours opérationnel du générateur est indisponible. Choisissez une autre source."] });
  }
}

type CreateActionParams = {
  userId: string;
  creationOrigin?: ActionCreationOrigin;
  payload: CreateActionPayload;
  organizers: ResolvedActionOrganizer[];
  organizerRequirement?: "required" | "optional";
  manualParticipants?: ResolvedActionParticipant[];
  status?: Exclude<ActionStatus, "cancelled">;
  skipTrainingExamples?: boolean;
  departmentAttribution?: { trust: "trusted"; source: "admin_import" };
  clientRequestId?: string;
};

async function resolveCreateActionDepartment(
  params: CreateActionParams,
  payload: CreateActionPayload,
  persistedGeometry: ReturnType<typeof buildCreateActionGeometry>,
) {
  const resolver = params.departmentAttribution?.trust === "trusted"
    ? resolveTrustedActionDepartmentForPersistence
    : resolveActionDepartmentForPersistence;
  return resolver({
    latitude: payload.latitude,
    longitude: payload.longitude,
    geometry: { kind: persistedGeometry.kind, coordinates: persistedGeometry.coordinates },
    departmentCode: payload.departmentCode,
    departmentName: payload.departmentName,
    regionCountryCode: payload.regionCountryCode,
    regionCode: payload.regionCode,
    regionName: payload.regionName,
    spatiallyChanged: params.departmentAttribution?.trust !== "trusted",
  });
}

async function resolveCreateActionPersistenceContext(
  params: CreateActionParams,
): Promise<{ payload: CreateActionPayload; baseInsert: ReturnType<typeof buildActionInsertPayload> }> {
  const { recordType, routeTopology } = resolveCreateActionRouteTopology(params.payload);
  const preparationData = routeTopology === undefined
    ? { ...(params.payload.preparationData ?? {}) }
    : clearActionRouteArrivalForLoop({ ...(params.payload.preparationData ?? {}), routeTopology }, { recordType, topology: routeTopology });
  const payload: CreateActionPayload = {
    ...params.payload,
    recordType,
    ...(routeTopology ? { routeTopology } : {}),
    arrivalLocationLabel: recordType === "action" && routeTopology === "loop" ? undefined : params.payload.arrivalLocationLabel,
    preparationData,
  };
  const resolvedTarget = routeTopology === undefined ? null : resolveRouteTargetDistance({
    durationMinutes: payload.durationMinutes,
    durationMinutesDeclared: payload.preparationData?.durationMinutesDeclared,
    routeTargetDistanceKm: payload.preparationData?.routeTargetDistanceKm,
    routeTargetDistanceSource: payload.preparationData?.routeTargetDistanceSource,
  });
  const payloadWithRouteTarget: CreateActionPayload = {
    ...payload,
    preparationData: resolvedTarget ? persistResolvedRouteTargetDistance(payload.preparationData ?? {}, resolvedTarget) : payload.preparationData,
  };
  const resolvedDrawing = await resolveCreateActionDrawing(payloadWithRouteTarget);
  const payloadWithCoordinates: CreateActionPayload = {
    ...payloadWithRouteTarget,
    latitude: payload.latitude ?? resolvedDrawing.origin?.[0],
    longitude: payload.longitude ?? resolvedDrawing.origin?.[1],
    preparationData: resolvedDrawing.simulatedRouteCoverage
      ? { ...(payloadWithRouteTarget.preparationData ?? {}), simulatedRouteCoverage: resolvedDrawing.simulatedRouteCoverage }
      : payloadWithRouteTarget.preparationData,
  };
  const finalDrawing = resolvedDrawing.drawing;
  const routeGeometryVerified = Boolean(
    resolvedDrawing.geometrySource === "routed" &&
      resolvedDrawing.routeGeometry &&
      (!payloadWithCoordinates.preparationData?.operationalRoute ||
        hasCryptographicallyVerifiedPlannerRouteInPreparation(payloadWithCoordinates.preparationData)),
  );
  const persistedGeometry = buildCreateActionGeometry(
    payloadWithCoordinates,
    finalDrawing,
    resolvedDrawing.geometrySource,
    resolvedDrawing.routeGeometry,
    routeGeometryVerified,
  );
  const department = await resolveCreateActionDepartment(params, payloadWithCoordinates, persistedGeometry);
  const payloadWithDepartment: CreateActionPayload = {
    ...payloadWithCoordinates,
    departmentCode: department.departmentCode ?? undefined,
    departmentName: department.departmentName ?? undefined,
    regionCountryCode: department.regionCountryCode ?? undefined,
    regionCode: department.regionCode ?? undefined,
    regionName: department.regionName ?? undefined,
  };
  const baseInsert = buildActionInsertPayload({ userId: params.userId, payload: payloadWithDepartment, persistedGeometry, finalDrawing, routeGeometry: resolvedDrawing.routeGeometry, status: params.status });
  return { payload: payloadWithDepartment, baseInsert };
}

export async function createAction(
  supabase: SupabaseClient,
  params: CreateActionParams,
): Promise<ActionCreationResult> {
  if (params.payload.collectiveEnvironmentalLink && (params.payload.personalAiDeclarationId || !params.clientRequestId || params.payload.actionPhase !== "pre_action" || (params.payload.recordType && params.payload.recordType !== "action"))) {
    throw new ActionCreationPersistenceError("Une action ne peut être liée qu’à un seul bilan lors de sa création.");
  }
  if (params.payload.personalAiDeclarationId && (!params.clientRequestId || params.payload.actionPhase !== "pre_action" || (params.payload.recordType && params.payload.recordType !== "action"))) {
    throw new ActionCreationPersistenceError("Le rattachement IA exige une création d’action idempotente.");
  }
  if (params.payload.organizationLink && (!params.clientRequestId || params.payload.recordType === "clean_place" || params.payload.recordType === "spot")) {
    throw new ActionCreationPersistenceError("Le rattachement entreprise exige une création d’action idempotente.");
  }
  params.payload = await resolveCanonicalCreateActionPayload({
    supabase,
    payload: params.payload,
    resolvedOrganizerAccountCount: params.organizers.length,
  });
  const context = await resolveCreateActionPersistenceContext(params);
  const created = await persistActionWithRelations(supabase, {
    userId: params.userId,
    creationOrigin: params.creationOrigin,
    baseInsert: {
      ...context.baseInsert,
      action_phase: context.payload.actionPhase ?? "post_action_complete",
    },
    organizers: params.organizers,
    organizerRequirement: params.organizerRequirement,
    manualParticipants: params.manualParticipants ?? [],
    clientRequestId: params.clientRequestId,
    personalAiDeclarationId: context.payload.personalAiDeclarationId,
    collectiveEnvironmentalLink: context.payload.collectiveEnvironmentalLink,
    organizationLink: context.payload.organizationLink && params.clientRequestId
      ? {
          ...context.payload.organizationLink,
          requestId: organizationLinkRequestId(params.userId, context.payload.organizationLink.organizationId, params.clientRequestId),
        }
      : undefined,
  });

  if (created.replayed) return created;

  await persistCreatedActionPostProcessing(supabase, {
    actionId: created.id,
    payload: context.payload,
    status: params.status,
    skipTrainingExamples: params.skipTrainingExamples || Boolean(context.payload.personalAiDeclarationId || context.payload.collectiveEnvironmentalLink),
  });

  return { id: String(created.id) };
}
