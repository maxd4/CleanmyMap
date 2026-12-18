import { describe, expect, it, vi } from "vitest";
import type { ActionRow } from "@/types/database";
import type { ActionUpdateInput } from "./action-update-audit";
import { prepareActionUpdate } from "./action-update-persistence";
import { buildActionUpdateCurrent } from "./action-update.test-fixtures";

const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

function buildCurrent(overrides: Partial<ActionRow> = {}): ActionRow {
  return buildActionUpdateCurrent({ id: "action-context-42", ...overrides });
}
describe("action context update persistence", () => {
  it("auto-classifies a final strict two-thirds composition as school", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent(),
      parsedBody: ({
        actionPhase: "post_action_complete",
        volunteersCount: 15,
        volunteerParticipation: { childrenCount: 11, retiredCount: 0 },
      } as unknown as ActionUpdateInput),
      userId: "editor-1",
    });

    expect(prepared.updateData).toMatchObject({
      action_context: "school",
      action_context_source: "automatic_children_ratio",
      school_context_confirmed: null,
      children_count: 11,
      adult_count: 4,
      retired_count: 0,
    });
  });

  it("preserves an explicit context while composition changes", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({
        action_phase: "post_action_complete",
        action_context: "citizen",
        action_context_source: "explicit",
      }),
      parsedBody: ({
        volunteersCount: 15,
        volunteerParticipation: { childrenCount: 11, retiredCount: 0 },
      } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).not.toHaveProperty("action_context");
  });

  it("restarts automatic classification after an explicit reset", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({
        action_phase: "post_action_complete",
        action_context: "citizen",
        action_context_source: "explicit",
      }),
      parsedBody: ({
        actionContext: null,
        volunteersCount: 15,
        volunteerParticipation: { childrenCount: 11, retiredCount: 0 },
      } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).toMatchObject({
      action_context: "school",
      action_context_source: "automatic_children_ratio",
    });
  });

  it("persists an explicit pre-action choice carried by preparation data", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    const prepared = await prepareActionUpdate({
      current: buildCurrent(),
      parsedBody: ({
        actionPhase: "pre_action",
        preparationData: { actionContextSelection: "company" },
      } as unknown as ActionUpdateInput),
      userId: "editor-1",
    });

    expect(prepared.updateData).toMatchObject({
      action_context: "company",
      action_context_source: "explicit",
    });
  });
});
