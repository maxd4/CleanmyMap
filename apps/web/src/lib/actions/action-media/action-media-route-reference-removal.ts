import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionPermissionIdentity } from "@/lib/actions/permissions";
import { removeActionMediaObjectIfPresent } from "./action-media-storage";
import { isRemovedRouteReference, type ActionMediaRow } from "./action-media-transitions";
import { assertActionAccess } from "./action-media-access";
import { ActionMediaError, storageError } from "./action-media-errors";

export async function removeActionRouteReference(
  supabase: SupabaseClient,
  params: { actionId: string; mediaId: string; userId: string; identity: ActionPermissionIdentity | null },
): Promise<void> {
  const row = await loadRouteReferenceForRemoval(supabase, params);
  if (await markRouteReferenceRemovalPending(supabase, row, params.actionId)) return;
  await removeRouteReferenceStorageObject(supabase, row, params.actionId);
  await confirmRouteReferenceRemoval(supabase, row, params.actionId);
}

async function loadRouteReferenceForRemoval(
  supabase: SupabaseClient,
  params: { actionId: string; mediaId: string; userId: string; identity: ActionPermissionIdentity | null },
): Promise<ActionMediaRow> {
  await assertActionAccess({ supabase, ...params, purpose: "route_reference" });
  const result = await supabase.from("action_media").select("*")
    .eq("id", params.mediaId).eq("action_id", params.actionId)
    .eq("purpose", "route_reference").maybeSingle();
  if (result.error) throw storageError("La référence d’itinéraire ne peut pas être vérifiée.");
  if (!result.data) throw new ActionMediaError("Référence introuvable.", "not_found");
  const row = result.data as ActionMediaRow;
  if (row.upload_state === "failed" && !isRemovedRouteReference(row)) {
    throw new ActionMediaError("Cette référence n’est pas supprimable dans son état actuel.", "conflict");
  }
  return row;
}

async function markRouteReferenceRemovalPending(
  supabase: SupabaseClient,
  row: ActionMediaRow,
  actionId: string,
): Promise<boolean> {
  if (row.upload_state === "failed") return false;
  let query = supabase.from("action_media")
    .update({ upload_state: "failed", failure_reason: "user_removed_pending_cleanup" })
    .eq("id", row.id).eq("action_id", actionId).eq("purpose", "route_reference")
    .eq("upload_state", row.upload_state);
  query = row.failure_reason == null
    ? query.is("failure_reason", null)
    : query.eq("failure_reason", row.failure_reason);
  const tombstone = await query.select("id").maybeSingle();
  if (tombstone.error) throw storageError("La suppression de la référence n’a pas pu être enregistrée.");
  if (tombstone.data) return false;
  const latest = await readRouteReferenceRemovalState(supabase, row.id, actionId);
  if (latest?.upload_state === "failed" && latest.failure_reason === "user_removed") return true;
  if (latest?.upload_state === "failed" && latest.failure_reason === "user_removed_pending_cleanup") return false;
  throw new ActionMediaError("La référence a changé pendant sa suppression. Réessayez.", "conflict");
}

async function readRouteReferenceRemovalState(
  supabase: SupabaseClient,
  mediaId: string,
  actionId: string,
): Promise<{ upload_state: string | null; failure_reason: string | null } | null> {
  const result = await supabase.from("action_media").select("upload_state, failure_reason")
    .eq("id", mediaId).eq("action_id", actionId).eq("purpose", "route_reference").maybeSingle();
  if (result.error) throw storageError("L’état de suppression ne peut pas être vérifié.");
  return result.data;
}

async function removeRouteReferenceStorageObject(
  supabase: SupabaseClient,
  row: ActionMediaRow,
  actionId: string,
): Promise<void> {
  try {
    await removeActionMediaObjectIfPresent(supabase, row.storage_path);
  } catch (error) {
    await restoreRetryableRouteReferenceRemoval(supabase, row, actionId);
    const detail = error instanceof Error ? error.message : "unknown storage failure";
    throw storageError(`La référence est désactivée, mais son nettoyage du stockage a échoué. Réessayez. (${detail})`);
  }
}

async function restoreRetryableRouteReferenceRemoval(
  supabase: SupabaseClient,
  row: ActionMediaRow,
  actionId: string,
): Promise<void> {
  if (row.failure_reason !== "user_removed") return;
  const result = await supabase.from("action_media").update({ failure_reason: "user_removed_pending_cleanup" })
    .eq("id", row.id).eq("action_id", actionId).eq("purpose", "route_reference")
    .eq("upload_state", "failed").eq("failure_reason", "user_removed").select("id").maybeSingle();
  if (result.error) throw storageError("La référence reste désactivée, mais son nettoyage Storage est à réessayer.");
}

async function confirmRouteReferenceRemoval(
  supabase: SupabaseClient,
  row: ActionMediaRow,
  actionId: string,
): Promise<void> {
  const completed = await supabase.from("action_media").update({ failure_reason: "user_removed" })
    .eq("id", row.id).eq("action_id", actionId).eq("purpose", "route_reference")
    .eq("upload_state", "failed").eq("failure_reason", "user_removed_pending_cleanup").select("id").maybeSingle();
  if (completed.error) throw storageError("L’image est supprimée du stockage, mais le nettoyage reste à confirmer. Réessayez.");
  if (completed.data) return;
  const latest = await readRouteReferenceRemovalState(supabase, row.id, actionId);
  if (latest?.upload_state !== "failed" || latest.failure_reason !== "user_removed") {
    throw storageError("L’image a été supprimée du stockage, mais le nettoyage reste à confirmer. Réessayez.");
  }
}
