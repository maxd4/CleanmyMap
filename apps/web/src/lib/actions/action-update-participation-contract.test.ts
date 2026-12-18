import { describe, expect, it, vi } from "vitest";
import type { ActionRow } from "@/types/database";
import type { ActionUpdateInput } from "./action-update-audit";
import { extractActionMetadataFromNotes } from "./metadata";
import { prepareActionUpdate } from "./action-update-persistence";
import { buildActionUpdateCurrent } from "./action-update.test-fixtures";

const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

function buildCurrent(overrides: Partial<ActionRow> = {}): ActionRow {
  return buildActionUpdateCurrent({
    collectors_count: null, children_count: null, adult_count: null, retired_count: null,
    action_timezone: "Europe/Paris", ...overrides,
  });
}
describe("action participant PATCH contract", () => {
  it("persists a known single age category without deriving adults", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({ action_phase: "post_action_draft" }),
      parsedBody: ({
        actionPhase: "post_action_complete",
        volunteersCount: 15,
        volunteerParticipation: { childrenCount: 1, adultCount: null, retiredCount: null },
      } as unknown as ActionUpdateInput),
    });
    expect(prepared.updateData).toMatchObject({
      volunteers_count: 15,
      children_count: 1,
      adult_count: null,
      retired_count: null,
    });
  });

  it("accepts a historical total default only when the stored count equals the total", async () => {
    const current = buildCurrent({
      action_phase: "post_action_complete",
      volunteers_count: 10,
      collectors_count: 10,
      notes: '[cmm-meta]{"collectorsCountProvenance":"historical_unknown"}',
    });
    const accepted = await prepareActionUpdate({
      current,
      parsedBody: ({ collectorsCountProvenance: "historical_default_accepted" } as unknown as ActionUpdateInput),
    });
    expect(extractActionMetadataFromNotes(accepted.updateData.notes as string).collectorsCountProvenance)
      .toBe("historical_default_accepted");

    await expect(prepareActionUpdate({
      current: { ...current, collectors_count: 9 },
      parsedBody: ({ collectorsCountProvenance: "historical_default_accepted" } as unknown as ActionUpdateInput),
    })).rejects.toMatchObject({ field: "collectorsCountProvenance" });
  });
});
