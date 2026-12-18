import { describe, expect, it, vi } from "vitest";
import type { ActionUpdateInput } from "./action-update-audit";
import { prepareActionUpdate } from "./action-update-persistence";

import { buildActionUpdateCurrent as buildCurrent } from "./action-update.test-fixtures";

const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

describe("PATCH cigarette-butt total boundary", () => {
  it("rejects before persistence when individually valid lots exceed the total", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: null, departmentName: null });
    await expect(prepareActionUpdate({
      current: buildCurrent(),
      parsedBody: ({
        cigaretteButtsMeasurements: {
          cigaretteButtsLots: [
            { id: "first", source: "count", value: 5_000_000, condition: "propre" },
            { id: "second", source: "count", value: 5_000_000, condition: "propre" },
          ],
        },
      } as unknown as ActionUpdateInput),
    })).rejects.toMatchObject({ field: "cigaretteButtsLots" });
  });
});
