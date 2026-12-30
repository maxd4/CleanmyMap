/**
 * TrackingService — couche métier du suivi GPS.
 */

import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { getAuthenticatedSupabaseClient, getClerkUserId } from "../../shared/lib/supabase";
export { getBackgroundTrackingWarning, EXPO_GO_TRACKING_WARNING, requestTrackingPermissions } from "./tracking-permissions";
import { getStoredMissionId, getStoredActiveMissionContext, getStoredMissionOwnerId, setStoredMissionId, clearStoredMissionId, flushBuffer } from "../../shared/lib/storage";

import { executeMissionQuery, reconcileCompletedMission, updateMissionTerminalStatus } from "./tracking-service-data";
import { createMobileMissionStarter, TERMINAL_MISSION_RETRY_ERROR } from "./tracking-mission-creation";
export { createMission } from "./tracking-mission-creation";
import {
  beginTrackingOperation,
  adoptExistingNativeTracking,
  clearNativeTrackingFor,
  finishTrackingOperation,
  GPS_TASK_NAME,
  GPS_TRACKING_INTERRUPTED_ERROR,
  hasConflictingNativeTrackingOperation,
  isNativeTrackingTaskRegistered,
  isCurrentTrackingOperation,
  restartBackgroundTracking,
  startOrReuseNativeTracking,
  stopStartedTracking,
  stopStaleTrackingOperation,
  withNativeStartLock,
  type TrackingOperationToken,
} from "./tracking-service-native-lock";
export { saveLocationPoint, getMission, getMissionTrack } from "./tracking-service-data";
import { CLERK_SESSION_REQUIRED_ERROR, staleNativeTrackingError } from "./tracking-service-errors";
export { CLERK_SESSION_REQUIRED_ERROR } from "./tracking-service-errors";
import type { Mission, MissionFinalizationStage, ServiceResult } from "./mission";

export { GPS_TASK_NAME, GPS_TRACKING_INTERRUPTED_ERROR } from "./tracking-service-native-lock";

type AuthenticatedSupabaseClient = NonNullable<Awaited<ReturnType<typeof getAuthenticatedSupabaseClient>>>;

async function staleOperationResult(operation: TrackingOperationToken): Promise<ServiceResult<never> | null> {
  return await isCurrentTrackingOperation(operation)
    ? null
    : { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
}

async function currentOwnerMismatch(ownerId: string): Promise<string | null> {
  const currentOwnerId = await getClerkUserId();
  if (currentOwnerId === ownerId) return null;
  return staleNativeTrackingError();
}

async function loadMissionForTracking(
  client: AuthenticatedSupabaseClient,
  missionId: string,
  knownMission?: Mission,
): Promise<ServiceResult<Mission>> {
  if (knownMission) return { ok: true, data: knownMission };
  return executeMissionQuery(
    async () => client.from("missions").select("*").eq("id", missionId).single<Mission>(),
    "Impossible de retrouver la mission",
  );
}

function validateMissionForTracking(mission: Mission, expectedOwnerId: string): ServiceResult<Mission> | null {
  if (mission.volunteer_id && mission.volunteer_id !== expectedOwnerId) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }
  if (mission.status === "completed" || mission.status === "cancelled") {
    return { ok: false, error: TERMINAL_MISSION_RETRY_ERROR };
  }
  if (mission.status !== "pending" && mission.status !== "tracking") {
    return { ok: false, error: "Statut de mission incompatible avec le démarrage GPS." };
  }
  return null;
}

async function activatePendingMission(
  client: AuthenticatedSupabaseClient,
  missionId: string,
  mission: Mission,
): Promise<ServiceResult<Mission>> {
  if (mission.status !== "pending") return { ok: true, data: mission };
  return executeMissionQuery(
    async () => client
      .from("missions")
      .update({ status: "tracking", started_at: new Date().toISOString() })
      .eq("id", missionId)
      .select()
      .single<Mission>(),
    "Impossible de démarrer la mission",
  );
}

async function storeActiveMission(
  operation: TrackingOperationToken,
  ownerId: string,
  missionId: string,
): Promise<ServiceResult<void>> {
  try {
    await setStoredMissionId(ownerId, missionId, () => isCurrentTrackingOperation(operation));
    return { ok: true, data: undefined };
  } catch (error) {
    await stopStartedTracking(operation);
    const staleResult = await staleOperationResult(operation);
    if (staleResult) return staleResult;
    return {
      ok: false,
      error: `Impossible de mémoriser la mission active : ${error instanceof Error ? error.message : "erreur inconnue."}`,
    };
  }
}

