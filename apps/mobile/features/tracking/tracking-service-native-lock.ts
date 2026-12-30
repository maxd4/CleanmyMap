import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { getClerkUserId, subscribeToClerkIdentityChanges } from "../../shared/lib/supabase";
import { getStoredActiveMissionContext } from "../../shared/lib/storage";
import { backgroundLocationOptions, getBackgroundTrackingWarning } from "./tracking-permissions";
import { CLERK_SESSION_REQUIRED_ERROR, staleNativeTrackingError } from "./tracking-service-errors";
import type { ServiceResult } from "./mission";

export const GPS_TASK_NAME = "GPS_TRACKING";
export const GPS_TRACKING_INTERRUPTED_ERROR = "Le suivi GPS est interrompu. Reprenez explicitement cette mission lorsque le suivi natif est disponible.";

export type TrackingOperationToken = {
  ownerId: string;
  missionId: string;
  operationId: number;
  identityChanged: boolean;
  removeIdentityListener: (() => void) | null;
};

let nativeStartQueue: Promise<void> = Promise.resolve();
let nextTrackingOperationId = 0;
let nativeTrackingOperation: TrackingOperationToken | null = null;
let latestTrackingOperation: TrackingOperationToken | null = null;

export async function withNativeStartLock<T>(work: () => Promise<T>): Promise<T> {
  const previous = nativeStartQueue;
  let release: (() => void) | undefined;
  nativeStartQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await work();
  } finally {
    release?.();
  }
}

async function observeTrackingOwner(): Promise<string | null> {
  return getClerkUserId();
}

export async function beginTrackingOperation(ownerId: string, missionId: string): Promise<TrackingOperationToken | null> {
  if ((await observeTrackingOwner()) !== ownerId) return null;
  if (latestTrackingOperation) latestTrackingOperation.identityChanged = true;
  const operation: TrackingOperationToken = {
    ownerId,
    missionId,
    operationId: ++nextTrackingOperationId,
    identityChanged: false,
    removeIdentityListener: null,
  };
  latestTrackingOperation = operation;

  try {
    if (typeof subscribeToClerkIdentityChanges === "function") {
      operation.removeIdentityListener = subscribeToClerkIdentityChanges((nextOwnerId) => {
        if (nextOwnerId !== operation.ownerId) operation.identityChanged = true;
      });
    }
  } catch {
    // Headless/background runtimes may not expose a configured Clerk instance.
  }

  if ((await observeTrackingOwner()) !== ownerId) {
    operation.identityChanged = true;
    operation.removeIdentityListener?.();
    return null;
  }
  return operation;
}

export async function isCurrentTrackingOperation(operation: TrackingOperationToken): Promise<boolean> {
  if (operation.identityChanged || latestTrackingOperation?.operationId !== operation.operationId) return false;
  const currentOwnerId = await observeTrackingOwner();
  if (currentOwnerId !== operation.ownerId) {
    operation.identityChanged = true;
    return false;
  }
  return true;
}

export function finishTrackingOperation(operation: TrackingOperationToken): void {
  operation.removeIdentityListener?.();
  operation.removeIdentityListener = null;
  if (latestTrackingOperation?.operationId === operation.operationId) latestTrackingOperation = null;
}

async function stopStartedTrackingLocked(operation: TrackingOperationToken): Promise<void> {
  const activeOperation = nativeTrackingOperation;
  if (activeOperation?.operationId !== operation.operationId || activeOperation.ownerId !== operation.ownerId || activeOperation.missionId !== operation.missionId) return;
  try {
    await Location.stopLocationUpdatesAsync(GPS_TASK_NAME);
  } catch (error) {
    console.warn("[TrackingService] Arrêt du GPS après échec impossible :", error instanceof Error ? error.message : error);
  } finally {
    if (nativeTrackingOperation?.operationId === operation.operationId && nativeTrackingOperation.ownerId === operation.ownerId && nativeTrackingOperation.missionId === operation.missionId) {
      nativeTrackingOperation = null;
    }
  }
}

export async function stopStartedTracking(operation: TrackingOperationToken): Promise<void> {
  await withNativeStartLock(() => stopStartedTrackingLocked(operation));
}

export async function stopStaleTrackingOperation(operation: TrackingOperationToken): Promise<ServiceResult<never> | null> {
  if (await isCurrentTrackingOperation(operation)) return null;
  await stopStartedTracking(operation);
  return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
}

