import { getAuthenticatedSupabaseClient, getClerkUserId } from "../../shared/lib/supabase";
import { getOrCreateMissionStartRequestId, clearMissionStartRequestId } from "../../shared/lib/storage";
import { createLinkedMission } from "./linked-mission-service";
import { requestTrackingPermissions } from "./tracking-permissions";
import { executeMissionQuery, cancelMissionAfterStartFailure } from "./tracking-service-data";
import { CLERK_SESSION_REQUIRED_ERROR } from "./tracking-service-errors";
import type { Mission, ServiceResult } from "./mission";

export const TERMINAL_MISSION_RETRY_ERROR = "La mission précédente est déjà terminée. Une nouvelle tentative explicite est nécessaire.";

export async function createMission(volunteerId: string, label = "Action bénévole mobile", actionId?: string | null, idempotencyKey?: string): Promise<ServiceResult<Mission>> {
  const normalizedVolunteerId = volunteerId.trim();
  const normalizedLabel = label.trim();

  if (!normalizedVolunteerId) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }
  if ((await getClerkUserId()) !== normalizedVolunteerId) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }

  if (!normalizedLabel) {
    return { ok: false, error: "Libellé de mission requis." };
  }

  if (actionId?.trim()) {
    return createLinkedMission(normalizedLabel, actionId.trim(), idempotencyKey, normalizedVolunteerId);
  }

  const client = await getAuthenticatedSupabaseClient();
  if (!client) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }
  if ((await getClerkUserId()) !== normalizedVolunteerId) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }

  return executeMissionQuery(async () => client.from("missions").insert({ volunteer_id: normalizedVolunteerId, label: normalizedLabel }).select().single<Mission>(), "Impossible de créer la mission");
}

async function startMobileMissionOnce(
  volunteerId: string,
  label: string,
  actionId: string | null | undefined,
  startTracking: (missionId: string, ownerId: string, knownMission?: Mission) => Promise<ServiceResult<Mission>>,
): Promise<ServiceResult<Mission>> {
  const permissionResult = await requestTrackingPermissions();
  if (!permissionResult.ok) return permissionResult;

  const normalizedActionId = actionId?.trim() || null;
  const requestScope = normalizedActionId ? `action:${normalizedActionId}` : null;
  const requestId = requestScope ? await getOrCreateMissionStartRequestId(volunteerId, requestScope) : null;
  if (requestScope && !requestId) {
    return {
      ok: false,
      error: "Une création de mission est déjà en attente pour ce compte.",
    };
  }

  const missionResult = await createMission(volunteerId, label, normalizedActionId, requestId ?? undefined);
  if (!missionResult.ok) return missionResult;

  if (missionResult.data.status === "completed" || missionResult.data.status === "cancelled") {
    if (requestId) await clearMissionStartRequestId(volunteerId, requestId);
    return { ok: false, error: TERMINAL_MISSION_RETRY_ERROR };
  }

  const trackingResult = await startTracking(missionResult.data.id, volunteerId, missionResult.data);
  if (trackingResult.ok) {
    if (requestId) await clearMissionStartRequestId(volunteerId, requestId);
    return trackingResult;
  }

  if (missionResult.data.status !== "pending") return trackingResult;
  const cancellation = await cancelMissionAfterStartFailure(missionResult.data.id, volunteerId);
  if (requestId && cancellation?.ok) await clearMissionStartRequestId(volunteerId, requestId);
  return trackingResult;
}

export function createMobileMissionStarter(
  startTracking: (missionId: string, ownerId: string, knownMission?: Mission) => Promise<ServiceResult<Mission>>,
): (volunteerId: string, label?: string, actionId?: string | null) => Promise<ServiceResult<Mission>> {
  const inFlight = new Map<string, Promise<ServiceResult<Mission>>>();
  return (volunteerId, label = "Action bénévole mobile", actionId) => {
    const scope = `${volunteerId.trim()}:${actionId?.trim() || "unlinked"}`;
    const existing = inFlight.get(scope);
    if (existing) return existing;
    const promise = startMobileMissionOnce(volunteerId, label, actionId, startTracking).finally(() => {
      if (inFlight.get(scope) === promise) inFlight.delete(scope);
    });
    inFlight.set(scope, promise);
    return promise;
  };
}
