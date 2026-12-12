import { describe, expect, it } from "vitest";
import type { FormState } from "../model";
import type { PlannerActionHandoff } from "@/lib/route/route-operational";
import { buildFormPlannerOptions, buildPlannerAttachmentUpdates } from "./planner-form-attachment";

// A projection fixture: only fields read by buildFormPlannerOptions are populated.
// This does not substitute for the canonical form factory in integration tests.
function form(overrides: Partial<FormState> = {}): FormState {
  return {
    recordType: "action", latitude: "48.85", longitude: "2.35",
    departureLocationLabel: "Départ", locationLabel: "Paris", routeTopology: "loop",
    volunteersCount: "12", actionDate: "2027-01-10", departureTime: "10:00",
    eventEndTime: "12:00", plannedObjective: "collecte_mégots", ...overrides,
  } as FormState;
}

describe("form planner prefill", () => {
  it("keeps explicit start, participant count and schedule without conflating service and travel time", () => {
    const options = buildFormPlannerOptions(form());
    expect(options).toMatchObject({routeTopology: "loop", volunteers: 12, pickupPreference: "cigarette_butts",
      startLocation: { mode: "precise", origin: {latitude:48.85, longitude:2.35, source:"gps"}},
      scheduledStartAt:"2027-01-10T10:00", scheduledEndAt:"2027-01-10T12:00"});
    expect(options).not.toHaveProperty("travelBudgetMinutes");
  });
  it("does not turn blank coordinates into zero or use an impossible participant count", () => {
    const options = buildFormPlannerOptions(form({latitude:"", longitude:"", volunteersCount:"101"}));
    expect(options).not.toHaveProperty("startLocation");
    expect(options).not.toHaveProperty("volunteers");
  });
  it("does not invent a next-day end", () => {
    expect(buildFormPlannerOptions(form({eventEndTime:"09:00"}))).not.toHaveProperty("scheduledEndAt");
  });
  it("does not attach a recommendation belonging to another action", () => {
    const foreign = { actionId:"other" } as PlannerActionHandoff;
    expect(buildPlannerAttachmentUpdates(form(), foreign, "current")).toBeNull();
  });
});
