import { z } from "zod";

const emptyToUndefined = (value: unknown) => {
  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }
  return value;
};

const isProduction = process.env.NODE_ENV === "production";

function normalizeUrlCandidate(raw: string): string {
  const value = raw.trim();

  try {
    const parsed = new URL(value);
    if (parsed.protocol) {
      return value;
    }
  } catch {
    // Relative or hostname-only values are normalized below.
  }

  if (value.startsWith("localhost") || value.startsWith("127.0.0.1")) {
    return `http://${value}`;
  }

  return `https://${value}`;
}

const optionalUrl = z.preprocess((value) => {
  const normalized = emptyToUndefined(value);
  if (typeof normalized !== "string") {
    return normalized;
  }
  return normalizeUrlCandidate(normalized);
}, z.string().url().optional());

const optionalBoolean = z.preprocess((value) => {
  const normalized = emptyToUndefined(value);

  if (typeof normalized === "boolean" || normalized === undefined) {
    return normalized;
  }

  if (typeof normalized === "string") {
    const lower = normalized.trim().toLowerCase();
    if (lower === "true" || lower === "1") {
      return true;
    }
    if (lower === "false" || lower === "0") {
      return false;
    }
  }

  return normalized;
}, z.boolean().optional());

const envSchema = z.object({
  NEXT_PUBLIC_APP_URL: optionalUrl,
  NEXT_PUBLIC_CARTO_BASEMAP_KEY: z.string().optional(),
  NEXT_PUBLIC_CLERK_SUPABASE_JWT_TEMPLATE: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_URL: optionalUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().optional(),
  NEXT_PUBLIC_CLERK_JS_VERSION: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_TOKEN: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_HOST: optionalUrl,
  NEXT_PUBLIC_POSTHOG_REGION: z.enum(["eu", "us"]).optional(),
  NEXT_PUBLIC_SENTRY_DSN: optionalUrl,
  NEXT_PUBLIC_SENTRY_RELEASE: z.string().optional(),
  NEXT_PUBLIC_SENTRY_ENVIRONMENT: z.enum(["production", "preview", "development"]).optional(),
  NEXT_PUBLIC_CONTACT_EMAIL: z.string().email().optional(),
  NEXT_PUBLIC_ENABLE_SUPABASE_CHAT_REALTIME: optionalBoolean,
  CLERK_SECRET_KEY: z.string().optional(),
  CLERK_IMU_OWNER_USER_ID: z.string().optional(),
  TRIAGE_AGENT_READ_TOKEN: z.string().optional(),
  CLERK_ALLOWED_PARTIES: z.string().optional(),
  CLERK_DOMAIN: z.string().optional(),
  CLERK_IS_SATELLITE: optionalBoolean,
  CLERK_SATELLITE_AUTO_SYNC: optionalBoolean,
  NEXT_PUBLIC_CLERK_PROXY_URL: z.string().optional(),
  CLEANMYMAP_SHEET_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  CMM_SUPABASE_TEST_ENVIRONMENT: z.string().optional(),
  CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION: z.string().optional(),
  SENTRY_DSN: optionalUrl,
  SENTRY_ORG: z.string().optional(),
  SENTRY_PROJECT: z.string().optional(),
  SENTRY_AUTH_TOKEN: z.string().optional(),
  SENTRY_WEBHOOK_SECRET: z.string().optional(),
  SENTRY_RELEASE: z.string().optional(),
  SENTRY_ENVIRONMENT: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  CONTACT_EMAIL: z.string().email().optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().optional(),
  RESEND_REPLY_TO: z.string().optional(),
  CREATOR_INBOX_EMAIL: z.string().email().optional(),
  SUPABASE_STORAGE_QUOTA_BYTES: z.string().optional(),
  SUPABASE_STORAGE_QUOTA_GB: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  IMPORT_DRY_RUN_SECRET: z.string().optional(),
  ROUTE_PLANNER_PROOF_SECRET: z.string().optional(),
  QUEST_VERIFICATION_SALT: z.string().optional(),
  QUEST_DM_BONUS_SECRET_HASH: z.preprocess(
    emptyToUndefined,
    z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  ),
  QUEST_PHASE_TWO_VERIFICATION_HASH: z.preprocess(
    emptyToUndefined,
    z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  ),
  NEWSLETTER_UNSUBSCRIBE_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().min(32).optional(),
  ),
  VISION_TRAINING_ENABLED: optionalBoolean,
  RESEND_TEST_TOKEN: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  PINECONE_API_KEY: z.string().optional(),
  UPSTASH_REDIS_REST_URL: optionalUrl,
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  QSTASH_TOKEN: z.string().optional(),
  UPTIMEROBOT_API_KEY: z.string().optional(),
  UPTIMEROBOT_WEBHOOK_SECRET: z.string().optional(),
  CLOUDFLARE_API_TOKEN: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),
  GH_TOKEN: z.string().optional(),
  GITHUB_API_TOKEN: z.string().optional(),
  ALLOW_LOCAL_FILE_STORE_FALLBACK: optionalBoolean,
  ALLOW_LOCAL_ACTION_STORE_IN_PROD: optionalBoolean,
  IMPACT_PROXY_VERSION: z.string().optional(),
  IMPACT_PROXY_WATER_LITERS_PER_CIGARETTE_BUTT: z.string().optional(),
  IMPACT_PROXY_CO2_KG_PER_WASTE_KG: z.string().optional(),
  IMPACT_PROXY_SURFACE_M2_PER_WASTE_KG: z.string().optional(),
  IMPACT_PROXY_SURFACE_M2_PER_VOLUNTEER_MINUTE: z.string().optional(),
  CMM_DEV_AUTH_BYPASS: optionalBoolean,
  CMM_DISABLE_DEV_AUTH_BYPASS: optionalBoolean,
  CMM_DEV_AUTH_BYPASS_ROLE: z.string().optional(),
  CMM_DEV_AUTH_BYPASS_DISPLAY_NAME: z.string().optional(),
  CMM_DEV_AUTH_BYPASS_USERNAME: z.string().optional(),
  CMM_DEV_AUTH_BYPASS_USER_ID: z.string().optional(),
});

