import { createHash } from "node:crypto";
import { decodeClerkPublishableKeyPayload } from "../auth/clerk-publishable-key";
import {
  CAPTURE_MODE_INITIALIZER_SCRIPT,
  DISPLAY_MODE_INITIALIZER_SCRIPT,
} from "../ui/initializer-scripts";

type CspEnvironment = {
  [key: string]: string | undefined;
  NEXT_PUBLIC_APP_URL?: string;
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?: string;
  CLERK_DOMAIN?: string;
  NEXT_PUBLIC_CLERK_PROXY_URL?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_POSTHOG_HOST?: string;
  NEXT_PUBLIC_POSTHOG_REGION?: string;
  NEXT_PUBLIC_SENTRY_DSN?: string;
};

const POSTHOG_EU_HOST = "https://eu.i.posthog.com";
const POSTHOG_US_HOST = "https://us.i.posthog.com";
const POSTHOG_EU_ASSETS_HOST = "https://eu-assets.i.posthog.com";
const POSTHOG_US_ASSETS_HOST = "https://us-assets.i.posthog.com";
const VERCEL_SCRIPT_ORIGIN = "https://va.vercel-scripts.com";

function inlineScriptHash(script: string): string {
  const digest = createHash("sha256").update(script, "utf8").digest("base64");
  return `'sha256-${digest}'`;
}

const CLERK_TENANT_SOURCES = [
  "https://*.clerk.accounts.dev",
  "https://*.clerk.com",
];

const CLERK_SCRIPT_SOURCES = [
  ...CLERK_TENANT_SOURCES,
  "https://*.js.stripe.com",
  "https://js.stripe.com",
  "https://maps.googleapis.com",
  "https://*.protect.clerk.com",
];

const CLERK_CONNECT_SOURCES = [
  ...CLERK_TENANT_SOURCES,
  "https://clerk-telemetry.com",
  "https://*.clerk-telemetry.com",
  "https://api.stripe.com",
  "https://img.clerk.com",
  "https://images.clerkstage.dev",
  "https://*.protect.clerk.com:*",
];

const CLERK_FRAME_SOURCES = [
  ...CLERK_TENANT_SOURCES,
  "https://challenges.cloudflare.com",
  "https://*.js.stripe.com",
  "https://js.stripe.com",
  "https://hooks.stripe.com",
  "https://*.protect.clerk.com",
];

const STATIC_CONNECT_SOURCES = [
  "https://api.github.com",
  "https://api.open-meteo.com",
  "https://geo.api.gouv.fr",
  "https://nominatim.openstreetmap.org",
  "https://photon.komoot.io",
  "https://routing.openstreetmap.de",
  "https://*.basemaps.cartocdn.com", // Existing raster tiles are fetched by MapLibre.
  ...CLERK_CONNECT_SOURCES,
];

const STATIC_IMAGE_SOURCES = [
  "https://images.unsplash.com",
  "https://www.artchive.com",
  "https://images.squarespace-cdn.com",
  "https://commons.wikimedia.org",
  "https://upload.wikimedia.org",
  "https://media.wired.com",
  "https://www.veronikarichterova.com",
  "https://ocean.si.edu",
  "https://i0.wp.com",
  "https://*.tile.openstreetmap.fr",
  "https://*.basemaps.cartocdn.com",
  "https://img.clerk.com",
  "https://images.clerkstage.dev",
];

function unique(values: Iterable<string>): string[] {
  return Array.from(new Set(values));
}

