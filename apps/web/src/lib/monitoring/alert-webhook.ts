import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";

const sentryEventSchema = z.object({
  action: z.string().trim().min(1).max(80).optional(),
  issueId: z.string().trim().min(1).max(120).optional(),
  shortId: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(500).optional(),
  level: z.string().trim().min(1).max(40).optional(),
  project: z.string().trim().min(1).max(120).optional(),
  permalink: z.string().trim().url().max(2048).optional(),
}).strict().refine((value) => Boolean(value.issueId || value.shortId || value.title));

const uptimeRobotEventSchema = z.object({
  monitorId: z.union([z.string(), z.number()]).transform(String).pipe(z.string().trim().min(1).max(80)),
  monitorName: z.string().trim().min(1).max(200),
  monitorUrl: z.string().trim().max(2048).optional(),
  alertType: z.string().trim().min(1).max(80),
  alertDetails: z.string().trim().max(1000).optional(),
  alertDateTime: z.string().trim().max(80).optional(),
}).strict();

type SentryAlertEvent = z.infer<typeof sentryEventSchema>;
type UptimeRobotAlertEvent = z.infer<typeof uptimeRobotEventSchema>;

export function verifySentryWebhookSignature(
  rawBody: Uint8Array,
  signature: string | null,
  secret: string | undefined,
): boolean {
  const expectedSecret = secret?.trim();
  if (!expectedSecret || !signature || signature.length > 128) return false;

  const signatureMatch = /^([a-f\d]{64})$/iu.exec(signature.trim());
  const supplied = Buffer.from(signatureMatch?.[1] ?? "0".repeat(64), "hex");
  const expected = createHmac("sha256", expectedSecret).update(rawBody).digest();
  return timingSafeEqual(supplied, expected) && Boolean(signatureMatch);
}

export function verifyUptimeRobotWebhookSecret(
  suppliedSecret: string | null,
  configuredSecret: string | undefined,
): boolean {
  const expected = configuredSecret?.trim();
  const supplied = suppliedSecret?.trim() ?? "";
  if (!expected) return false;
  const suppliedDigest = createHmac("sha256", expected).update(supplied).digest();
  const expectedDigest = createHmac("sha256", expected).update(expected).digest();
  return timingSafeEqual(suppliedDigest, expectedDigest)
    && supplied.length > 0
    && supplied.length <= 512;
}

export function parseSentryAlertEvent(value: unknown): SentryAlertEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!record.data || typeof record.data !== "object" || Array.isArray(record.data)) return null;
  const data = record.data as Record<string, unknown>;
  if (!data.issue || typeof data.issue !== "object" || Array.isArray(data.issue)) return null;
  const issue = data.issue as Record<string, unknown>;
  const project = issue.project && typeof issue.project === "object" && !Array.isArray(issue.project)
    ? (issue.project as Record<string, unknown>).name
    : undefined;
  const parsed = sentryEventSchema.safeParse({
    action: record.action,
    issueId: issue.id,
    shortId: issue.shortId,
    title: issue.title,
    level: issue.level,
    project,
    permalink: issue.permalink,
  });
  if (!parsed.success) return null;
  if (parsed.data.permalink && !isSafeHttpsUrl(parsed.data.permalink)) return null;
  return parsed.data;
}

export function parseUptimeRobotAlertEvent(value: unknown): UptimeRobotAlertEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const parsed = uptimeRobotEventSchema.safeParse({
    monitorId: record.monitorID,
    monitorName: record.monitorFriendlyName,
    monitorUrl: record.monitorURL,
    alertType: typeof (record.alertTypeFriendlyName ?? record.alertType) === "string"
      || typeof (record.alertTypeFriendlyName ?? record.alertType) === "number"
      ? String(record.alertTypeFriendlyName ?? record.alertType)
      : record.alertTypeFriendlyName ?? record.alertType,
    alertDetails: record.alertDetails,
    alertDateTime: record.alertDateTime,
  });
  if (!parsed.success) return null;
  if (parsed.data.monitorUrl && !isSafeMonitorUrl(parsed.data.monitorUrl)) return null;
  return parsed.data;
}

export function sanitizeMonitoringText(value: string, maxLength: number): string {
  const sanitized = value
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/gu, "[redacted email]")
    .replace(/\bBearer\s+\S+/giu, "Bearer [redacted]")
    .replace(/\b(token|secret|password|api[_-]?key)\s*[:=]\s*\S+/giu, "$1=[redacted]")
    .replace(/\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/gu, "[redacted token]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/gu, (candidate) => isIP(candidate) ? "[redacted IP]" : candidate)
    .replace(/\b(?:[a-f\d]{0,4}:){2,7}[a-f\d]{0,4}\b/giu, (candidate) => isIP(candidate) ? "[redacted IP]" : candidate);
  return sanitized.slice(0, maxLength);
}

function isSafeHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}
function isSafeMonitorUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:")
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
}