const candidate = {
  ...process.env,
  NEXT_PUBLIC_APP_URL:
    process.env["NEXT_PUBLIC_APP_URL"] ||
    (!isProduction ? "http://localhost:3000" : undefined),
  NEXT_PUBLIC_CLERK_SUPABASE_JWT_TEMPLATE:
    process.env["NEXT_PUBLIC_CLERK_SUPABASE_JWT_TEMPLATE"],
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
    process.env["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"],
  NEXT_PUBLIC_CLERK_PROXY_URL: process.env["NEXT_PUBLIC_CLERK_PROXY_URL"],
  NEXT_PUBLIC_POSTHOG_KEY: process.env["NEXT_PUBLIC_POSTHOG_KEY"],
  NEXT_PUBLIC_POSTHOG_TOKEN: process.env["NEXT_PUBLIC_POSTHOG_TOKEN"],
  NEXT_PUBLIC_POSTHOG_HOST: process.env["NEXT_PUBLIC_POSTHOG_HOST"],
  NEXT_PUBLIC_POSTHOG_REGION: process.env["NEXT_PUBLIC_POSTHOG_REGION"],
  NEXT_PUBLIC_SENTRY_DSN: process.env["NEXT_PUBLIC_SENTRY_DSN"],
  NEXT_PUBLIC_SENTRY_RELEASE: process.env["NEXT_PUBLIC_SENTRY_RELEASE"],
  NEXT_PUBLIC_SENTRY_ENVIRONMENT: process.env["NEXT_PUBLIC_SENTRY_ENVIRONMENT"],
  SENTRY_AUTH_TOKEN: process.env["SENTRY_AUTH_TOKEN"],
  SENTRY_RELEASE: process.env["SENTRY_RELEASE"],
  SENTRY_ENVIRONMENT: process.env["SENTRY_ENVIRONMENT"],
};

const parsed = envSchema.safeParse(candidate);

if (!parsed.success) {
  const invalidFields = Object.keys(parsed.error.flatten().fieldErrors).sort((left, right) => left < right ? -1 : left > right ? 1 : 0);

  console.error("Invalid environment configuration", {
    invalidFields,
  });

  throw new Error(
    `Invalid environment configuration: ${invalidFields.join(", ") || "unknown field"}`,
  );
}

export const env = parsed.data;

export function isConfigured(value: string | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}
