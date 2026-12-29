import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionPermissionIdentity } from "@/lib/actions/permissions";
import {
  ACTION_MEDIA_ALLOWED_MIME_TYPES,
  ACTION_MEDIA_BUCKET,
  ACTION_MEDIA_MAX_MEDIA,
  ACTION_MEDIA_MAX_SIZE_BYTES,
  ACTION_ROUTE_REFERENCE_MAX_MEDIA,
  ACTION_MEDIA_SIGNED_URL_TTL_SECONDS,
  type ActionMediaMimeType,
  type ActionMediaRecord,
  type ActionMediaReadItem,
  type ActionMediaPurpose,
} from "./action-media-contract";
import { removeActionMediaObjectIfPresent, verifyActionMediaStorageObject, verifyActionRouteReferenceObject } from "./action-media-storage";
import { isMissingMediaStorageObjectError } from "../media/media-storage-verification";
import { mapCommonMediaRecord } from "../media/media-record-mapper";
import { validateMediaUploadInput } from "../media/media-upload-validation";
import { assertActionAccess } from "./action-media-access";
import { ActionMediaError, storageError } from "./action-media-errors";
import {
  markActionMediaFailedIfCurrent,
  markActionMediaReady,
  isRemovedRouteReference,
  prepareRetryState,
  type ActionMediaReadyResult,
  type ActionMediaRow,
} from "./action-media-transitions";

export type { ActionMediaReadyResult } from "./action-media-transitions";
export { ActionMediaError } from "./action-media-errors";
export { removeActionRouteReference } from "./action-media-route-reference-removal";

export type ActionMediaUploadIntent = {
  mediaId: string;
  bucket: typeof ACTION_MEDIA_BUCKET;
  path: string;
  token: string;
  uploadState: "pending";
};

export function validateActionMediaInput(input: {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  sortOrder?: number;
  clientUploadId: string;
}): asserts input is {
  originalName: string;
  mimeType: ActionMediaMimeType;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  sortOrder?: number;
  clientUploadId: string;
} {
  validateMediaUploadInput(input, {
    allowedMimeTypes: ACTION_MEDIA_ALLOWED_MIME_TYPES,
    maxSizeBytes: ACTION_MEDIA_MAX_SIZE_BYTES,
    createError: (message) => new ActionMediaError(message, "validation"),
  });
}

function extensionForMimeType(mimeType: ActionMediaMimeType): string {
  return mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
}

export function buildActionMediaPath(
  actionId: string,
  mediaId: string,
  mimeType: ActionMediaMimeType,
): string {
  return `${actionId}/${mediaId}.${extensionForMimeType(mimeType)}`;
}

function toRecord(row: ActionMediaRow): ActionMediaRecord {
  return {
    ...mapCommonMediaRecord(row),
    actionId: row.action_id,
    purpose: row.purpose ?? "report_photo",
  };
}

async function verifyStoredActionMediaObject(
  supabase: SupabaseClient,
  row: ActionMediaRow,
): Promise<void> {
  const verification = row.purpose === "route_reference"
    ? await verifyActionRouteReferenceObject(supabase, {
      storagePath: row.storage_path,
      sizeBytes: row.size_bytes,
      mimeType: row.mime_type,
      width: row.width,
      height: row.height,
    })
    : await verifyActionMediaStorageObject(supabase, {
      storagePath: row.storage_path,
      sizeBytes: row.size_bytes,
      mimeType: row.mime_type,
      width: row.width,
      height: row.height,
    });
  if (verification === "missing") {
    throw new ActionMediaError("La photo n'a pas été reçue par le stockage.", "storage_missing");
  }
  if (verification === "invalid") {
    throw new ActionMediaError(
      "Les propriétés de la photo reçue ne correspondent pas aux métadonnées enregistrées.",
      "storage_invalid",
    );
  }
  if (verification === "error") {
    throw new ActionMediaError("Le stockage ne peut pas être vérifié pour le moment.", "storage_error");
  }
}

const transitionDependencies = {
  storageError,
  verifyStoredActionMediaObject,
  toRecord,
};