function parseHttpOrigin(raw: string | undefined): string | undefined {
  if (!raw || raw.trim().length === 0) {
    return undefined;
  }

  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.origin
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Derive Sentry's public CSP report endpoint from a public DSN.
 *
 * Sentry exposes this endpoint as `/api/<project>/csp-report/` with the
 * public key in `sentry_key`. A DSN containing a password is deliberately
 * rejected so a private DSN can never be copied into a browser policy.
 */
export function buildSentryCspReportEndpoint(
  raw: string | undefined,
): string | undefined {
  if (!raw || raw.trim().length === 0) {
    return undefined;
  }

  try {
    const dsn = new URL(raw.trim());
    if (
      (dsn.protocol !== "http:" && dsn.protocol !== "https:") ||
      !dsn.username ||
      dsn.password
    ) {
      return undefined;
    }

    const publicKey = decodeURIComponent(dsn.username);
    if (!/^[A-Za-z0-9_]+$/.test(publicKey)) {
      return undefined;
    }

    const pathSegments = dsn.pathname.split("/").filter(Boolean);
    const projectId = pathSegments.pop();
    if (!projectId || !/^\d+$/.test(projectId)) {
      return undefined;
    }

    const basePath = pathSegments.length > 0 ? `/${pathSegments.join("/")}` : "";
    const endpoint = new URL(
      `${dsn.origin}${basePath}/api/${projectId}/csp-report/`,
    );
    endpoint.searchParams.set("sentry_key", publicKey);
    return endpoint.toString();
  } catch {
    return undefined;
  }
}

function parseHostOrigin(raw: string | undefined): string | undefined {
  if (!raw || raw.trim().length === 0) {
    return undefined;
  }

  return parseHttpOrigin(
    /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`,
  );
}

function decodeClerkPublishableKeyHost(raw: string | undefined): string | undefined {
  const decoded = decodeClerkPublishableKeyPayload(raw);
  return decoded
    ? parseHostOrigin(decoded.includes("://") ? decoded : `https://${decoded}`)
    : undefined;
}

function websocketOrigin(origin: string): string | undefined {
  try {
    const parsed = new URL(origin);
    parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function postHogSources(environment: CspEnvironment): {
  connect: string[];
  scripts: string[];
} {
  const apiOrigin =
    parseHttpOrigin(environment.NEXT_PUBLIC_POSTHOG_HOST) ??
    (environment.NEXT_PUBLIC_POSTHOG_REGION === "us"
      ? POSTHOG_US_HOST
      : POSTHOG_EU_HOST);
  const assetOrigin =
    apiOrigin === POSTHOG_EU_HOST
      ? POSTHOG_EU_ASSETS_HOST
      : apiOrigin === POSTHOG_US_HOST
        ? POSTHOG_US_ASSETS_HOST
        : undefined;

  return {
    connect: [apiOrigin, ...(assetOrigin ? [assetOrigin] : [])],
    scripts: assetOrigin ? [assetOrigin] : [],
  };
}

function configuredClerkOrigins(environment: CspEnvironment): string[] {
  const proxyOrigin = parseHttpOrigin(environment.NEXT_PUBLIC_CLERK_PROXY_URL);
  const domainOrigin = parseHostOrigin(environment.CLERK_DOMAIN);
  const publishableKeyOrigin = decodeClerkPublishableKeyHost(
    environment.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  );
  return unique(
    [proxyOrigin, domainOrigin, publishableKeyOrigin].filter(
      (origin): origin is string => Boolean(origin),
    ),
  );
}

function buildSources(environment: CspEnvironment): Record<string, string[]> {
  const configuredClerk = configuredClerkOrigins(environment);
  const supabaseOrigin = parseHttpOrigin(environment.NEXT_PUBLIC_SUPABASE_URL);
  const sentryOrigin = parseHttpOrigin(environment.NEXT_PUBLIC_SENTRY_DSN);
  const sentryCspReportEndpoint = buildSentryCspReportEndpoint(
    environment.NEXT_PUBLIC_SENTRY_DSN,
  );
  const postHog = postHogSources(environment);
  const connectSources = [...STATIC_CONNECT_SOURCES, ...postHog.connect];
  const imageSources = [...STATIC_IMAGE_SOURCES];
  const scriptSources = [
    "'self'",
    inlineScriptHash(DISPLAY_MODE_INITIALIZER_SCRIPT),
    inlineScriptHash(CAPTURE_MODE_INITIALIZER_SCRIPT),
    VERCEL_SCRIPT_ORIGIN,
    ...postHog.scripts,
    ...CLERK_SCRIPT_SOURCES,
  ];
  const frameSources = ["'self'", ...CLERK_FRAME_SOURCES];

  for (const origin of configuredClerk) {
    scriptSources.push(origin);
    connectSources.push(origin);
    frameSources.push(origin);
  }

  if (supabaseOrigin) {
    connectSources.push(supabaseOrigin);
    imageSources.push(supabaseOrigin);
    const realtimeOrigin = websocketOrigin(supabaseOrigin);
    if (realtimeOrigin) {
      connectSources.push(realtimeOrigin);
    }
  }

  if (sentryOrigin) {
    connectSources.push(sentryOrigin);
  }

  return {
    "default-src": ["'self'"],
    "script-src": unique(scriptSources),
    "style-src": ["'self'", "'unsafe-inline'"],
    "connect-src": unique(["'self'", ...connectSources]),
    "img-src": unique(["'self'", "data:", "blob:", ...imageSources]),
    "font-src": ["'self'", "data:"],
    "frame-src": unique(frameSources),
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "worker-src": ["'self'", "blob:"],
    ...(sentryCspReportEndpoint ? { "report-uri": [sentryCspReportEndpoint] } : {}),
  };
}

/**
 * Build-time, report-only policy. It is intentionally not request-dependent:
 * no nonce, force-dynamic route, or cache-affecting request read is involved.
 */
export function buildContentSecurityPolicyReportOnly(
  environment: CspEnvironment = process.env,
): string {
  return Object.entries(buildSources(environment))
    .map(([directive, sources]) => `${directive} ${sources.join(" ")}`)
    .join("; ");
}
