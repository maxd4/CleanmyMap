import { describe, expect, it, vi } from "vitest";
import type { ActionUpdateInput } from "./action-update-audit";
import { prepareActionUpdate } from "./action-update-persistence";
import { extractActionMetadataFromNotes } from "./metadata";
import { buildActionUpdateCurrent as buildCurrent } from "./action-update.test-fixtures";

const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

describe("action update participant provenance", () => {
  it("persists a user-cleared collector count without reclassifying it as historical", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({
        action_phase: "post_action_complete",
        volunteers_count: 15,
        collectors_count: 12,
        notes: '[cmm-meta]{"collectorsCountProvenance":"user_confirmed"}',
      }),
      parsedBody: ({ collectorsCount: null, collectorsCountProvenance: "user_unknown" } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData.collectors_count).toBeNull();
    expect(extractActionMetadataFromNotes(prepared.updateData.notes as string).collectorsCountProvenance)
      .toBe("user_unknown");
  });

  it("follows a proposed collector default when a partial PATCH changes the total", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({
        action_phase: "post_action_complete",
        volunteers_count: 10,
        collectors_count: 10,
        notes: '[cmm-meta]{"collectorsCountProvenance":"participant_total_default"}',
      }),
      parsedBody: ({ volunteersCount: 12 } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).toMatchObject({ volunteers_count: 12, collectors_count: 12 });
    expect(extractActionMetadataFromNotes(prepared.updateData.notes as string).collectorsCountProvenance)
      .toBe("participant_total_default");
  });

  it("keeps accepted historical collectors unchanged when the total changes", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({
        action_phase: "post_action_complete",
        volunteers_count: 15,
        collectors_count: 12,
        notes: '[cmm-meta]{"collectorsCountProvenance":"historical_default_accepted"}',
      }),
      parsedBody: ({ volunteersCount: 16 } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData.volunteers_count).toBe(16);
    expect(prepared.updateData).not.toHaveProperty("collectors_count");
    expect(extractActionMetadataFromNotes(prepared.updateData.notes as string).collectorsCountProvenance)
      .toBe("historical_default_accepted");
  });

  it("does not complete partial typed composition during an unrelated PATCH", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({
        action_phase: "post_action_complete",
        volunteers_count: 26,
        children_count: 18,
        adult_count: null,
        retired_count: 0,
        notes: '[cmm-meta]{"volunteerParticipation":{"childrenCount":20,"adultCount":6,"retiredCount":0}}',
      }),
      parsedBody: ({ notes: "Inventaire archivé" } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).not.toHaveProperty("children_count");
    expect(prepared.updateData).not.toHaveProperty("adult_count");
    expect(prepared.updateData).not.toHaveProperty("retired_count");
    expect(prepared.updateData).not.toHaveProperty("volunteers_count");
  });
});