function assertImmutableRetryMetadata(
  actionId: string,
  row: ActionMediaRow,
  params: {
    userId: string;
    clientUploadId: string;
    purpose?: ActionMediaPurpose;
    originalName: string;
    mimeType: ActionMediaMimeType;
    sizeBytes: number;
    width?: number | null;
    height?: number | null;
    sortOrder?: number;
  },
): void {
  if (
    row.storage_bucket !== ACTION_MEDIA_BUCKET ||
    row.storage_path !== buildActionMediaPath(actionId, row.id, row.mime_type)
  ) {
    throw new ActionMediaError("Le chemin photo enregistré est invalide.", "storage_invalid");
  }

  const matches =
    row.action_id === actionId &&
    row.created_by_clerk_id === params.userId &&
    row.client_upload_id === params.clientUploadId.trim() &&
    (row.purpose ?? "report_photo") === (params.purpose ?? "report_photo") &&
    row.original_name === params.originalName.trim() &&
    row.mime_type === params.mimeType &&
    row.size_bytes === params.sizeBytes &&
    row.width === (params.width ?? null) &&
    row.height === (params.height ?? null) &&
    (params.sortOrder === undefined || row.sort_order === params.sortOrder);
  if (!matches) {
    throw new ActionMediaError(
      "Cette nouvelle tentative ne correspond pas aux métadonnées initiales de la photo.",
      "conflict",
    );
  }
}

type ActionMediaUploadParams = {
  userId: string;
  identity: ActionPermissionIdentity | null;
  actionId: string;
  originalName: string;
  mimeType: ActionMediaMimeType;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  sortOrder?: number;
  clientUploadId: string;
  purpose?: ActionMediaPurpose;
};

async function findExistingActionMedia(
  supabase: SupabaseClient,
  params: ActionMediaUploadParams,
): Promise<ActionMediaRow | null> {
  const result = await supabase
    .from("action_media")
    .select("*")
    .eq("action_id", params.actionId)
    .eq("created_by_clerk_id", params.userId)
    .eq("purpose", params.purpose ?? "report_photo")
    .eq("client_upload_id", params.clientUploadId.trim())
    .maybeSingle();
  if (result.error) throw storageError("La photo ne peut pas être préparée.");
  return result.data ? result.data as ActionMediaRow : null;
}

async function insertNewActionMedia(
  supabase: SupabaseClient,
  params: ActionMediaUploadParams,
): Promise<{ row: ActionMediaRow; inserted: boolean }> {
  const active = await supabase
    .from("action_media")
    .select("id", { count: "exact", head: true })
    .eq("action_id", params.actionId)
    .eq("purpose", params.purpose ?? "report_photo")
    .in("upload_state", ["pending", "ready"]);
  if (active.error) throw storageError("Le quota photo ne peut pas être vérifié.");
  const limit = params.purpose === "route_reference" ? ACTION_ROUTE_REFERENCE_MAX_MEDIA : ACTION_MEDIA_MAX_MEDIA;
  if ((active.count ?? 0) >= limit) {
    throw new ActionMediaError("Cette action contient déjà le nombre maximal de médias pour cette finalité.", "limit_reached");
  }

  const mediaId = globalThis.crypto?.randomUUID?.();
  if (!mediaId) throw storageError("Impossible de générer l'identifiant photo.");
  const insert = await supabase
    .from("action_media")
    .insert({
      id: mediaId,
      action_id: params.actionId,
      created_by_clerk_id: params.userId,
      client_upload_id: params.clientUploadId.trim(),
      purpose: params.purpose ?? "report_photo",
      storage_bucket: ACTION_MEDIA_BUCKET,
      storage_path: buildActionMediaPath(params.actionId, mediaId, params.mimeType),
      original_name: params.originalName.trim(),
      mime_type: params.mimeType,
      size_bytes: params.sizeBytes,
      width: params.width ?? null,
      height: params.height ?? null,
      sort_order: params.sortOrder ?? 0,
      upload_state: "pending",
    })
    .select("*")
    .single();
  if (!insert.error && insert.data) return { row: insert.data as ActionMediaRow, inserted: true };
  const concurrent = await findExistingActionMedia(supabase, params);
  if (!concurrent) throw storageError("La photo ne peut pas être enregistrée.");
  return { row: concurrent, inserted: false };
}

