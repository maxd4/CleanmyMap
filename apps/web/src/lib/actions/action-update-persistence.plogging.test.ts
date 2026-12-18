import { describe, expect, it, vi } from "vitest";
import type { ActionRow } from "@/types/database";
import type { ActionUpdateInput } from "./action-update-audit";
import { prepareActionUpdate } from "./action-update-persistence";

import { buildActionUpdateCurrent } from "./action-update.test-fixtures";

const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

function buildCurrent(preparationData: ActionRow["preparation_data"]): ActionRow {
  return buildActionUpdateCurrent({ preparation_data: preparationData });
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
