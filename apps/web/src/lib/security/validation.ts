import { NextResponse } from "next/server";
import { z } from "zod";
export { hasHttpsProtocol, is24HourTimeString, isIsoDateString, isPlaceholderHost, isPlaceholderUrl, normalizePublicChannelUrl } from "@/lib/validation/public-input";

const PUBLIC_FORM_ANTISPAM_DELAY_MS = 1500;
const PUBLIC_RATE_LIMIT_STATUS = "rate_limited" as const;
const PUBLIC_RATE_LIMIT_KIND = "validation" as const;
export type PublicRateLimitPayload = {
  error: string;
  kind: typeof PUBLIC_RATE_LIMIT_KIND;
  status: typeof PUBLIC_RATE_LIMIT_STATUS;
  code?: string;
  retryAfterSeconds?: number;
};

export function hasRecentSubmission(
  submittedAt: unknown,
  minimumDelayMs = PUBLIC_FORM_ANTISPAM_DELAY_MS,
): boolean {
  return (
    typeof submittedAt === "number" &&
    Number.isFinite(submittedAt) &&
    Date.now() - submittedAt < minimumDelayMs
  );
}

export function hasHoneypotSignal(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function rejectPublicFormAbuse(payload: {
  honeypot?: unknown;
  submittedAt?: unknown;
}, message = "Impossible d'envoyer la demande pour le moment."): ReturnType<typeof createPublicRateLimitResponse> | null {
  if (hasHoneypotSignal(payload.honeypot) || hasRecentSubmission(payload.submittedAt)) {
    return createPublicRateLimitResponse(message);
  }
  return null;
}

export async function parseJsonBodyWithSchema<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<
  | { ok: true; data: z.infer<Schema> }
  | { ok: false; response: ReturnType<typeof NextResponse.json> }
> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 }),
    };
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid payload", details: parsed.error.flatten().fieldErrors },
        { status: 400 },
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

export function buildPublicRateLimitPayload(
  message: string,
  options: {
    code?: string;
    retryAfterSeconds?: number;
  } = {},
): PublicRateLimitPayload {
  const payload: PublicRateLimitPayload = {
    error: message,
    kind: PUBLIC_RATE_LIMIT_KIND,
    status: PUBLIC_RATE_LIMIT_STATUS,
  };

  if (options.code) {
    payload.code = options.code;
  }

  if (typeof options.retryAfterSeconds === "number") {
    payload.retryAfterSeconds = options.retryAfterSeconds;
  }

  return payload;
}

export function createPublicRateLimitResponse(
  message: string,
  options: {
    code?: string;
    retryAfterSeconds?: number;
  } = {},
) {
  return NextResponse.json(buildPublicRateLimitPayload(message, options), {
    status: 429,
  });
}