async function startTrackingWithOperation(operation: TrackingOperationToken, missionId: string, expectedOwnerId: string, knownMission?: Mission): Promise<ServiceResult<Mission>> {
  const client = await getAuthenticatedSupabaseClient();
  if (!client) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }
  const staleBeforeRead = await staleOperationResult(operation);
  if (staleBeforeRead) return staleBeforeRead;

  const missionResult = await loadMissionForTracking(client, missionId, knownMission);
  if (!missionResult.ok) return missionResult;

  const mission = missionResult.data;
  const missionError = validateMissionForTracking(mission, expectedOwnerId);
  if (missionError) return missionError;
  const staleBeforeStart = await staleOperationResult(operation);
  if (staleBeforeStart) return staleBeforeStart;

  const nativeStartResult = await startOrReuseNativeTracking(operation, missionId, expectedOwnerId);
  if (!nativeStartResult.ok) return nativeStartResult;
  const staleAfterNativeStart = await stopStaleTrackingOperation(operation);
  if (staleAfterNativeStart) return staleAfterNativeStart;

  const activationResult = await activatePendingMission(client, missionId, mission);
  if (!activationResult.ok) {
    await stopStartedTracking(operation);
    return activationResult;
  }
  const staleAfterActivation = await stopStaleTrackingOperation(operation);
  if (staleAfterActivation) return staleAfterActivation;

  const storageResult = await storeActiveMission(operation, expectedOwnerId, missionId);
  if (!storageResult.ok) return storageResult;
  const staleAfterStorage = await stopStaleTrackingOperation(operation);
  if (staleAfterStorage) return staleAfterStorage;

  return { ok: true, data: activationResult.data };
}

export async function startTracking(missionId: string, ownerId: string, knownMission?: Mission): Promise<ServiceResult<Mission>> {
  const expectedOwnerId = ownerId.trim();
  const operation = await beginTrackingOperation(expectedOwnerId, missionId);
  if (!operation) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }
  try {
    return await startTrackingWithOperation(operation, missionId, expectedOwnerId, knownMission);
  } finally {
    finishTrackingOperation(operation);
  }
}

export async function ensureNativeTracking(missionId: string, ownerId: string, knownMission?: Mission): Promise<ServiceResult<Mission>> {
  const expectedOwnerId = ownerId.trim();
  const operation = expectedOwnerId ? await beginTrackingOperation(expectedOwnerId, missionId) : null;
  if (!operation) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }

  try {
    const missionResult = knownMission
      ? { ok: true as const, data: knownMission }
      : await executeMissionQuery(
          async () =>
            (await getAuthenticatedSupabaseClient())?.from("missions").select("*").eq("id", missionId).single<Mission>() ?? {
              data: null,
              error: new Error(CLERK_SESSION_REQUIRED_ERROR),
            },
          "Impossible de retrouver la mission",
        );
    if (!missionResult.ok) return missionResult;

    const mission = missionResult.data;
    if (mission.id !== missionId || mission.volunteer_id !== expectedOwnerId) {
      return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
    }
    if (mission.status !== "tracking") {
      return {
        ok: false,
        error: "Statut de mission incompatible avec la reprise GPS.",
      };
    }
    const staleAfterRegistration = await staleOperationResult(operation);
    if (staleAfterRegistration) return staleAfterRegistration;

    const registrationResult = await isNativeTrackingTaskRegistered();
    if (!registrationResult.ok) return registrationResult;
    const taskRegistered = registrationResult.data;

    const staleAfterContext = await staleOperationResult(operation);
    if (staleAfterContext) return staleAfterContext;

    if (taskRegistered) {
      const activeContext = await getStoredActiveMissionContext();
      const staleAfterContextRead = await staleOperationResult(operation);
      if (staleAfterContextRead) return staleAfterContextRead;
      if (activeContext?.ownerId !== expectedOwnerId || activeContext.missionId !== missionId) {
        return { ok: false, error: GPS_TRACKING_INTERRUPTED_ERROR };
      }
      const staleBeforeAdoption = await staleOperationResult(operation);
      if (staleBeforeAdoption) return staleBeforeAdoption;
      adoptExistingNativeTracking(operation);
      return { ok: true, data: mission };
    }

    const staleBeforeStart = await staleOperationResult(operation);
    if (staleBeforeStart) return staleBeforeStart;
    return await startTrackingWithOperation(operation, missionId, expectedOwnerId, mission);
  } finally {
    finishTrackingOperation(operation);
  }
}

