import { describe, expect, it } from "vitest";
import type { ActionAttendanceEntryRow } from "@/types/database";
import { deriveAttendanceDemographicSummary } from "./attendance-demographics";

function entry(overrides: Partial<ActionAttendanceEntryRow> = {}): ActionAttendanceEntryRow {
  return {
    id: "entry-1", action_id: "action-1", display_label: "Participant", clerk_user_id: null,
    provenance: "planned_slot", attendance_status: "unknown", observed_at: null,
    created_by: "owner", created_at: "2026-12-03T08:00:00.000Z", updated_at: "2026-12-03T08:00:00.000Z",
    updated_by: "owner", revision: 1, planning_structure_key: null, planning_slot_ordinal: null,
    is_planned_slot: true, demographic_category: "adult", demographic_category_source: "forecast_default",
    deleted_at: null, deleted_by: null, ...overrides,
  };
}

describe("deriveAttendanceDemographicSummary", () => {
  it("keeps forecast defaults separate from categorized estimates and observed attendance", () => {
    const summary = deriveAttendanceDemographicSummary([
      entry({ id: "default-adult" }),
      entry({ id: "planned-child", demographic_category: "child", demographic_category_source: "organizer" }),
      entry({ id: "present-retired", demographic_category: "retired", demographic_category_source: "organizer", attendance_status: "present" }),
      entry({ id: "account-adult", demographic_category: "adult", demographic_category_source: "account_preference", attendance_status: "present" }),
      entry({ id: "present-unknown", demographic_category: null, demographic_category_source: null, attendance_status: "present" }),
    ]);

    expect(summary).toEqual({
      categorized: { childrenCount: 1, adultCount: 1, retiredCount: 1 },
      forecastDefaults: { childrenCount: 0, adultCount: 1, retiredCount: 0 },
      observed: { childrenCount: 0, adultCount: 1, retiredCount: 1 },
    });
  });

  it("does not reinterpret unknown historical values or count deleted entries", () => {
    const summary = deriveAttendanceDemographicSummary([
      entry({ id: "legacy-category", demographic_category: "teenager", demographic_category_source: null }),
      entry({ id: "deleted", deleted_at: "2026-12-03T09:00:00.000Z", demographic_category_source: "organizer" }),
    ]);

    expect(summary.categorized).toEqual({ childrenCount: 0, adultCount: 0, retiredCount: 0 });
    expect(summary.observed).toEqual({ childrenCount: 0, adultCount: 0, retiredCount: 0 });
    expect(summary.forecastDefaults).toEqual({ childrenCount: 0, adultCount: 0, retiredCount: 0 });
  });
});
