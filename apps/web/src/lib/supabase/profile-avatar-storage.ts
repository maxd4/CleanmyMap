import type { SupabaseClient } from "@supabase/supabase-js";
import { buildStorageBusinessMetadata } from "@/lib/supabase/storage-business-classification";
import { requestAllowedServerResource } from "@/lib/security/server-outbound-request";

const PROFILE_AVATAR_BUCKET = "avatars";
const CLERK_AVATAR_HOSTS = new Set(["img.clerk.com", "images.clerk.dev"]);
const PROFILE_AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const PROFILE_AVATAR_TIMEOUT_MS = 4_000;
type RasterAvatarMimeType = "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "image/avif";

function resolveRasterAvatarMimeType(contentType: string | null): RasterAvatarMimeType | null {
  const mimeType = contentType?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (
    mimeType === "image/jpeg" ||
    mimeType === "image/png" ||
    mimeType === "image/webp" ||
    mimeType === "image/gif" ||
    mimeType === "image/avif"
  ) return mimeType;
  return null;
}

function isHttpUrl(value: string | null | undefined): value is string {
  if (!value) {
    return false;
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isClerkHostedAvatarUrl(value: string | null | undefined): value is string {
  if (!isHttpUrl(value)) {
    return false;
  }

  const parsed = new URL(value);
  return (
    parsed.protocol === "https:" &&
    parsed.port === "" &&
    !parsed.username &&
    !parsed.password &&
    CLERK_AVATAR_HOSTS.has(parsed.hostname.toLowerCase())
  );
}

function isSupabaseAvatarPublicUrl(value: string | null | undefined): boolean {
  if (!isHttpUrl(value)) {
    return false;
  }

  try {
    const parsed = new URL(value);
    return (
      parsed.pathname.includes(`/storage/v1/object/public/${PROFILE_AVATAR_BUCKET}/`) ||
      parsed.pathname.startsWith(`/${PROFILE_AVATAR_BUCKET}/`)
    );
  } catch {
    return false;
  }
}

function resolveAvatarExtension(contentType: string | null, fallbackUrl: string): string {
  const mimeType = resolveRasterAvatarMimeType(contentType);
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/gif") return "gif";
  if (mimeType === "image/avif") return "avif";
  if (mimeType === "image/jpeg") return "jpg";

  const pathname = new URL(fallbackUrl).pathname.toLowerCase();
  const matched = pathname.match(/\.([a-z0-9]+)$/);
  if (matched?.[1]) {
    const extension = matched[1];
    if (
      extension === "png" ||
      extension === "webp" ||
      extension === "gif" ||
      extension === "avif" ||
      extension === "jpg" ||
      extension === "jpeg"
    ) {
      return extension === "jpeg" ? "jpg" : extension;
    }
  }

  return "jpg";
}

async function readAvatarBlobWithLimit(
  response: Response,
  contentType: string,
): Promise<Blob | null> {
  if (!response.body) {
    const blob = await response.blob();
    return blob.size > 0 && blob.size <= PROFILE_AVATAR_MAX_BYTES ? blob : null;
  }

  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    totalBytes += value.byteLength;
    if (totalBytes > PROFILE_AVATAR_MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    const copied = new Uint8Array(value.byteLength);
    copied.set(value);
    chunks.push(copied.buffer);
  }

  return totalBytes > 0
    ? new Blob(chunks, { type: contentType })
    : null;
}

async function matchesRasterAvatarSignature(blob: Blob, mimeType: RasterAvatarMimeType): Promise<boolean> {
  const bytes = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  switch (mimeType) {
    case "image/png":
      return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/gif":
      return bytes.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a");
    case "image/webp":
      return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
    case "image/avif":
      return bytes.length >= 16 && ascii(4, 4) === "ftyp" && /avif|avis/.test(ascii(8, bytes.length - 8));
  }
}

async function loadTrustedClerkAvatar(sourceUrl: string): Promise<{
  contentType: string;
  blob: Blob;
} | null> {
  try {
    const response = await requestAllowedServerResource(sourceUrl, {
      allowedHosts: [...CLERK_AVATAR_HOSTS],
      maxBytes: PROFILE_AVATAR_MAX_BYTES,
      timeoutMs: PROFILE_AVATAR_TIMEOUT_MS,
    });
    if (!response.ok) return null;

    const contentType = resolveRasterAvatarMimeType(response.headers.get("content-type"));
    const declaredSize = Number(response.headers.get("content-length") ?? "");
    if (
      !contentType ||
      (Number.isFinite(declaredSize) && declaredSize > PROFILE_AVATAR_MAX_BYTES)
    ) {
      return null;
    }

    const blob = await readAvatarBlobWithLimit(response, contentType);
    return blob && await matchesRasterAvatarSignature(blob, contentType)
      ? { contentType, blob }
      : null;
  } catch {
    return null;
  }
}

export async function prepareProfileAvatarUrl(params: {
  supabase: SupabaseClient;
  userId: string;
  sourceUrl: string | null | undefined;
  existingAvatarUrl?: string | null;
}): Promise<string | null> {
  if (isSupabaseAvatarPublicUrl(params.existingAvatarUrl ?? null)) {
    return params.existingAvatarUrl ?? null;
  }

  if (!isClerkHostedAvatarUrl(params.sourceUrl)) {
    return params.existingAvatarUrl ?? params.sourceUrl ?? null;
  }

  try {
    const avatar = await loadTrustedClerkAvatar(params.sourceUrl);
    if (!avatar) {
      return params.existingAvatarUrl ?? params.sourceUrl;
    }

    const extension = resolveAvatarExtension(avatar.contentType, params.sourceUrl);
    const filePath = `profiles/${params.userId}/avatar.${extension}`;
    const { error } = await params.supabase.storage.from(PROFILE_AVATAR_BUCKET).upload(
      filePath,
      avatar.blob,
      {
        upsert: true,
        cacheControl: "86400",
        contentType: avatar.contentType,
        metadata: buildStorageBusinessMetadata({
          businessDomain: "donnees_utilisateur",
          sourceTable: "profiles",
          businessContext: "profile_avatar",
          extra: {
            userId: params.userId,
            sourceUrl: params.sourceUrl,
          },
        }),
      },
    );

    if (error) {
      return params.existingAvatarUrl ?? params.sourceUrl;
    }

    const { data } = params.supabase.storage.from(PROFILE_AVATAR_BUCKET).getPublicUrl(filePath);
    return data.publicUrl ?? params.existingAvatarUrl ?? params.sourceUrl;
  } catch {
    return params.existingAvatarUrl ?? params.sourceUrl ?? null;
  }
}
