import { getAuthenticatedSupabaseClient, getClerkUserId } from "../../shared/lib/supabase";
import { getStoredMissionOwnerId, bufferPoint, enqueuePendingLinkedMissionReconciliation, removePendingLinkedMissionReconciliation } from "../../shared/lib/storage";
import { reconcileLinkedMission } from "./linked-mission-service";
import { createGpsPointId } from "./gps-point-identity";
import { CLERK_SESSION_REQUIRED_ERROR } from "./tracking-service-errors";
import type { Mission, MissionLocation, MissionLocationInsert, ServiceResult } from "./mission";

export async function executeMissionQuery(operation: () => Promise<{ data: Mission | null; error: Error | null }>, errorPrefix: string): Promise<ServiceResult<Mission>> {
  let data: Mission | null = null;
  let error: Error | null = null;
  try {
    const result = await operation();
    data = result.data;
    error = result.error;
  } catch (requestError) {
    error = requestError instanceof Error ? requestError : new Error("Session Clerk indisponible.");
  }

  if (error || !data) {
    return {
      ok: false,
      error: `${errorPrefix} : ${error?.message ?? "Réponse mission invalide."}`,
    };
  }

  return { ok: true, data };
}

type MissionTerminalStatus = "cancelled" | "completed";

type AuthenticatedSupabaseClient = NonNullable<Awaited<ReturnType<typeof getAuthenticatedSupabaseClient>>>;

export async function updateMissionTerminalStatus(
  client: AuthenticatedSupabaseClient,
  missionId: string,
  status: MissionTerminalStatus,
  errorPrefix: string,
): Promise<ServiceResult<Mission>> {
  return executeMissionQuery(
    async () =>
      client
        .from("missions")
        .update({ status, ended_at: new Date().toISOString() })
        .eq("id", missionId)
        .select()
        .single<Mission>(),
    errorPrefix,
  );
}

export async function cancelMissionAfterStartFailure(missionId: string, ownerId: string): Promise<ServiceResult<Mission> | null> {
  if ((await getClerkUserId()) !== ownerId.trim()) return null;
  const client = await getAuthenticatedSupabaseClient();
  if (!client) return null;
  if ((await getClerkUserId()) !== ownerId.trim()) return null;

  const result = await updateMissionTerminalStatus(
    client,
    missionId,
    "cancelled",
    "Impossible d'annuler la mission interrompue",
  );

  if (!result.ok) {
    console.warn("[TrackingService] Nettoyage de mission échoué :", result.error);
  }
  return result;
}

export async function reconcileCompletedMission(mission: Mission, ownerId: string): Promise<void> {
  if (!mission.action_id) return;
  await enqueuePendingLinkedMissionReconciliation(ownerId, mission.id);
  const handoff = await reconcileLinkedMission(mission.id, ownerId);
  if (handoff.ok || handoff.terminal) {
    await removePendingLinkedMissionReconciliation(ownerId, mission.id);
  } else {
    console.warn("[GPS] Mission finalisée; réconciliation gamification différée.", handoff.error);
  }
}

export async function saveLocationPoint(
  missionId: string,
  location: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    altitude?: number | null;
  },
  recordedAt?: Date,
  ownerId?: string,
): Promise<ServiceResult> {
  const point: MissionLocationInsert = {
    client_point_id: createGpsPointId(),
    mission_id: missionId,
    latitude: location.latitude,
    longitude: location.longitude,
    accuracy_m: location.accuracy ?? null,
    altitude_m: location.altitude ?? null,
    recorded_at: (recordedAt ?? new Date()).toISOString(),
  };

  const resolvedOwnerId = ownerId?.trim() || (await getStoredMissionOwnerId(missionId));
  if (!resolvedOwnerId) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }
  const currentUserId = await getClerkUserId();
  if (currentUserId && currentUserId !== resolvedOwnerId) {
    return {
      ok: false,
      error: `${CLERK_SESSION_REQUIRED_ERROR} Identité Clerk obsolète.`,
    };
  }
  const client = await getAuthenticatedSupabaseClient();
  if (!client) {
    await bufferPoint(resolvedOwnerId, point);
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }
  const verifiedUserId = await getClerkUserId();
  if (verifiedUserId !== resolvedOwnerId) {
    if (!verifiedUserId) {
      await bufferPoint(resolvedOwnerId, point);
      return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
    }
    return {
      ok: false,
      error: `${CLERK_SESSION_REQUIRED_ERROR} Identité Clerk obsolète.`,
    };
  }

  let error: Error | null = null;
  try {
    error = (
      await client.from("gps_points").upsert(point, {
        onConflict: "mission_id,client_point_id",
        ignoreDuplicates: true,
      })
    ).error;
  } catch (requestError) {
    error = requestError instanceof Error ? requestError : new Error("Session Clerk indisponible.");
  }

  if (error) {
    console.warn("[TrackingService] Insert échoué, mise en buffer :", error.message);
    await bufferPoint(resolvedOwnerId, point);
    return { ok: false, error: error.message };
  }

  return { ok: true, data: undefined };
}

export async function getMission(missionId: string): Promise<ServiceResult<Mission>> {
  const client = await getAuthenticatedSupabaseClient();
  if (!client) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }

  return executeMissionQuery(async () => client.from("missions").select("*").eq("id", missionId).single<Mission>(), "Mission introuvable");
}

export async function getMissionTrack(missionId: string): Promise<ServiceResult<MissionLocation[]>> {
  const client = await getAuthenticatedSupabaseClient();
  if (!client) {
    return { ok: false, error: CLERK_SESSION_REQUIRED_ERROR };
  }

  try {
    const result = await client
      .from("gps_points")
      .select("id, client_point_id, mission_id, latitude, longitude, accuracy_m, altitude_m, recorded_at")
      .eq("mission_id", missionId)
      .order("recorded_at", { ascending: true });

    if (result.error) {
      return {
        ok: false,
        error: `Impossible de restaurer le tracé : ${result.error.message}`,
      };
    }

    const points = (result.data ?? []) as MissionLocation[];
    points.sort((first, second) => Date.parse(first.recorded_at) - Date.parse(second.recorded_at));
    return { ok: true, data: points };
  } catch (error) {
    return {
      ok: false,
      error: `Impossible de restaurer le tracé : ${error instanceof Error ? error.message : "erreur inconnue."}`,
    };
  }
}
