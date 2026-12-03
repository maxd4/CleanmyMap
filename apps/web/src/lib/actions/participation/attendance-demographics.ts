import type { ActionAttendanceEntryRow } from "@/types/database";

export const ATTENDANCE_DEMOGRAPHIC_CATEGORIES = ["child", "adult", "retired"] as const;
export type AttendanceDemographicCategory = (typeof ATTENDANCE_DEMOGRAPHIC_CATEGORIES)[number];

export type AttendanceDemographicCounts = {
  childrenCount: number;
  adultCount: number;
  retiredCount: number;
};

export type AttendanceDemographicSummary = {
  categorized: AttendanceDemographicCounts;
  forecastDefaults: AttendanceDemographicCounts;
  observed: AttendanceDemographicCounts;
};

function emptyCounts(): AttendanceDemographicCounts {
  return { childrenCount: 0, adultCount: 0, retiredCount: 0 };
}

function countKey(category: AttendanceDemographicCategory): keyof AttendanceDemographicCounts {
  if (category === "child") return "childrenCount";
  if (category === "retired") return "retiredCount";
  return "adultCount";
}

export function deriveAttendanceDemographicSummary(entries: readonly ActionAttendanceEntryRow[]): AttendanceDemographicSummary {
  const categorized = emptyCounts();
  const forecastDefaults = emptyCounts();
  const observed = emptyCounts();

  for (const entry of entries) {
    if (entry.deleted_at !== null) continue;
    const category = entry.demographic_category;
    if (entry.is_planned_slot && entry.demographic_category_source === "forecast_default" && ATTENDANCE_DEMOGRAPHIC_CATEGORIES.includes(category as AttendanceDemographicCategory)) {
      forecastDefaults[countKey(category as AttendanceDemographicCategory)] += 1;
    }
    if (!["organizer", "account_preference"].includes(entry.demographic_category_source ?? "") || !ATTENDANCE_DEMOGRAPHIC_CATEGORIES.includes(category as AttendanceDemographicCategory)) {
      continue;
    }
    const key = countKey(category as AttendanceDemographicCategory);
    categorized[key] += 1;
    if (entry.attendance_status === "present") observed[key] += 1;
  }

  return { categorized, forecastDefaults, observed };
}
