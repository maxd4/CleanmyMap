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
  params: { storagePath: string; sizeBytes: number; mimeType: string },
): Promise<ActionMediaStorageVerification> {
  return verifyMediaStorageObject(supabase, { ...params, bucket: ACTION_MEDIA_BUCKET });
}

export async function verifyActionRouteReferenceObject(
  supabase: SupabaseClient,
  params: { storagePath: string; sizeBytes: number; mimeType: string; width?: number | null; height?: number | null },
): Promise<MediaStorageVerification> {
  const metadata = await verifyActionMediaStorageObject(supabase, params);
  if (metadata !== "valid") return metadata;

  const downloaded = await supabase.storage.from(ACTION_MEDIA_BUCKET).download(params.storagePath);
  if (downloaded.error) {
    const details = downloaded.error as { status?: unknown; statusCode?: unknown; code?: unknown };
    return details.status === 404 || details.statusCode === 404 || details.code === "404" || details.code === "not_found"
      ? "missing"
      : "error";
  }
  if (!downloaded.data) return "missing";

  try {
    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    if (bytes.byteLength !== params.sizeBytes) return "invalid";
    if (detectImageMime(bytes) !== params.mimeType) return "invalid";
    return await verifyDecodedImage(bytes, params);
  } catch {
    return "invalid";
  }
}

function detectImageMime(bytes: Uint8Array): string | null {
  if (isJpeg(bytes)) return "image/jpeg";
  if (isPng(bytes)) return "image/png";
  if (isWebp(bytes)) return "image/webp";
  return null;
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8
    && bytes[0] === 0x89
    && asciiSlice(bytes, 1, 4) === "PNG"
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a;
}

function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && asciiSlice(bytes, 0, 4) === "RIFF" && asciiSlice(bytes, 8, 12) === "WEBP";
}

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.slice(start, end));
}

async function verifyDecodedImage(
  bytes: Uint8Array,
  params: { mimeType: string; width?: number | null; height?: number | null },
): Promise<MediaStorageVerification> {
  const { default: sharp } = await import("sharp");
  const image = await sharp(Buffer.from(bytes), { limitInputPixels: 100_000_000, failOn: "error" }).metadata();
  const decodedMime = decodedImageMime(image.format);
  const widthMatches = params.width == null || image.width === params.width;
  const heightMatches = params.height == null || image.height === params.height;
  return decodedMime === params.mimeType && widthMatches && heightMatches ? "valid" : "invalid";
}

function decodedImageMime(format: string | undefined): string | null {
  if (format === "jpeg") return "image/jpeg";
  if (format === "png") return "image/png";
  if (format === "webp") return "image/webp";
  return null;
}