async function resolveActionMediaRow(
  supabase: SupabaseClient,
  params: ActionMediaUploadParams,
): Promise<{ row: ActionMediaRow; isRetry: boolean }> {
  const existing = await findExistingActionMedia(supabase, params);
  if (existing) return { row: existing, isRetry: true };
  const inserted = await insertNewActionMedia(supabase, params);
  return { row: inserted.row, isRetry: !inserted.inserted };
}

async function resolveRetryUploadState(
  supabase: SupabaseClient,
  row: ActionMediaRow,
  params: ActionMediaUploadParams,
): Promise<{ row: ActionMediaRow; ready: { mediaId: string; uploadState: "ready" } | null }> {
  assertImmutableRetryMetadata(params.actionId, row, params);
  if (isRemovedRouteReference(row)) {
    throw new ActionMediaError("La référence d’itinéraire a été désactivée et ne peut pas être réactivée.", "conflict");
  }
  if (row.upload_state === "ready") {
    await verifyStoredActionMediaObject(supabase, row);
    return { row, ready: { mediaId: row.id, uploadState: "ready" } };
  }
  try {
    await verifyStoredActionMediaObject(supabase, row);
    const ready = await markActionMediaReady(supabase, row, transitionDependencies);
    return { row, ready: { mediaId: ready.media.id, uploadState: "ready" } };
  } catch (error) {
    if (!(error instanceof ActionMediaError) || error.code !== "storage_missing") throw error;
  }
  const prepared = await prepareRetryState(supabase, row, transitionDependencies);
  if ("media" in prepared) return { row, ready: { mediaId: prepared.media.id, uploadState: "ready" } };
  return { row: prepared, ready: null };
}

async function createSignedActionMediaUpload(
  supabase: SupabaseClient,
  row: ActionMediaRow,
): Promise<ActionMediaUploadIntent | { mediaId: string; uploadState: "ready" }> {
  let signedUpload: { data: { token?: string } | null; error: unknown };
  try {
    signedUpload = await supabase.storage.from(ACTION_MEDIA_BUCKET).createSignedUploadUrl(row.storage_path);
  } catch (error) {
    signedUpload = { data: null, error };
  }
  if (signedUpload.error || !signedUpload.data?.token) {
    const ready = await markActionMediaFailedIfCurrent(supabase, row, "signed_upload_failed", transitionDependencies);
    if (ready) return { mediaId: ready.media.id, uploadState: "ready" };
    throw storageError("La photo ne peut pas recevoir son accès d'upload.");
  }
  return { mediaId: row.id, bucket: ACTION_MEDIA_BUCKET, path: row.storage_path, token: signedUpload.data.token, uploadState: "pending" };
}

export async function createActionMediaUploadIntent(
  supabase: SupabaseClient,
  params: Omit<ActionMediaUploadParams, "mimeType"> & { mimeType: string },
): Promise<ActionMediaUploadIntent | { mediaId: string; uploadState: "ready" }> {
  validateActionMediaInput(params);
  await assertActionAccess({ supabase, ...params, purpose: params.purpose ?? "report_photo" });
  const normalizedParams = params as ActionMediaUploadParams;
  const resolved = await resolveActionMediaRow(supabase, normalizedParams);
  let row = resolved.row;

  if (resolved.isRetry) {
    const retry = await resolveRetryUploadState(supabase, row, normalizedParams);
    if (retry.ready) return retry.ready;
    row = retry.row;
  }
  return createSignedActionMediaUpload(supabase, row);
}