export const startMobileMission = createMobileMissionStarter(startTracking);

export async function stopTracking(missionId: string, onStageChange?: (stage: MissionFinalizationStage) => void, ownerId?: string): Promise<ServiceResult<Mission>> {
  const resolvedOwnerId = ownerId?.trim() || (await getStoredMissionOwnerId(missionId));
  if (!resolvedOwnerId) {
    return {
      ok: false,
      error: `${CLERK_SESSION_REQUIRED_ERROR} Aucun propriétaire local vérifiable.`,
    };
  }
  if ((await getClerkUserId()) !== resolvedOwnerId) {
    return {
      ok: false,
      error: `${CLERK_SESSION_REQUIRED_ERROR} Identité Clerk obsolète.`,
    };
  }

  const stopError = await stopRegisteredTracking(resolvedOwnerId, missionId);
  if (stopError) return resumeAfterFailure(stopError, resolvedOwnerId, missionId);

  const client = await getAuthenticatedSupabaseClient();
  if (!client) {
    return resumeAfterFailure(CLERK_SESSION_REQUIRED_ERROR, resolvedOwnerId, missionId);
  }

  onStageChange?.("synchronizing");
  const flushResult = await flushBuffer(resolvedOwnerId);
  if (flushResult && !flushResult.ok) {
    return resumeAfterFailure(flushResult.error, resolvedOwnerId, missionId);
  }
  if ((await getClerkUserId()) !== resolvedOwnerId) {
    return resumeAfterFailure(`${CLERK_SESSION_REQUIRED_ERROR} Identité Clerk obsolète.`, resolvedOwnerId, missionId);
  }

  onStageChange?.("finalizing");
  const missionResult = await updateMissionTerminalStatus(
    client,
    missionId,
    "completed",
    "Erreur lors de la finalisation",
  );
  if (!missionResult.ok) {
    return resumeAfterFailure(missionResult.error, resolvedOwnerId, missionId);
  }

  await clearStoredMissionId(resolvedOwnerId);
  await reconcileCompletedMission(missionResult.data, resolvedOwnerId);

  return missionResult;
}

async function stopRegisteredTracking(ownerId: string, missionId: string): Promise<string | null> {
  return withNativeStartLock(async () => {
    const initialOwnerError = await currentOwnerMismatch(ownerId);
    if (initialOwnerError) return initialOwnerError;
    try {
      const taskRegistered = await TaskManager.isTaskRegisteredAsync(GPS_TASK_NAME);
      if (!taskRegistered) return null;
      const ownerErrorAfterRegistration = await currentOwnerMismatch(ownerId);
      if (ownerErrorAfterRegistration) return ownerErrorAfterRegistration;
      const activeContext = await getStoredActiveMissionContext();
      if (activeContext?.ownerId !== ownerId || activeContext.missionId !== missionId) {
        return staleNativeTrackingError();
      }
      if (hasConflictingNativeTrackingOperation(ownerId, missionId)) return staleNativeTrackingError();
      const ownerErrorBeforeStop = await currentOwnerMismatch(ownerId);
      if (ownerErrorBeforeStop) return ownerErrorBeforeStop;
      await Location.stopLocationUpdatesAsync(GPS_TASK_NAME);
      clearNativeTrackingFor(ownerId, missionId);
      return null;
    } catch (error) {
      return `Impossible de suspendre le suivi GPS : ${error instanceof Error ? error.message : "erreur inconnue."}`;
    }
  });
}

async function resumeAfterFailure(message: string, ownerId: string, missionId: string): Promise<ServiceResult<never>> {
  const resumeResult = await restartBackgroundTracking(ownerId, missionId);
  const resumeSuffix = resumeResult.ok ? "" : ` ${resumeResult.error}`;
  const normalizedMessage = /[.!?]$/.test(message) ? message : `${message}.`;
  return { ok: false, error: `${normalizedMessage}${resumeSuffix}` };
}

export { getStoredMissionId as restoreActiveTracking };
