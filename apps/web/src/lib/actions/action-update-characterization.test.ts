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
  return buildActionUpdateCurrent({ waste_kg: 10, notes: '[cmm-meta]{"wasteBreakdown":{"characterizationKg":{"plastic":10.2}}}', ...overrides });
}
describe("action update characterization validation", () => {
  it("rejects an incoherent characterization inherited from current metadata", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    await expect(
      prepareActionUpdate({
        current: buildCurrent(),
        parsedBody: ({ notes: "Correction indépendante" } as unknown as ActionUpdateInput),
      }),
    ).rejects.toThrow("La somme des masses caractérisées ne peut pas dépasser");
  });
});
