import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTION_MEDIA_BUCKET } from "./action-media-contract";
import {
  isMissingMediaStorageObjectError,
  verifyMediaStorageObject,
  type MediaStorageVerification,
} from "../media/media-storage-verification";

export type ActionMediaStorageVerification = MediaStorageVerification;

function storageFailureCode(error: unknown): string {
  if (!error || typeof error !== "object") return "unknown";
  const detail = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  const parts = [detail.statusCode ?? detail.status, detail.code]
    .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
    .map(String);
  return parts.length ? parts.join("/") : "unknown";
}

export async function removeActionMediaObjectIfPresent(
  supabase: SupabaseClient,
  storagePath: string,
): Promise<void> {
  const storage = supabase.storage.from(ACTION_MEDIA_BUCKET);
  const existing = await storage.info(storagePath);
  if (existing.error && !isMissingMediaStorageObjectError(existing.error)) {
    throw new Error("Le stockage de la référence ne peut pas être vérifié.");
  }
  if (existing.error || !existing.data) return;

  const removed = await storage.remove([storagePath]);
  if (removed.error && !isMissingMediaStorageObjectError(removed.error)) {
    throw new Error(`La référence ne peut pas être supprimée du stockage (${storageFailureCode(removed.error)}).`);
  }
}

export async function verifyActionMediaStorageObject(
  supabase: SupabaseClient,
  params: { storagePath: string; sizeBytes: number; mimeType: string; width?: number | null; height?: number | null },
): Promise<ActionMediaStorageVerification> {
  return verifyMediaStorageObject(supabase, { ...params, bucket: ACTION_MEDIA_BUCKET });
}

export async function verifyActionRouteReferenceObject(
  supabase: SupabaseClient,
  params: { storagePath: string; sizeBytes: number; mimeType: string; width?: number | null; height?: number | null },
): Promise<MediaStorageVerification> {
  return verifyMediaStorageObject(supabase, { ...params, bucket: ACTION_MEDIA_BUCKET });
}
