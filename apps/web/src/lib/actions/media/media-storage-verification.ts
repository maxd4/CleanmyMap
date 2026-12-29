import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_MEDIA_STORAGE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_MEDIA_STORAGE_PIXELS = 100_000_000;
const MIME_EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

type MediaStorageObjectInfo = {
  version?: string | null;
  size?: number | string | null;
  contentType?: string | null;
  metadata?: Record<string, unknown> | null;
};

type MediaStorageVerificationParams = {
  bucket: string;
  storagePath: string;
  sizeBytes: number;
  mimeType: string;
  width?: number | null;
  height?: number | null;
};

export type MediaStorageVerification = "valid" | "missing" | "invalid" | "error";

export function isMissingMediaStorageObjectError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  return (
    candidate.status === 404 ||
    candidate.statusCode === 404 ||
    candidate.code === "404" ||
    candidate.code === "not_found" ||
    candidate.code === "NoSuchKey"
  );
}

function storageMimeType(data: MediaStorageObjectInfo): string | null {
  const value = data.metadata?.mimetype ?? data.metadata?.contentType ?? data.contentType;
  return typeof value === "string" && value.trim() ? value.trim().toLowerCase() : null;
}

function storageSizeBytes(data: MediaStorageObjectInfo): number | null {
  const value = data.metadata?.size ?? data.size;
  const size = typeof value === "number" ? value : Number(value);
  return Number.isInteger(size) && size > 0 ? size : null;
}

function hasValidRequest(params: MediaStorageVerificationParams): boolean {
  const expectedExtension = MIME_EXTENSIONS[params.mimeType as keyof typeof MIME_EXTENSIONS];
  return Boolean(expectedExtension)
    && params.storagePath.toLowerCase().endsWith(`.${expectedExtension}`)
    && Number.isInteger(params.sizeBytes)
    && params.sizeBytes > 0
    && params.sizeBytes <= MAX_MEDIA_STORAGE_SIZE_BYTES;
}

function bytesMatchSignature(bytes: Uint8Array, mimeType: string): boolean {
  if (mimeType === "image/jpeg") {
    return hasBytesAt(bytes, 0, [0xff, 0xd8, 0xff])
      && hasBytesAt(bytes, bytes.length - 2, [0xff, 0xd9]);
  }
  if (mimeType === "image/png") {
    return hasBytesAt(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      && hasBytesAt(bytes, bytes.length - 12, [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  }
  return mimeType === "image/webp"
    && hasBytesAt(bytes, 0, [0x52, 0x49, 0x46, 0x46])
    && readUint32Le(bytes, 4) === bytes.length - 8
    && hasBytesAt(bytes, 8, [0x57, 0x45, 0x42, 0x50]);
}

function hasBytesAt(bytes: Uint8Array, offset: number, signature: readonly number[]): boolean {
  if (offset < 0 || offset + signature.length > bytes.length) return false;
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) return false;
  }
  return true;
}

export function readUint32Le(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0)
    | ((bytes[offset + 1] ?? 0) << 8)
    | ((bytes[offset + 2] ?? 0) << 16)
    | ((bytes[offset + 3] ?? 0) << 24)) >>> 0;
}

function decodedMimeType(format: string | undefined): string | null {
  if (format === "jpeg") return "image/jpeg";
  if (format === "png") return "image/png";
  if (format === "webp") return "image/webp";
  return null;
}

function dimensionsMatch(
  metadata: { width?: number; height?: number; pages?: number },
  params: MediaStorageVerificationParams,
): boolean {
  const { width, height } = metadata;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width === undefined || height === undefined) return false;
  return width >= 1
    && height >= 1
    && width * height <= MAX_MEDIA_STORAGE_PIXELS
    && (metadata.pages ?? 1) === 1
    && (params.width == null || width === params.width)
    && (params.height == null || height === params.height);
}

async function verifyDecodedImage(
  bytes: Uint8Array,
  params: MediaStorageVerificationParams,
  sharp: typeof import("sharp")["default"],
): Promise<boolean> {
  const options = { limitInputPixels: MAX_MEDIA_STORAGE_PIXELS, failOn: "warning" as const };
  const metadata = await sharp(Buffer.from(bytes), options).metadata();
  if (decodedMimeType(metadata.format) !== params.mimeType || !dimensionsMatch(metadata, params)) return false;

  await sharp(Buffer.from(bytes), options)
    .resize({ width: 1, height: 1, fit: "inside", withoutEnlargement: true })
    .raw()
    .toBuffer();
  return true;
}

async function readVerifiedObjectBytes(
  storage: ReturnType<SupabaseClient["storage"]["from"]>,
  params: MediaStorageVerificationParams,
  version: string,
): Promise<{ status: "ready"; bytes: Uint8Array } | { status: MediaStorageVerification }> {
  const downloaded = await storage.download(params.storagePath, { versionId: version });
  if (downloaded.error) return { status: isMissingMediaStorageObjectError(downloaded.error) ? "missing" : "error" };
  if (!downloaded.data) return { status: "missing" };

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  } catch {
    return { status: "error" };
  }
  return bytes.byteLength === params.sizeBytes && bytesMatchSignature(bytes, params.mimeType)
    ? { status: "ready", bytes }
    : { status: "invalid" };
}

async function getObjectVersion(
  storage: ReturnType<SupabaseClient["storage"]["from"]>,
  storagePath: string,
): Promise<{ status: "ready"; data: MediaStorageObjectInfo; version: string } | { status: MediaStorageVerification }> {
  const response = await storage.info(storagePath);
  if (response.error) return { status: isMissingMediaStorageObjectError(response.error) ? "missing" : "error" };
  if (!response.data) return { status: "missing" };

  const data = response.data as MediaStorageObjectInfo;
  const version = typeof data.version === "string" ? data.version.trim() : "";
  return version ? { status: "ready", data, version } : { status: "error" };
}

export async function verifyMediaStorageObject(
  supabase: SupabaseClient,
  params: MediaStorageVerificationParams,
): Promise<MediaStorageVerification> {
  if (!hasValidRequest(params)) return "invalid";
  const storage = supabase.storage.from(params.bucket);
  const initial = await getObjectVersion(storage, params.storagePath);
  if (initial.status !== "ready") return initial.status;
  if (storageSizeBytes(initial.data) !== params.sizeBytes || storageMimeType(initial.data) !== params.mimeType) return "invalid";

  let sharp: typeof import("sharp")["default"];
  try {
    sharp = (await import("sharp")).default;
  } catch {
    return "error";
  }

  const downloaded = await readVerifiedObjectBytes(storage, params, initial.version);
  if (downloaded.status !== "ready") return downloaded.status;
  try {
    if (!await verifyDecodedImage(downloaded.bytes, params, sharp)) return "invalid";
  } catch {
    return "invalid";
  }

  const latest = await getObjectVersion(storage, params.storagePath);
  return latest.status === "ready"
    ? latest.version === initial.version
      && storageSizeBytes(latest.data) === params.sizeBytes
      && storageMimeType(latest.data) === params.mimeType ? "valid" : "invalid"
    : latest.status;
}
