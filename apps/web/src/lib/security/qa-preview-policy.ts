import { isLocalhostHost } from "@/lib/auth/dev-auth";
export type QaPreviewEnvironment = Record<string, string | undefined>;
export type QaPreviewHeaders = Pick<Headers, "get">;

const DEPLOYMENT_MARKERS = [
  "VERCEL", "VERCEL_ENV", "VERCEL_URL", "NETLIFY", "FLY_APP_NAME",
  "CF_PAGES", "AWS_LAMBDA_FUNCTION_NAME", "K_SERVICE", "RENDER",
  "RENDER_EXTERNAL_URL", "FLY_ALLOC_ID", "RAILWAY_ENVIRONMENT", "RAILWAY_SERVICE_ID",
  "HEROKU_APP_NAME", "DYNO",
] as const;

function hasDeploymentMarker(environment: QaPreviewEnvironment): boolean {
  return DEPLOYMENT_MARKERS.some((key) => {
    const value = environment[key]?.trim().toLowerCase();
    return Boolean(value && value !== "0" && value !== "false");
  });
}

function isLoopbackHost(value: string | null): boolean {
  return isLocalhostHost(value);
}

function isLoopbackForwardedAddress(value: string | null): boolean {
  if (!value) return true;
  return value.split(",").every((candidate) => {
    const address = candidate.trim().toLowerCase().replace(/^::ffff:/u, "");
    if (address === "::1" || address === "localhost") return true;
    const octets = address.split(".");
    return octets.length === 4 && octets.every((octet) => /^\d{1,3}$/u.test(octet) && Number(octet) <= 255) && Number(octets[0]) === 127;
  });
}

/**
 * QA previews are enabled only by the dedicated local launcher. That launcher
 * binds the server to 127.0.0.1; request headers add defense in depth and are
 * never treated as proof of the network peer.
 */
export function isQaPreviewAllowed(
  environment: QaPreviewEnvironment,
  headers: QaPreviewHeaders,
): boolean {
  if (
    environment.CMM_QA_PREVIEWS !== "1"
    || environment.CMM_QA_BIND_HOST !== "127.0.0.1"
    || environment.HOSTNAME !== "127.0.0.1"
    || hasDeploymentMarker(environment)
  ) return false;
  if (!isLoopbackHost(headers.get("host"))) return false;
  if (
    headers.get("forwarded")
    || headers.get("x-original-host")
  ) return false;
  const forwardedProto = headers.get("x-forwarded-proto")?.trim().toLowerCase();
  if (forwardedProto && forwardedProto !== "http") return false;
  const requestHost = headers.get("host")?.trim().toLowerCase();
  const forwardedHost = headers.get("x-forwarded-host")?.trim().toLowerCase();
  if (forwardedHost && forwardedHost !== requestHost) return false;
  if (!isLoopbackForwardedAddress(headers.get("x-forwarded-for"))) return false;
  return true;
}
