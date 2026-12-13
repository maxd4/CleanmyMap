import { describe, expect, it } from "vitest";
import type { OpenMeteoForecastResponse } from "@/lib/weather/open-meteo-client";
import { assessScheduleWeather, findAlternativeWeatherDate, scheduleWeatherWindow } from "./action-schedule-weather.model";

const schedule = { actionDate: "2027-06-10", meetingTime: "09:30", departureTime: "10:00", durationMinutes: "90", actionTimezone: "Europe/Paris", eventStartTime: "", eventEndTime: "" };
function forecast(dates: string[], temperature: Array<number | null>, rain: Array<number | null>): OpenMeteoForecastResponse {
  return { hourly: { time: dates, temperature_2m: temperature, precipitation: rain, wind_speed_10m: dates.map(() => 10) } };
}
const times = (date: string) => ["09:00", "10:00", "11:00"].map((h) => `${date}T${h}`);

describe("action schedule weather", () => {
  it("includes the meeting and the entire action duration", () => {
    expect(scheduleWeatherWindow(schedule)).toEqual({ startAt: "2027-06-10T09:30", endAt: "2027-06-10T11:30" });
  });
  it("rejects missing time, invalid calendar dates and ambiguous DST windows", () => {
    expect(scheduleWeatherWindow({ ...schedule, durationMinutes: "" })).toBeNull();
    expect(scheduleWeatherWindow({ ...schedule, actionDate: "2027-02-30" })).toBeNull();
    expect(scheduleWeatherWindow({ ...schedule, actionDate: "2027-03-28", meetingTime: "01:30", departureTime: "01:30", durationMinutes: "120" })).toBeNull();
  });
  it("warns about any forecast rain and canonical heat thresholds", () => {
    const window = scheduleWeatherWindow(schedule)!;
    expect(assessScheduleWeather(forecast(times(schedule.actionDate), [20, 20, 20], [0, 0.1, 0]), window)).toMatchObject({ rainExpected: true, favorable: false });
    expect(assessScheduleWeather(forecast(times(schedule.actionDate), [20, 34, 20], [0, 0, 0]), window)).toMatchObject({ risk: { level: "rouge" }, favorable: false });
  });
  it("never calls incomplete or null hourly data favorable", () => {
    const window = scheduleWeatherWindow(schedule)!;
    expect(assessScheduleWeather(forecast(times(schedule.actionDate).slice(1), [20, 20], [0, 0]), window)).toBeNull();
    expect(assessScheduleWeather(forecast(times(schedule.actionDate), [20, null, 20], [0, 0, 0]), window)).toBeNull();
  });
  it("proposes the first later date with the same hours and duration, skipping gaps and rain", () => {
    const f = forecast([...times("2027-06-11").slice(1), ...times("2027-06-12"), ...times("2027-06-13")], [20, 20, 20, 20, 20, 20, 20, 20], [0, 0, 0, 1, 0, 0, 0, 0]);
    expect(findAlternativeWeatherDate(f, schedule, new Date("2027-06-10T00:00:00Z"))).toBe("2027-06-13");
    expect(findAlternativeWeatherDate(f, schedule, new Date("2027-06-14T00:00:00Z"))).toBeNull();
  });
});
