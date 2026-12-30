import { NextResponse } from "next/server";
import { z } from "zod";
import * as Sentry from "@sentry/nextjs";
import { isSentryEnabled } from "@/lib/observability/sentry";
import { unauthorizedJsonResponse } from "./auth-responses";

/**
 * User-friendly error messages (not exposed to client logs)
 */
const USER_ERROR_MESSAGES = {
  validation: "Certains champs doivent être corrigés avant de continuer.",
  auth: "Vous devez vous reconnecter pour continuer.",
  forbidden: "Vous n'avez pas accès à cette page.",
  notFound: "La ressource demandée est introuvable.",
  conflict: "La donnée a changé entre-temps. Rafraîchissez la page puis réessayez.",
  rateLimit: "Trop de requêtes. Réessayez dans quelques instants.",
  server: "Une erreur est survenue de notre côté. Réessayez dans quelques instants.",
  network: "Erreur de connexion. Vérifiez votre connexion internet.",
  unknown: "Une erreur inattendue est survenue. Réessayez.",
};

type ErrorCategory = keyof typeof USER_ERROR_MESSAGES | "server";

const ERROR_CATEGORY_RULES: Array<{
  category: Exclude<ErrorCategory, "server">;
  patterns: RegExp[];
}> = [
  {
    category: "validation",
    patterns: [/validation/i, /invalid/i, /schema/i],
  },
  {
    category: "auth",
    patterns: [/unauthorized/i, /not authenticated/i, /session/i],
  },
  {
    category: "forbidden",
    patterns: [/forbidden/i, /permission/i, /access denied/i],
  },
  {
    category: "notFound",
    patterns: [/not found/i, /does not exist/i],
  },
  {
    category: "conflict",
    patterns: [/conflict/i, /already exists/i],
  },
  {
    category: "rateLimit",
    patterns: [/rate limit/i, /too many requests/i],
  },
];

function matchesAny(message: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(message));
}

function extractErrorDetails(error: unknown): { message: string; code: string | null; status: number | null } {
  if (error instanceof Error) {
    const codeValue = "code" in error && typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : null;
    const statusValue = "status" in error ? (error as Error & { status?: unknown }).status : null;
    const status = typeof statusValue === "number" ? statusValue : null;
    return { message: error.message, code: codeValue, status };
  }
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    const message = typeof record.message === "string" && record.message.trim().length > 0
      ? record.message
      : String(error);
    const code = typeof record.code === "string" && record.code.trim().length > 0
      ? record.code
      : null;
    const status = typeof record.status === "number" ? record.status : null;
    return { message, code, status };
  }
  return { message: String(error), code: null, status: null };
}

/**
 * Determine error category based on error type/message
 */
function categorizeError(error: unknown): ErrorCategory {
  const { message, code, status } = extractErrorDetails(error);
  if ((code === "PT409" || code === "40001")) {
    return "conflict";
  }
  if (status === 403) return "forbidden";
  if (status === 409) return "conflict";
  const normalized = message.toLowerCase();

  for (const rule of ERROR_CATEGORY_RULES) {
    if (matchesAny(normalized, rule.patterns)) {
      return rule.category;
    }
  }

  return "server";
}

function statusFromCategory(category: string): number {
  switch (category) {
    case "validation":
      return 422;
    case "auth":
      return 401;
    case "forbidden":
      return 403;
    case "notFound":
      return 404;
    case "conflict":
      return 409;
    case "rateLimit":
      return 429;
    case "server":
    default:
      return 500;
  }
}

/**
 * Handle API errors in a centralized way.
 * - Logs detailed error to console (for debugging)
 * - Reports to Sentry if enabled (technical context)
 * - Returns generic user-friendly message to client (security)
 * - Includes a reference code for support correlation
 */
export function handleApiError(error: unknown, context?: string) {
  const { message: errorMessage, code: errorCode } = extractErrorDetails(error);
  const category = categorizeError(error);
  const referenceCode = `ERR-${Date.now().toString(36).toUpperCase()}`;
  const status = statusFromCategory(category);
  
  // Detailed logging for debugging (not exposed to client)
  console.error(`[API Error] ${referenceCode}${context ? ` in ${context}` : ""}:`, {
    message: errorMessage,
    ...(errorCode ? { code: errorCode } : {}),
    category,
    timestamp: new Date().toISOString(),
  });

  // Report to Sentry with full context for debugging
  if (isSentryEnabled()) {
    Sentry.captureException(error, {
      extra: { 
        context, 
        referenceCode,
        category,
        userSafe: false, // Flag to indicate this contains technical details
      }
    });
  }

  // Return generic user-friendly message with reference code for support
  return NextResponse.json(
    { 
      error: USER_ERROR_MESSAGES[category as keyof typeof USER_ERROR_MESSAGES] || USER_ERROR_MESSAGES.unknown,
      kind: category === "validation" ? "validation" : category === "auth" || category === "forbidden" ? "permission" : category === "rateLimit" ? "network" : "server",
      referenceCode, // Can be used by support to correlate with logs
      status: "error",
    },
    { status }
  );
}

/**
 * Specialized helper for Zod validation errors to avoid boilerplate in routes.
 */
export function validationErrorResponse(details: Record<string, string[]>) {
  const referenceCode = `VAL-${Date.now().toString(36).toUpperCase()}`;
  
  return NextResponse.json(
    {
      error: USER_ERROR_MESSAGES.validation,
      kind: "validation",
      referenceCode,
      details, // Zod validation details are safe to expose (they show what fields are invalid)
      status: "validation_error",
    },
    { status: 422 }
  );
}

export async function parseJsonBodyWithValidation<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<
  | { ok: true; data: z.infer<Schema> }
  | { ok: false; response: NextResponse }
> {
  const body = await parseJsonRequest(request);
  if (!body.ok) return body;

  const parsed = schema.safeParse(body.data);
  return parsed.success
    ? { ok: true, data: parsed.data }
    : {
        ok: false,
        response: validationErrorResponse(
          parsed.error.flatten().fieldErrors as Record<string, string[]>,
        ),
      };
}

async function parseJsonRequest(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 }),
    };
  }
}

export async function parseAuthenticatedJsonRequest(
  request: Request,
  authenticate: () => Promise<{ userId?: string | null }>,
): Promise<
  | { ok: true; userId: string; data: unknown }
  | { ok: false; response: NextResponse }
> {
  const { userId } = await authenticate();
  if (!userId) {
    return { ok: false, response: unauthorizedJsonResponse() };
  }

  const payload = await parseJsonRequest(request);
  return payload.ok
    ? { ok: true, userId, data: payload.data }
    : payload;
}

/**
 * Handle unauthorized access attempts
 */

/**
 * Handle forbidden access attempts
 */
export function forbiddenResponse(message?: string) {
  const referenceCode = `FRB-${Date.now().toString(36).toUpperCase()}`;
  
  return NextResponse.json(
    {
      error: message || USER_ERROR_MESSAGES.forbidden,
      kind: "permission",
      referenceCode,
      status: "forbidden",
    },
    { status: 403 }
  );
}
