import { describe, expect, it, vi } from "vitest";
import type { ActionRow } from "@/types/database";
import type { ActionUpdateInput } from "./action-update-audit";
import { prepareActionUpdate } from "./action-update-persistence";

const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

function buildCurrent(preparationData: ActionRow["preparation_data"]): ActionRow {
  return {
    id: "action-42",
    created_at: "2026-09-15T09:00:00.000Z",
    updated_at: "2026-09-15T09:00:00.000Z",
    created_by_clerk_id: "creator-1",
    actor_name: "Test",
    organizer_type: null,
    action_date: "2026-09-20",
    location_label: "Paris",
    department_code: null,
    department_name: null,
    latitude: null,
    longitude: null,
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    geometry_confidence: null,
    waste_kg: null,
    cigarette_butts: null,
    volunteers_count: 1,
    duration_minutes: 30,
    event_start_time: "09:00:00",
    event_end_time: "10:00:00",
    notes: "",
    status: "pending",
    published_at: null,
    action_phase: "pre_action",
    preparation_data: preparationData,
  };
}

describe("prepareActionUpdate plogging persistence", () => {
  it("preserves plogging for legacy editor PATCHes and accepts an explicit Web uncheck", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const current = buildCurrent({ actionTitle: "Avant", plogging: true } as never);
    const mobilePatch = await prepareActionUpdate({
      current,
      parsedBody: ({ preparationData: { actionTitle: "Après" } } as unknown as ActionUpdateInput),
    });

    expect(mobilePatch.updateData.preparation_data).toMatchObject({ actionTitle: "Après", plogging: true });

    const explicitUncheck = await prepareActionUpdate({
      current,
      parsedBody: ({ preparationData: { actionTitle: "Après", plogging: false } } as unknown as ActionUpdateInput),
    });

    expect(explicitUncheck.updateData.preparation_data).toMatchObject({ plogging: false });
  });
});
