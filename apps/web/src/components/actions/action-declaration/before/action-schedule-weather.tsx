"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { normalizeIanaTimeZone, formatCivilDateInLocale, parseCivilDateAsUtc, formatCivilDateInTimeZone, parseDateTimeLocalInTimeZone } from "@/lib/time/civil-date";
import { fetchOpenMeteoForecast } from "@/lib/weather/open-meteo-client";
import type { OpenMeteoForecastResponse } from "@/lib/weather/open-meteo-client";
import { PLANNER_WEATHER_FORECAST_DAYS } from "@/lib/weather/planner-weather";
import { swrRecentViewOptions } from "@/lib/swr-config";
import { buildWeatherLocationFromCoordinates } from "@/components/sections/rubriques/weather/weather-data.model";
import type { FormState } from "../model";
import { assessScheduleWeather, findAlternativeWeatherDate, scheduleWeatherWindow } from "./action-schedule-weather.model";

type WeatherAssessment = ReturnType<typeof assessScheduleWeather>;

function ScheduleWeatherAssessmentDetails({
  assessment,
  warning,
  window,
  dayIndex,
  min,
  max,
  rain,
  alternative,
  onChangeDate,
  onClose,
  open,
  onToggle,
}: {
  assessment: WeatherAssessment | null;
  warning: boolean;
  window: ReturnType<typeof scheduleWeatherWindow>;
  dayIndex: number;
  min: number | null | undefined;
  max: number | null | undefined;
  rain: number | null | undefined;
  alternative: string | null;
  onChangeDate: (date: string) => void;
  onClose: () => void;
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  const title = assessment
    ? `${assessment.minTemperature}–${assessment.maxTemperature} °C · ${warning ? "Conditions à surveiller" : "Créneau favorable prévu"}`
    : min != null && max != null && !window ? `${min}–${max} °C · prévision du jour` : "Prévision du créneau indisponible";
  return <>
    <p role="status">{title}</p>
    {!window && dayIndex >= 0 ? <p>{rain != null ? `Pluie prévue sur la journée : ${rain} mm. ` : ""}Précisez le départ et la durée pour évaluer le créneau.</p> : null}
    {window && !assessment ? <p>Pas de prévision horaire complète pour ce créneau.</p> : null}
    {assessment && warning ? <CmmDisclosure summary="Alerte météo et solutions" tone="amber" size="sm" open={open} onToggle={onToggle}>
      <div className="space-y-2">
        {assessment.rainExpected ? <p>Pluie prévue, jusqu’à {assessment.maxHourlyRain} mm/h.</p> : null}
        {assessment.risk.level !== "vert" ? <ul className="list-disc pl-5">{assessment.risk.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
        {assessment.recommendations.length ? <><p className="font-semibold">Adapter la collecte</p><ul className="list-disc pl-5">{assessment.recommendations.map((tip) => <li key={tip.key}>{tip.label}</li>)}</ul></> : null}
        <p>Vent maximal prévu : {assessment.maxWind} km/h. Prévision indicative, pas une vigilance officielle de canicule.</p>
        {alternative ? <><p>Autre date au même horaire, sans pluie prévue ni seuil opérationnel dépassé : {formatCivilDateInLocale(alternative, "fr-FR")}.</p><CmmButton type="button" tone="secondary" size="sm" onClick={() => { onChangeDate(alternative); onClose(); }}>Choisir cette date</CmmButton></> : <p>Aucune autre date favorable dans les prévisions disponibles.</p>}
      </div>
    </CmmDisclosure> : null}
  </>;
}

function ScheduleWeatherForecastBody({
  hasLocation,
  date,
  today,
  horizonEnd,
  isLoading,
  error,
  retry,
  assessment,
  warning,
  window,
  dayIndex,
  min,
  max,
  rain,
  alternative,
  onChangeDate,
  open,
  onToggle,
}: {
  hasLocation: boolean;
  date: string;
  today: string;
  horizonEnd: string;
  isLoading: boolean;
  error: unknown;
  retry: () => void;
  assessment: WeatherAssessment | null;
  warning: boolean;
  window: ReturnType<typeof scheduleWeatherWindow>;
  dayIndex: number;
  min: number | null | undefined;
  max: number | null | undefined;
  rain: number | null | undefined;
  alternative: string | null;
  onChangeDate: (date: string) => void;
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  if (!hasLocation) return <p>Choisissez le lieu pour afficher la météo.</p>;
  if (date < today) return <p>Prévision indisponible pour cette date passée.</p>;
  if (date > horizonEnd) return <p>Cette date dépasse l’horizon de prévision disponible.</p>;
  if (isLoading) return <p role="status">Chargement de la météo…</p>;
  if (error) return <p role="alert">Météo indisponible. <CmmButton type="button" size="sm" tone="secondary" onClick={retry}>Réessayer</CmmButton></p>;
  return <ScheduleWeatherAssessmentDetails assessment={assessment} warning={warning} window={window}
    dayIndex={dayIndex} min={min} max={max} rain={rain} alternative={alternative}
    onChangeDate={onChangeDate} onClose={() => onToggle(false)} open={open} onToggle={onToggle} />;
}

function resolveForecastKey(
  date: string | null,
  today: string,
  horizonEnd: string,
  location: ReturnType<typeof buildWeatherLocationFromCoordinates>,
  timezone: string,
) {
  return date && date >= today && date <= horizonEnd && location
    ? ["action-schedule-weather", location.latitude, location.longitude, timezone] as const
    : null;
}

function resolveForecastDay(data: OpenMeteoForecastResponse | undefined, date: string) {
  const dayIndex = data?.daily?.time?.indexOf(date) ?? -1;
  return {
    dayIndex,
    min: dayIndex >= 0 ? data?.daily?.temperature_2m_min?.[dayIndex] : null,
    max: dayIndex >= 0 ? data?.daily?.temperature_2m_max?.[dayIndex] : null,
    rain: dayIndex >= 0 ? data?.daily?.precipitation_sum?.[dayIndex] : null,
  };
}

function resolveForecastAssessment(
  data: OpenMeteoForecastResponse | undefined,
  window: ReturnType<typeof scheduleWeatherWindow>,
  now: number | null,
  timezone: string,
) {
  const futureWindow = window && now !== null && parseDateTimeLocalInTimeZone(window.startAt, timezone).getTime() >= now;
  return data && window && futureWindow ? assessScheduleWeather(data, window) : null;
}

function resolveAlternativeDate(
  open: boolean,
  warning: boolean,
  data: OpenMeteoForecastResponse | undefined,
  schedule: FormState,
) {
  return open && warning && data ? findAlternativeWeatherDate(data, schedule) : null;
}

function useScheduleWeatherModel(form: FormState, open: boolean) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), 0);
    return () => clearTimeout(timer);
  }, []);
  const date = parseCivilDateAsUtc(form.actionDate) ? form.actionDate : null;
  const timezone = normalizeIanaTimeZone(form.actionTimezone);
  const location = buildWeatherLocationFromCoordinates({ label: form.departureLocationLabel, latitude: form.latitude, longitude: form.longitude });
  const today = formatCivilDateInTimeZone(new Date(), timezone);
  const horizonEnd = new Date(Date.parse(`${today}T00:00:00Z`) + (PLANNER_WEATHER_FORECAST_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  const key = resolveForecastKey(date, today, horizonEnd, location, timezone);
  const { data, isLoading, error, mutate } = useSWR(key, ([, latitude, longitude, tz]) => fetchOpenMeteoForecast({
    latitude, longitude, timezone: tz, forecastDays: PLANNER_WEATHER_FORECAST_DAYS,
    hourly: ["temperature_2m", "precipitation", "wind_speed_10m"],
    daily: ["temperature_2m_min", "temperature_2m_max", "precipitation_sum"],
  }), { ...swrRecentViewOptions, keepPreviousData: false });
  if (!date) return null;
  const schedule = { ...form, actionTimezone: timezone };
  const window = scheduleWeatherWindow(schedule);
  const assessment = resolveForecastAssessment(data, window, now, timezone);
  const day = resolveForecastDay(data, date);
  const warning = Boolean(assessment && !assessment.favorable);
  const alternative = resolveAlternativeDate(open, warning, data, schedule);
  return { date, location, today, horizonEnd, isLoading, error, mutate, window, assessment, ...day, warning, alternative };
}

export function ActionScheduleWeather({ form, onChangeDate }: { form: FormState; onChangeDate: (date: string) => void }) {
  const [open, setOpen] = useState(false);
  const weather = useScheduleWeatherModel(form, open);
  if (!weather) return null;
  const dateLabel = formatCivilDateInLocale(weather.date, "fr-FR");
  return <section aria-label="Météo de l’action" className={`space-y-2 rounded-xl border p-3 text-sm ${weather.warning ? "border-amber-300 bg-amber-50 text-amber-950" : "border-slate-200 bg-slate-50 text-slate-900"}`} data-testid="action-schedule-weather">
    <p className="font-semibold">{dateLabel}</p>
    <ScheduleWeatherForecastBody hasLocation={Boolean(weather.location)} date={weather.date} today={weather.today} horizonEnd={weather.horizonEnd}
      isLoading={weather.isLoading} error={weather.error} retry={() => { void weather.mutate(); }} assessment={weather.assessment} warning={weather.warning}
      window={weather.window} dayIndex={weather.dayIndex} min={weather.min} max={weather.max} rain={weather.rain} alternative={weather.alternative}
      onChangeDate={onChangeDate} open={open} onToggle={setOpen} />
  </section>;
}
