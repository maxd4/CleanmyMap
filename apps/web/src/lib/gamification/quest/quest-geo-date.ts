import "server-only";

import { z } from "zod";
import { verifyQuestSecret } from "./quest-policy";

const EARTH_MEAN_RADIUS_METERS = 6_371_008.8;

type QuestGeoPoint = Readonly<{ lat: number; lng: number }>;
export type QuestGeoTarget = Readonly<{ lat: number; lng: number }>;

export function isAtMaxZoom(
  currentZoom: number,
  maxZoom: number,
  epsilon: number = 0,
): boolean {
  if (!Number.isFinite(currentZoom) || !Number.isFinite(maxZoom)
    || !Number.isFinite(epsilon) || epsilon < 0) {
    return false;
  }
  // Epsilon is validated for callers, but never lowers the strict max-zoom floor.
  return currentZoom >= maxZoom;
}

function isValidPoint(point: QuestGeoPoint): boolean {
  return Number.isFinite(point.lat) && point.lat >= -90 && point.lat <= 90
    && Number.isFinite(point.lng) && point.lng >= -180 && point.lng <= 180;
}

export function isWithinGeoTarget(
  point: QuestGeoPoint,
  target: QuestGeoTarget,
  toleranceMeters: number,
): boolean {
  if (!isValidPoint(point) || !isValidPoint(target)
    || !Number.isFinite(toleranceMeters) || toleranceMeters < 0) {
    return false;
  }

  const radiansPerDegree = Math.PI / 180;
  const pointLatitude = point.lat * radiansPerDegree;
  const targetLatitude = target.lat * radiansPerDegree;
  const latDelta = (target.lat - point.lat) * radiansPerDegree;
  const lngDelta = (target.lng - point.lng) * radiansPerDegree;
  const haversine = Math.sin(latDelta / 2) ** 2
    + Math.cos(pointLatitude) * Math.cos(targetLatitude)
    * Math.sin(lngDelta / 2) ** 2;
  const distanceMeters = 2 * EARTH_MEAN_RADIUS_METERS
    * Math.asin(Math.sqrt(Math.min(1, Math.max(0, haversine))));
  return distanceMeters <= toleranceMeters;
}

type QuestDateParts = Readonly<{ year: number; month: number; day: number }>;

function parseQuestDateParts(value: string): QuestDateParts | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const localized = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(value);
  if (!iso && !localized) return null;

  return {
    year: Number(iso?.[1] ?? localized?.[3]),
    month: Number(iso?.[2] ?? localized?.[2]),
    day: Number(iso?.[3] ?? localized?.[1]),
  };
}

function isValidQuestCalendarDate({ year, month, day }: QuestDateParts): boolean {
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function normalizeQuestDateInput(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const parts = parseQuestDateParts(raw.trim());
  if (!parts || !isValidQuestCalendarDate(parts)) return null;
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function verifyQuestDateInput(
  raw: string,
  expectedHash: string,
  salt: string,
): boolean {
  const normalized = normalizeQuestDateInput(raw);
  return normalized !== null && verifyQuestSecret(normalized, expectedHash, salt);
}

export const questDateInputSchema = z.string().trim().max(10).transform((raw, context) => {
  const normalized = normalizeQuestDateInput(raw);
  if (normalized === null) {
    context.addIssue({ code: "custom", message: "Date invalide" });
    return z.NEVER;
  }
  return normalized;
});
