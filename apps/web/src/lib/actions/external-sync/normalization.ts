import { createHash } from "node:crypto";
import type { ExternalActionEvent } from "./types";

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized || null;
}

function validDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}

function validTime(value: unknown): string | null {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return value;
}

function validHttpsUrl(value: unknown): string | null {
  const candidate = text(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function normalizeExternalActionEvent(input: {
  source: ExternalActionEvent["source"];
  externalId: unknown;
  externalUrl: unknown;
  title: unknown;
  description?: unknown;
  actionDate: unknown;
  startTime?: unknown;
  endTime?: unknown;
  meetingPoint?: unknown;
  commune?: unknown;
  address?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  activityType?: unknown;
  registrationUrl?: unknown;
  routeReference?: unknown;
  crossReferences?: unknown;
  sourceRevision?: unknown;
  observedAt: unknown;
  externalStatus?: unknown;
}): ExternalActionEvent | null {
  const required = normalizeRequiredEventFields(input);
  if (!required) return null;
  return {
    source: input.source,
    ...required,
    timezone: "Europe/Paris",
    ...normalizeOptionalEventFields(input),
    observedAt: required.observedAt,
    externalStatus: normalizeExternalStatus(input.externalStatus),
  };
}

type RequiredEventFields = {
  externalId: string;
  externalUrl: string;
  title: string;
  actionDate: string;
  observedAt: string;
};

function normalizeRequiredEventFields(input: {
  externalId: unknown;
  externalUrl: unknown;
  title: unknown;
  actionDate: unknown;
  observedAt: unknown;
}): RequiredEventFields | null {
  const externalId = text(input.externalId);
  const externalUrl = validHttpsUrl(input.externalUrl);
  const title = text(input.title);
  const actionDate = validDate(input.actionDate);
  const observedAt = typeof input.observedAt === "string" && Number.isFinite(Date.parse(input.observedAt))
    ? new Date(input.observedAt).toISOString()
    : null;
  if (!externalId || externalId.length > 300 || !externalUrl || !title || title.length > 300 || !actionDate || !observedAt) return null;
  return { externalId, externalUrl, title, actionDate, observedAt };
}

function normalizeOptionalEventFields(input: {
  description?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  meetingPoint?: unknown;
  commune?: unknown;
  address?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  activityType?: unknown;
  registrationUrl?: unknown;
  routeReference?: unknown;
  crossReferences?: unknown;
  sourceRevision?: unknown;
}): Partial<Omit<ExternalActionEvent, "source" | "externalId" | "externalUrl" | "title" | "actionDate" | "observedAt" | "externalStatus" | "timezone">> {
  return {
    ...normalizeDescriptionAndLocation(input),
    ...normalizeScheduleAndActivity(input),
    ...normalizeCoordinates(input),
  };
}

function normalizeDescriptionAndLocation(input: {
  description?: unknown;
  meetingPoint?: unknown;
  commune?: unknown;
  address?: unknown;
}): Pick<ExternalActionEvent, "description" | "meetingPoint" | "commune" | "address"> {
  const description = boundedText(input.description, 4000);
  const meetingPoint = boundedText(input.meetingPoint, 500);
  const commune = boundedText(input.commune, 160);
  const address = boundedText(input.address, 500);
  return {
    ...(description ? { description } : {}),
    ...(meetingPoint ? { meetingPoint } : {}),
    ...(commune ? { commune } : {}),
    ...(address ? { address } : {}),
  };
}

function normalizeScheduleAndActivity(input: {
  startTime?: unknown;
  endTime?: unknown;
  activityType?: unknown;
  registrationUrl?: unknown;
  routeReference?: unknown;
  crossReferences?: unknown;
  sourceRevision?: unknown;
}): Pick<ExternalActionEvent, "startTime" | "endTime" | "activityType" | "registrationUrl" | "routeReference" | "crossReferences" | "sourceRevision"> {
  const startTime = validTime(input.startTime);
  const endTime = validTime(input.endTime);
  const activityType = boundedText(input.activityType, 120);
  const registrationUrl = validHttpsUrl(input.registrationUrl);
  const routeReference = boundedText(input.routeReference, 500);
  const crossReferences = normalizeCrossReferences(input.crossReferences);
  const sourceRevision = boundedText(input.sourceRevision, 300);
  return {
    ...(startTime ? { startTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(activityType ? { activityType } : {}),
    ...(registrationUrl ? { registrationUrl } : {}),
    ...(routeReference ? { routeReference } : {}),
    ...(crossReferences.length ? { crossReferences } : {}),
    ...(sourceRevision ? { sourceRevision } : {}),
  };
}

function normalizeCoordinates(input: { latitude?: unknown; longitude?: unknown }): Pick<ExternalActionEvent, "latitude" | "longitude"> {
  const latitude = typeof input.latitude === "number" && Number.isFinite(input.latitude) && input.latitude >= -90 && input.latitude <= 90 ? input.latitude : null;
  const longitude = typeof input.longitude === "number" && Number.isFinite(input.longitude) && input.longitude >= -180 && input.longitude <= 180 ? input.longitude : null;
  return {
    ...(latitude !== null ? { latitude } : {}),
    ...(longitude !== null ? { longitude } : {}),
  };
}

function boundedText(value: unknown, limit: number): string | null {
  const normalized = text(value);
  return normalized ? normalized.slice(0, limit) : null;
}

function normalizeCrossReferences(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap((candidate) => {
    const url = validHttpsUrl(candidate);
    return url ? [url] : [];
  }))].slice(0, 8);
}

function normalizeExternalStatus(value: unknown): ExternalActionEvent["externalStatus"] {
  return value === "published" || value === "cancelled" ? value : "unknown";
}

function normalizeIdentityText(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr-FR").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

/** Exact, conservative identity for cross-platform duplicates; incomplete data is never fuzzy-matched. */
export function buildExternalActionIdentityHash(event: ExternalActionEvent, organizerDirectoryId: string): string | null {
  const startTime = event.startTime;
  const commune = normalizeIdentityText(event.commune ?? null);
  const location = normalizeIdentityText(event.meetingPoint ?? event.address ?? null);
  const route = normalizeIdentityText(event.routeReference ?? null);
  if (!organizerDirectoryId.trim() || !startTime || !commune || !location || !route) return null;
  const identity = [organizerDirectoryId.trim(), event.actionDate, startTime, commune, location, route].join("\u001f");
  return createHash("sha256").update(identity).digest("hex");
}

export function isExternalActionPublishAdmissible(event: ExternalActionEvent, now = new Date()): boolean {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: event.timezone }).format(now);
  return event.externalStatus === "published" && event.actionDate >= today && Boolean(event.title && (event.meetingPoint || event.address || event.commune));
}
