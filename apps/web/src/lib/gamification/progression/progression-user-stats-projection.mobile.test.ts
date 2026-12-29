import { describe, expect, it } from "vitest";
import { appendActionMetadataToNotes } from "@/lib/actions/metadata";
import { classifyWasteMeasurementMethod } from "./progression-level-types";
import { projectUserProgressionStats } from "./progression-user-stats-projection";
import type { ActionRow } from "./progression-types";

const action = (id: string, method: string | null, kg: number | null): ActionRow => ({
  id, created_at: "2026-01-01T00:00:00Z", created_by_clerk_id: "owner", actor_name: null,
  action_date: "2026-01-01", location_label: "Parc", latitude: null, longitude: null,
  waste_kg: kg, cigarette_butts: 0, volunteers_count: null, duration_minutes: 0,
  status: "approved", notes: method ? appendActionMetadataToNotes(undefined, { wasteMeasurementMethod: method as never }) : null,
});

describe("mobile progression mass provenance", () => {
  it("classifies only the canonical measured and estimated method names", () => {
    expect(classifyWasteMeasurementMethod("balance_au_sol")).toBe("measured");
    expect(classifyWasteMeasurementMethod("estimation_visuelle")).toBe("estimated");
    expect(classifyWasteMeasurementMethod(null)).toBe("unclassified");
  });

  it("keeps weighed, visual estimate and unknown methods separate while preserving canonical totals", () => {
    const result = projectUserProgressionStats({
      actionRows: [action("weighed", "balance_suspendue", 3), action("estimated", "estimation_visuelle", 2), action("unknown", null, 4)],
      events: [], counters: { approvedActionsCount: 3, completeActionsCount: 0, visitedPlacesCount: 0, eligibleFormsCount: 0, participationCount: 0 },
      validatedActionIds: new Set(["weighed", "estimated", "unknown"]), confirmedParticipantActionIds: new Set(),
    });
    expect(result).toMatchObject({ totalKg: 9, measuredKg: 3, estimatedKg: 2, measuredWasteActions: 1, estimatedWasteActions: 1, unclassifiedWasteActions: 1, wasteKnownActions: 3, wasteCoverageRate: 100 });
  });
});
