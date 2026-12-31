import { getResendClient } from "./resend";
import { resolveEmailFrom, resolveEmailReplyTo } from "@/lib/email-config";
import {
  appendServiceEmailEvent,
  countServiceEmailRecipientsForActorSince,
  finishServiceEmailReservation,
  reserveServiceEmailRecipients,
} from "@/lib/environmental-impact-estimator/service-email-events-store";
import { logFailure, logWarning } from "@/lib/logging/failure-log";

const SERVICE_EMAIL_DAILY_LIMIT = 2;

export class EmailQuotaExceededError extends Error {
  readonly code = "email_quota_exceeded";
  readonly status = 429;
  readonly actorUserId: string;
  readonly limit: number;
  readonly remaining: number;

  constructor(params: { actorUserId: string; limit: number; remaining: number }) {
    super("Quota quotidienne d'envoi d'emails atteinte.");
    this.name = "EmailQuotaExceededError";
    this.actorUserId = params.actorUserId;
    this.limit = params.limit;
    this.remaining = params.remaining;
  }
}

export type EmailPayload = {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  actorUserId?: string | null;
  quotaPolicy?: "actor_daily" | "none";
  /** Reuse the same key when retrying the same logical delivery. */
  idempotencyKey?: string;
  meta?: Record<string, unknown>;
};

