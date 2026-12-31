export const ORGANIZATION_BRANDING_BUCKET = "organization-branding";
export const MAX_ORGANIZATION_LOGO_BYTES = 128 * 1024;
const MAX_LOGO_PIXELS = 20_000_000;

export type OrganizationLogoMime = "image/jpeg" | "image/png" | "image/webp";
function hasBytesAt(bytes: Uint8Array, offset: number, signature: readonly number[]) {
  if (offset < 0 || offset + signature.length > bytes.length) return false;
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) return false;
  }
  return true;
}

function isJpeg(bytes: Uint8Array) {
  return bytes.length >= 5 && hasBytesAt(bytes, 0, [0xff, 0xd8, 0xff])
    && hasBytesAt(bytes, bytes.length - 2, [0xff, 0xd9]);
}

function isPng(bytes: Uint8Array) {
  return bytes.length >= 20 && hasBytesAt(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    && hasBytesAt(bytes, bytes.length - 12, [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
}

function isWebp(bytes: Uint8Array) {
  const webpLength = ((bytes[4] ?? 0) | ((bytes[5] ?? 0) << 8) | ((bytes[6] ?? 0) << 16) | ((bytes[7] ?? 0) << 24)) >>> 0;
  return bytes.length >= 12 && hasBytesAt(bytes, 0, [0x52, 0x49, 0x46, 0x46])
    && webpLength === bytes.length - 8 && hasBytesAt(bytes, 8, [0x57, 0x45, 0x42, 0x50]);
}

export function detectOrganizationLogoMime(bytes: Uint8Array): OrganizationLogoMime | null {
  if (isJpeg(bytes)) return "image/jpeg";
  if (isPng(bytes)) return "image/png";
  if (isWebp(bytes)) return "image/webp";
  return null;
}

async function decodeLogo(bytes: Uint8Array, detectedMime: OrganizationLogoMime) {
  const sharp = (await import("sharp")).default;
  const input = Buffer.from(bytes);
  const options = { limitInputPixels: MAX_LOGO_PIXELS, failOn: "warning" as const };
  const metadata = await sharp(input, options).metadata();
  const decodedMime = metadata.format === "jpeg" ? "image/jpeg"
    : metadata.format === "png" ? "image/png"
      : metadata.format === "webp" ? "image/webp" : null;
  const dimensionsValid = Boolean(metadata.width && metadata.height && metadata.width * metadata.height <= MAX_LOGO_PIXELS);
  if (decodedMime !== detectedMime || !dimensionsValid || (metadata.pages ?? 1) !== 1) return false;
  await sharp(input, options).resize({ width: 1, height: 1, fit: "inside", withoutEnlargement: true }).raw().toBuffer();
  return true;
}

export async function validateOrganizationLogoBytes(
  bytes: Uint8Array,
  declaredMime: string,
): Promise<OrganizationLogoMime | null> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ORGANIZATION_LOGO_BYTES) return null;
  const detectedMime = detectOrganizationLogoMime(bytes);
  if (!detectedMime || detectedMime !== declaredMime) return null;
  try {
    return await decodeLogo(bytes, detectedMime) ? detectedMime : null;
  } catch {
    return null;
  }
}
