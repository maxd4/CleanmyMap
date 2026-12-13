import { buildWeatherPointRecommendations } from "@/lib/actions/action-preparation-checklist";
import { ACTION_DURATION_MAX_MINUTES, normalizeClockTime } from "@/lib/actions/time-contract";
import { formatCivilDateInTimeZone, parseCivilDateAsUtc, parseDateTimeLocalInTimeZone } from "@/lib/time/civil-date";
import type { OpenMeteoForecastResponse } from "@/lib/weather/open-meteo-client";
import { evaluateWeatherWindowRisk } from "@/lib/weather/ops-weather";
import { hasCompleteHourlyCoverage, selectWindowPoints } from "@/lib/weather/planner-weather-summary";
import type { PlannerWeatherWindow } from "@/lib/weather/planner-weather";

type Schedule = { actionDate: string; meetingTime: string; departureTime: string; durationMinutes: string; actionTimezone: string; eventStartTime: string; eventEndTime: string };

/** A civil-time adapter, not an instant calculation. Reject ambiguous / missing local hours. */
export function scheduleWeatherWindow(schedule: Schedule, date = schedule.actionDate): PlannerWeatherWindow | null {
  if (!parseCivilDateAsUtc(date)) return null;
  const departure = normalizeClockTime(schedule.departureTime);
  const meeting = normalizeClockTime(schedule.meetingTime);
  const duration = schedule.durationMinutes.trim() ? Number(schedule.durationMinutes) : NaN;
  if ((schedule.meetingTime.trim() && !meeting) || (meeting && departure && meeting > departure)) return null;
  if (!departure || !Number.isInteger(duration) || duration <= 0 || duration > ACTION_DURATION_MAX_MINUTES) return null;
  const start = meeting && meeting < departure ? meeting : departure;
  const departCivil = Date.parse(`${date}T${departure}:00Z`);
  const endCivil = new Date(departCivil + duration * 60_000).toISOString().slice(0, 16);
  const globalStart = normalizeClockTime(schedule.eventStartTime);
  const globalEnd = normalizeClockTime(schedule.eventEndTime);
  if ((schedule.eventStartTime.trim() && !globalStart) || (schedule.eventEndTime.trim() && !globalEnd)) return null;
  if ((globalStart && !globalEnd) || (!globalStart && globalEnd)) return null;
  // Existing global event window may include arrival/organization time. Do not ignore it.
  const startAt = globalStart && globalStart < start ? `${date}T${globalStart}` : `${date}T${start}`;
  const explicitEnd = globalEnd ? `${date}T${globalEnd}` : null;
  if (globalStart && globalEnd && globalEnd <= globalStart) return null;
  const endAt = explicitEnd && explicitEnd > endCivil ? explicitEnd : endCivil;
  try {
    // Reject windows crossing a DST discontinuity; the provider's civil rows cannot prove continuous coverage there.
    const startInstant = parseDateTimeLocalInTimeZone(startAt, schedule.actionTimezone);
    const endInstant = parseDateTimeLocalInTimeZone(endAt, schedule.actionTimezone);
    if (endInstant.getTime() <= startInstant.getTime() || endInstant.getTime() - startInstant.getTime() !== Date.parse(`${endAt}:00Z`) - Date.parse(`${startAt}:00Z`)) return null;
  } catch { return null; }
  return { startAt, endAt };
}

export function assessScheduleWeather(forecast: OpenMeteoForecastResponse, window: PlannerWeatherWindow) {
  const points = selectWindowPoints(forecast, window);
  if (!hasCompleteHourlyCoverage(points, window)) return null;
  const values = points.flatMap((p) => p.temperatureC !== null && p.precipitationMm !== null && p.windKmh !== null && Number.isFinite(p.temperatureC) && Number.isFinite(p.precipitationMm) && Number.isFinite(p.windKmh)
    ? [{ time: p.time, temperature: p.temperatureC, rain: p.precipitationMm, wind: p.windKmh }] : []);
  if (values.length !== points.length) return null;
  const risk = evaluateWeatherWindowRisk(values);
  if (!risk) return null;
  const rainExpected = values.some((p) => p.rain > 0);
  return {
    risk, rainExpected,
    recommendations: buildWeatherPointRecommendations(points, risk.operationalLimitMinutes),
    minTemperature: Math.min(...values.map((p) => p.temperature)),
    maxTemperature: Math.max(...values.map((p) => p.temperature)),
    maxWind: Math.max(...values.map((p) => p.wind)),
    maxHourlyRain: Math.max(...values.map((p) => p.rain)),
    favorable: risk.level === "vert" && !rainExpected,
  };
}

/** Earliest subsequent forecast date with same hours/duration and complete, dry, nominal coverage. */
export function findAlternativeWeatherDate(forecast: OpenMeteoForecastResponse, schedule: Schedule, now = new Date()): string | null {
  const today = formatCivilDateInTimeZone(now, schedule.actionTimezone);
  const dates = [...new Set((forecast.hourly?.time ?? []).map((time) => time.slice(0, 10)))].sort();
  for (const date of dates) {
    if (date <= schedule.actionDate || date < today) continue;
    const window = scheduleWeatherWindow(schedule, date);
    if (window && assessScheduleWeather(forecast, window)?.favorable) return date;
  }
  return null;
}
