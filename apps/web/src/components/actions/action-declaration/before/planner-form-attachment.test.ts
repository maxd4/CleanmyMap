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
  it("does not restore deleted departure, arrival or schedule from saved planner options", () => {
    const options = buildFormPlannerOptions(form({
      latitude: "", longitude: "", actionDate: "", departureTime: "", eventEndTime: "",
      routeTopology: "point_to_point", arrivalCoordinates: null,
      routePlannerOptions: {
        startLocation: { mode: "precise", label: "Ancien départ", origin: { latitude: 48.85, longitude: 2.35, source: "gps" } },
        arrival: { latitude: 48.86, longitude: 2.36 },
        scheduledStartAt: "2027-01-10T10:00", scheduledEndAt: "2027-01-10T12:00",
      } as FormState["routePlannerOptions"],
    }));

    expect(options).not.toHaveProperty("startLocation");
    expect(options).not.toHaveProperty("arrival");
    expect(options).not.toHaveProperty("scheduledStartAt");
    expect(options).not.toHaveProperty("scheduledEndAt");
  });
  it("uses the canonical expected team count and clears a restored count when the form sets zero", () => {
    const options = buildFormPlannerOptions(form({
      routePlannerOptions: { groupCount: 2 } as FormState["routePlannerOptions"],
      organizationalRelations: { expectedTeamCount: 3 },
    }));
    expect(options.groupCount).toBe(3);

    const noTeams = buildFormPlannerOptions(form({
      routePlannerOptions: { groupCount: 2 } as FormState["routePlannerOptions"],
      organizationalRelations: { expectedTeamCount: 0 },
    }));
    expect(noTeams).not.toHaveProperty("groupCount");
  });
  it("does not attach a recommendation belonging to another action", () => {
    const foreign = { actionId:"other" } as PlannerActionHandoff;
    expect(buildPlannerAttachmentUpdates(form(), foreign, "current")).toBeNull();
  });
});