export function hasConflictingNativeTrackingOperation(ownerId: string, missionId: string): boolean {
  return Boolean(
    nativeTrackingOperation &&
      latestTrackingOperation?.operationId === nativeTrackingOperation.operationId &&
      (nativeTrackingOperation.ownerId !== ownerId || nativeTrackingOperation.missionId !== missionId),
  );
}

export function adoptExistingNativeTracking(operation: TrackingOperationToken): void {
  nativeTrackingOperation = operation;
}

export function clearNativeTrackingFor(ownerId: string, missionId: string): void {
  if (nativeTrackingOperation?.ownerId === ownerId && nativeTrackingOperation.missionId === missionId) {
    nativeTrackingOperation = null;
  }
}

export async function isNativeTrackingTaskRegistered(): Promise<ServiceResult<boolean>> {
  try {
    return { ok: true, data: await TaskManager.isTaskRegisteredAsync(GPS_TASK_NAME) };
  } catch (error) {
    return {
      ok: false,
      error: `Impossible de vérifier le suivi GPS natif : ${error instanceof Error ? error.message : "erreur inconnue."}`,
    };
  }
}

export async function startOrReuseNativeTracking(
  operation: TrackingOperationToken,
  missionId: string,
  ownerId: string,
): Promise<ServiceResult<boolean>> {
  return withNativeStartLock(async () => {
    if (!(await isCurrentTrackingOperation(operation))) return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };

    const registrationResult = await isNativeTrackingTaskRegistered();
    if (!registrationResult.ok) return registrationResult;
    const taskRegistered = registrationResult.data;
    if (!(await isCurrentTrackingOperation(operation))) return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };

    if (taskRegistered) {
      const activeContext = await getStoredActiveMissionContext();
      if (!(await isCurrentTrackingOperation(operation))) return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
      if (activeContext?.ownerId !== ownerId || activeContext.missionId !== missionId) {
        return { ok: false, error: GPS_TRACKING_INTERRUPTED_ERROR };
      }
      if (!(await isCurrentTrackingOperation(operation))) return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
      nativeTrackingOperation = operation;
      return { ok: true, data: false };
    }

    const trackingWarning = getBackgroundTrackingWarning();
    if (trackingWarning) return { ok: false, error: trackingWarning };
    if (!(await isCurrentTrackingOperation(operation))) return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };

    try {
      nativeTrackingOperation = operation;
      await Location.startLocationUpdatesAsync(GPS_TASK_NAME, backgroundLocationOptions());
      if (!(await isCurrentTrackingOperation(operation))) {
        await stopStartedTrackingLocked(operation);
        return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
      }
      return { ok: true, data: true };
    } catch (error) {
      if (nativeTrackingOperation?.operationId === operation.operationId) nativeTrackingOperation = null;
      return {
        ok: false,
        error: `Impossible de démarrer le suivi GPS : ${error instanceof Error ? error.message : "erreur inconnue."}`,
      };
    }
  });
}

export async function restartBackgroundTracking(ownerId: string, missionId: string): Promise<ServiceResult> {
  const trackingWarning = getBackgroundTrackingWarning();
  if (trackingWarning) return { ok: false, error: trackingWarning };

  return withNativeStartLock(async () => {
    if ((await getClerkUserId()) !== ownerId) return { ok: false, error: staleNativeTrackingError() };
    const activeContext = await getStoredActiveMissionContext();
    if (activeContext?.ownerId !== ownerId || activeContext.missionId !== missionId) {
      return { ok: false, error: staleNativeTrackingError() };
    }
    if (hasConflictingNativeTrackingOperation(ownerId, missionId)) return { ok: false, error: staleNativeTrackingError() };
    if ((await getClerkUserId()) !== ownerId) return { ok: false, error: staleNativeTrackingError() };

    const operation: TrackingOperationToken = {
      ownerId,
      missionId,
      operationId: ++nextTrackingOperationId,
      identityChanged: false,
      removeIdentityListener: null,
    };
    nativeTrackingOperation = operation;
    try {
      await Location.startLocationUpdatesAsync(GPS_TASK_NAME, backgroundLocationOptions());
      if ((await getClerkUserId()) !== ownerId) {
        await Location.stopLocationUpdatesAsync(GPS_TASK_NAME);
        nativeTrackingOperation = null;
        return { ok: false, error: staleNativeTrackingError() };
      }
      return { ok: true, data: undefined };
    } catch (error) {
      if (nativeTrackingOperation?.operationId === operation.operationId) nativeTrackingOperation = null;
      return {
        ok: false,
        error: `Impossible de reprendre le suivi GPS : ${error instanceof Error ? error.message : "erreur inconnue."}`,
      };
    }
  });
}