export function buildUnsubscribeHeaders({
  unsubscribeUrl,
  contactEmail,
}: {
  unsubscribeUrl: string;
  contactEmail: string;
}): Record<string, string> {
  if (/[\r\n]/u.test(unsubscribeUrl)) {
    throw new TypeError("L’URL de désinscription ne peut pas contenir de saut de ligne.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(unsubscribeUrl);
  } catch {
    throw new TypeError("L’URL de désinscription doit être une URL HTTPS valide.");
  }
  if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
    throw new TypeError("L’URL de désinscription doit utiliser HTTPS sans identifiants.");
  }

  const normalizedEmail = contactEmail.trim();
  if (!/^[^\s@<>(),;:]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/u.test(normalizedEmail)) {
    throw new TypeError("L’adresse de contact de désinscription est invalide.");
  }

  return {
    "List-Unsubscribe": `<${parsedUrl.toString()}>, <mailto:${normalizedEmail}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

function getRecipientCount(to: string | string[]): number {
  return Array.isArray(to) ? to.length : 1;
}

const PROVIDER_ERROR_FIELD_MAX_LENGTH = 240;
const PROVIDER_ERROR_MAX_LENGTH = 960;

function redactProviderErrorText(value: string): string {
  return value
    .replace(/\b(bearer|basic)\s+[^\s,;]+/giu, "$1 [redacted]")
    .replace(
      /\b(api[_ -]?key|authorization|cookie|password|secret|token)\b(\s*[:=]\s*)(?:(?:bearer|basic)\s+)?[^\s,;}]+/giu,
      "$1$2[redacted]",
    )
    .slice(0, PROVIDER_ERROR_FIELD_MAX_LENGTH);
}

function safeProviderErrorField(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  if (typeof value === "number" && !Number.isFinite(value)) return undefined;
  const normalized = String(value).trim();
  return normalized ? redactProviderErrorText(normalized) : undefined;
}

function readProviderErrorField(error: object, field: string): unknown {
  try {
    return (error as Record<string, unknown>)[field];
  } catch {
    return undefined;
  }
}

function describeProviderError(error: unknown): string {
  if (typeof error === "string") {
    return redactProviderErrorText(error) || "Unknown Resend error";
  }

  if (typeof error === "object" && error !== null) {
    const details = ["name", "message", "statusCode", "status", "code"]
      .map((field) => {
        const value = safeProviderErrorField(readProviderErrorField(error, field));
        return value ? `${field}=${value}` : null;
      })
      .filter((value): value is string => value !== null)
      .join("; ");

    if (details) return details.slice(0, PROVIDER_ERROR_MAX_LENGTH);
  }

  return safeProviderErrorField(error) ?? "Unknown Resend error";
}

export function isEmailQuotaExceededError(error: unknown): error is EmailQuotaExceededError {
  return error instanceof EmailQuotaExceededError;
}

async function reserveQuotaForDelivery(params: {
  actorUserId: string | null;
  quotaPolicy: EmailPayload["quotaPolicy"];
  idempotencyKey: string;
  recipientCount: number;
}): Promise<{ reserved: boolean; replayedId?: string | null }> {
  if (!params.actorUserId || params.quotaPolicy === "none") return { reserved: false };
  const reservation = await reserveServiceEmailRecipients({
    actorUserId: params.actorUserId,
    reservation: { idempotencyKey: params.idempotencyKey, recipientCount: params.recipientCount },
    limit: SERVICE_EMAIL_DAILY_LIMIT,
  });
  if (reservation.status === "quota_exceeded") {
    throw new EmailQuotaExceededError({
      actorUserId: params.actorUserId,
      limit: SERVICE_EMAIL_DAILY_LIMIT,
      remaining: reservation.remaining,
    });
  }
  if (reservation.status === "in_progress") {
    throw new Error("Email delivery with this idempotency key is still unresolved.");
  }
  if (reservation.status === "rejected") {
    throw new Error("Email delivery with this idempotency key was already rejected. Use a new idempotency key to retry.");
  }
  if (reservation.status === "already_confirmed") {
    return { reserved: false, replayedId: reservation.messageId };
  }
  return { reserved: true };
}

async function reconcileReservation(params: {
  actorUserId: string | null;
  idempotencyKey: string;
  status: "confirmed" | "rejected" | "uncertain";
  messageId?: string | null;
}) {
  if (!params.actorUserId) return;
  try {
    await finishServiceEmailReservation({
      actorUserId: params.actorUserId,
      idempotencyKey: params.idempotencyKey,
      status: params.status,
      messageId: params.messageId,
    });
  } catch (error) {
    logWarning("EmailService", "Failed to reconcile email quota reservation", {
      actorUserId: params.actorUserId,
      status: params.status,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function ensureEmailQuotaAvailable(
  actorUserId: string,
  requiredCount = 1,
): Promise<void> {
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const sentCount = await countServiceEmailRecipientsForActorSince({
    actorUserId,
    sinceIso,
    statuses: ["sent"],
  });

  if (sentCount + requiredCount > SERVICE_EMAIL_DAILY_LIMIT) {
    throw new EmailQuotaExceededError({
      actorUserId,
      limit: SERVICE_EMAIL_DAILY_LIMIT,
      remaining: Math.max(0, SERVICE_EMAIL_DAILY_LIMIT - sentCount),
    });
  }
}

async function recordEmailEvent(params: {
  actorUserId: string | null;
  provider: "resend" | "mock";
  recipientCount: number;
  subject: string;
  status: "sent" | "mocked" | "missing_config" | "error";
  messageId: string | null;
  idempotencyKey?: string;
  meta?: Record<string, unknown>;
}) {
  try {
    await appendServiceEmailEvent({
      at: new Date().toISOString(),
      provider: params.provider,
      actorUserId: params.actorUserId,
      recipientCount: params.recipientCount,
      subject: params.subject,
      status: params.status,
      messageId: params.messageId,
      idempotencyKey: params.idempotencyKey,
      meta: params.meta,
    });
  } catch (error) {
    logWarning("EmailService", "Failed to record email event", {
      subject: params.subject,
      actorUserId: params.actorUserId,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

async function sendMockEmail(params: {
  actorUserId: string | null;
  recipientCount: number;
  subject: string;
  meta?: Record<string, unknown>;
  from: string | undefined;
  replyTo: string | undefined;
  reason: "missing_resend" | "missing_sender";
}) {
  if (params.reason === "missing_resend") {
    logWarning("EmailService", "RESEND_API_KEY missing, logging email instead", {
      subject: params.subject,
      from: params.from,
      replyTo: params.replyTo,
    });
  } else {
    logFailure("EmailService", "Missing sender configuration", undefined, {
      subject: params.subject,
    });
  }

  await recordEmailEvent({
    actorUserId: params.actorUserId,
    provider: "mock",
    recipientCount: params.recipientCount,
    subject: params.subject,
    status: params.reason === "missing_resend" ? "mocked" : "missing_config",
    messageId: params.reason === "missing_resend" ? "mock_id" : null,
    meta: params.meta,
  });

  return params.reason === "missing_resend"
    ? { id: "mock_id", status: "mocked" as const }
    : { id: null, status: "missing_config" as const };
}

async function sendRealEmail(params: {
  actorUserId: string | null;
  recipientCount: number;
  to: string | string[];
  subject: string;
  html: string;
  headers?: Record<string, string>;
  from: string;
  replyTo: string | undefined;
  idempotencyKey: string;
  meta?: Record<string, unknown>;
}) {
  const resend = getResendClient();
  if (!resend) {
    return sendMockEmail({
      actorUserId: params.actorUserId,
      recipientCount: params.recipientCount,
      subject: params.subject,
      meta: params.meta,
      from: params.from,
      replyTo: params.replyTo,
      reason: "missing_resend",
    });
  }

  const { data, error } = await resend.emails.send({
    from: params.from,
    to: params.to,
    subject: params.subject,
    html: params.html,
    replyTo: params.replyTo,
    ...(params.headers ? { headers: params.headers } : {}),
  }, { idempotencyKey: params.idempotencyKey });

  if (error) {
    throw error;
  }

  await recordEmailEvent({
    actorUserId: params.actorUserId,
    provider: "resend",
    recipientCount: params.recipientCount,
    subject: params.subject,
    status: "sent",
    messageId: data?.id ?? null,
    idempotencyKey: params.idempotencyKey,
    meta: params.meta,
  });

  return { id: data?.id, status: "sent" as const };
}

/**
 * Unified Email Service.
 * Centralizes sending logic, error handling and dev-mode mocking.
 */
export async function sendEmail(payload: EmailPayload) {
  const from = payload.from?.trim() || resolveEmailFrom();
  const replyTo = payload.replyTo?.trim() || resolveEmailReplyTo();
  const actorUserId = payload.actorUserId?.trim() || null;
  const recipientCount = getRecipientCount(payload.to);

  if (!from) {
    return sendMockEmail({
      actorUserId,
      recipientCount,
      subject: payload.subject,
      meta: payload.meta,
      from,
      replyTo,
      reason: "missing_sender",
    });
  }

  const resend = getResendClient();
  if (!resend) {
    return sendMockEmail({
      actorUserId,
      recipientCount,
      subject: payload.subject,
      meta: payload.meta,
      from,
      replyTo,
      reason: "missing_resend",
    });
  }

  const idempotencyKey = payload.idempotencyKey?.trim() || crypto.randomUUID();
  const reservation = await reserveQuotaForDelivery({
    actorUserId,
    quotaPolicy: payload.quotaPolicy,
    idempotencyKey,
    recipientCount,
  });
  if (reservation.replayedId !== undefined) {
    return { id: reservation.replayedId ?? undefined, status: "sent" as const };
  }

  try {
    const result = await sendRealEmail({
      actorUserId,
      recipientCount,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      headers: payload.headers,
      from: from!,
      replyTo,
      idempotencyKey,
      meta: payload.meta,
    });
    if (reservation.reserved) await reconcileReservation({ actorUserId, idempotencyKey, status: "confirmed", messageId: result.id ?? null });
    return result;
  } catch (error) {
    const errorDiagnostic = describeProviderError(error);
    logFailure("EmailService", "Send failed", undefined, {
      reason: errorDiagnostic,
    });
    await recordEmailEvent({
      actorUserId,
      provider: "resend",
      recipientCount,
      subject: payload.subject,
      status: "error",
      messageId: null,
      idempotencyKey,
      meta: {
        ...(payload.meta ?? {}),
        error: errorDiagnostic,
      },
    });
    if (reservation.reserved) {
      await reconcileReservation({ actorUserId, idempotencyKey, status: isDefiniteProviderRefusal(error) ? "rejected" : "uncertain" });
    }
    throw error;
  }
}

function isDefiniteProviderRefusal(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = readProviderErrorField(error, "statusCode") ?? readProviderErrorField(error, "status");
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 409;
}