export async function finalizeActionMedia(
  supabase: SupabaseClient,
  params: {
    userId: string;
    identity: ActionPermissionIdentity | null;
    actionId: string;
    mediaId: string;
  },
): Promise<ActionMediaReadyResult> {
  const result = await supabase
    .from("action_media")
    .select("*")
    .eq("id", params.mediaId)
    .eq("action_id", params.actionId)
    .maybeSingle();
  if (result.error) throw storageError("La photo ne peut pas être finalisée.");
  if (!result.data) throw new ActionMediaError("Photo introuvable.", "not_found");
  const row = result.data as ActionMediaRow;
  await assertActionAccess({ supabase, ...params, purpose: row.purpose ?? "report_photo" });
  if (isRemovedRouteReference(row)) {
    try {
      await removeActionMediaObjectIfPresent(supabase, row.storage_path);
    } catch {
      if (row.failure_reason === "user_removed") {
        const cleanup = await supabase.from("action_media").update({ failure_reason: "user_removed_pending_cleanup" })
          .eq("id", row.id).eq("action_id", params.actionId).eq("purpose", "route_reference")
          .eq("upload_state", "failed").eq("failure_reason", "user_removed").select("id").maybeSingle();
        if (cleanup.error) throw storageError("La référence reste désactivée, mais son nettoyage Storage est à réessayer.");
      }
      throw storageError("La référence reste désactivée, mais son nettoyage Storage a échoué. Réessayez.");
    }
    throw new ActionMediaError("La référence d’itinéraire a été désactivée et ne peut pas être réactivée.", "conflict");
  }
  if (row.storage_bucket !== ACTION_MEDIA_BUCKET) {
    throw new ActionMediaError("Le bucket photo est invalide.", "validation");
  }
  const expectedPath = buildActionMediaPath(params.actionId, row.id, row.mime_type);
  if (row.storage_path !== expectedPath) {
    throw new ActionMediaError("Le chemin photo est invalide.", "storage_invalid");
  }
  if (row.upload_state === "ready") {
    await verifyStoredActionMediaObject(supabase, row);
    return { media: toRecord(row), alreadyReady: true };
  }

  try {
    await verifyStoredActionMediaObject(supabase, row);
  } catch (error) {
    if (error instanceof ActionMediaError && error.code === "storage_missing") {
      const ready = await markActionMediaFailedIfCurrent(
        supabase,
        row,
        "object_missing",
        transitionDependencies,
      );
      if (ready) return ready;
    } else if (error instanceof ActionMediaError && error.code === "storage_invalid") {
      const ready = await markActionMediaFailedIfCurrent(
        supabase,
        row,
        "object_metadata_mismatch",
        transitionDependencies,
      );
      if (ready) return ready;
    }
    throw error;
  }

  return markActionMediaReady(supabase, row, transitionDependencies);
}

export async function listActionMedia(
  supabase: SupabaseClient,
  params: {
    actionId: string;
    userId: string;
    identity: ActionPermissionIdentity | null;
    purpose?: ActionMediaPurpose;
  },
): Promise<ActionMediaReadItem[]> {
  const purpose = params.purpose ?? "report_photo";
  await assertActionAccess({ supabase, ...params, purpose });
  let mediaQuery = supabase
    .from("action_media")
    .select("*")
    .eq("action_id", params.actionId)
    .eq("purpose", purpose);
  mediaQuery = purpose === "route_reference"
    ? mediaQuery.in("upload_state", ["ready", "failed"])
    : mediaQuery.eq("upload_state", "ready");
  const mediaResult = await mediaQuery.order("sort_order", { ascending: true }).order("created_at", { ascending: true });
  if (mediaResult.error) throw storageError("Les photos ne peuvent pas être chargées.");

  const items: ActionMediaReadItem[] = [];
  for (const rawRow of (mediaResult.data ?? []) as ActionMediaRow[]) {
    if (purpose === "route_reference" && rawRow.upload_state !== "ready" && !isRemovedRouteReference(rawRow)) continue;
    const row = toRecord(rawRow);
    if (rawRow.upload_state === "failed" && isRemovedRouteReference(rawRow)) {
      if (rawRow.failure_reason === "user_removed") {
        const object = await supabase.storage.from(ACTION_MEDIA_BUCKET).info(rawRow.storage_path);
        if ((!object.error && !object.data) || isMissingMediaStorageObjectError(object.error)) continue;
      }
      items.push({ ...row, signedUrl: "", cleanupPending: true });
      continue;
    }
    const signed = await supabase.storage
      .from(ACTION_MEDIA_BUCKET)
      .createSignedUrl(row.storagePath, ACTION_MEDIA_SIGNED_URL_TTL_SECONDS);
    if (signed.error || !signed.data?.signedUrl) {
      throw storageError("Une URL photo ne peut pas être générée.");
    }
    items.push({ ...row, signedUrl: signed.data.signedUrl });
  }
  return items;
}
