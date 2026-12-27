import { buildWeatherPointRecommendations } from "@/lib/actions/action-preparation-checklist";
import { ACTION_DURATION_MAX_MINUTES, normalizeClockTime } from "@/lib/actions/time-contract";
import { formatCivilDateInTimeZone, parseCivilDateAsUtc, parseDateTimeLocalInTimeZone } from "@/lib/time/civil-date";
import type { OpenMeteoForecastResponse } from "@/lib/weather/open-meteo-client";
import { evaluateWeatherWindowRisk } from "@/lib/weather/ops-weather";
import { hasCompleteHourlyCoverage, selectWindowPoints } from "@/lib/weather/planner-weather-summary";
import type { PlannerWeatherWindow } from "@/lib/weather/planner-weather";

type Schedule = { actionDate: string; meetingTime: string; departureTime: string; durationMinutes: string; actionTimezone: string; eventStartTime: string; eventEndTime: string };

type CivilScheduleWindow = { startAt: string; endAt: string };

function resolveCivilScheduleWindow(schedule: Schedule, date: string): CivilScheduleWindow | null {
  const departure = normalizeClockTime(schedule.departureTime);
  const meeting = normalizeClockTime(schedule.meetingTime);
  const duration = schedule.durationMinutes.trim() ? Number(schedule.durationMinutes) : NaN;
  if ((schedule.meetingTime.trim() && !meeting) || (meeting && departure && meeting > departure)) return null;
  if (!departure || !Number.isInteger(duration) || duration <= 0 || duration > ACTION_DURATION_MAX_MINUTES) return null;
  const start = meeting && meeting < departure ? meeting : departure;
  const departureCivil = Date.parse(`${date}T${departure}:00Z`);
  const endCivil = new Date(departureCivil + duration * 60_000).toISOString().slice(0, 16);
  return { startAt: `${date}T${start}`, endAt: endCivil };
}

function includeExplicitEventWindow(schedule: Schedule, window: CivilScheduleWindow): CivilScheduleWindow | null {
  const globalStart = normalizeClockTime(schedule.eventStartTime);
  const globalEnd = normalizeClockTime(schedule.eventEndTime);
  if ((schedule.eventStartTime.trim() && !globalStart) || (schedule.eventEndTime.trim() && !globalEnd)) return null;
  if ((globalStart && !globalEnd) || (!globalStart && globalEnd)) return null;
  if (globalStart && globalEnd && globalEnd <= globalStart) return null;
  const date = schedule.actionDate;
  const eventStart = globalStart ? `${date}T${globalStart}` : null;
  const eventEnd = globalEnd ? `${date}T${globalEnd}` : null;
  return {
    startAt: eventStart && eventStart < window.startAt ? eventStart : window.startAt,
    endAt: eventEnd && eventEnd > window.endAt ? eventEnd : window.endAt,
  };
}

function hasContinuousCivilTimeWindow(schedule: Schedule, window: CivilScheduleWindow): boolean {
  try {
    const startInstant = parseDateTimeLocalInTimeZone(window.startAt, schedule.actionTimezone);
    const endInstant = parseDateTimeLocalInTimeZone(window.endAt, schedule.actionTimezone);
    return endInstant.getTime() > startInstant.getTime()
      && endInstant.getTime() - startInstant.getTime() === Date.parse(`${window.endAt}:00Z`) - Date.parse(`${window.startAt}:00Z`);
  } catch {
    return false;
  }
}

/** A civil-time adapter, not an instant calculation. Reject ambiguous / missing local hours. */
export function scheduleWeatherWindow(schedule: Schedule, date = schedule.actionDate): PlannerWeatherWindow | null {
  if (!parseCivilDateAsUtc(date)) return null;
  const civilWindow = resolveCivilScheduleWindow(schedule, date);
  if (!civilWindow) return null;
  // Existing global event window may include arrival/organization time. Do not ignore it.
  const completeWindow = includeExplicitEventWindow({ ...schedule, actionDate: date }, civilWindow);
  if (!completeWindow || !hasContinuousCivilTimeWindow(schedule, completeWindow)) return null;
  return completeWindow;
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
