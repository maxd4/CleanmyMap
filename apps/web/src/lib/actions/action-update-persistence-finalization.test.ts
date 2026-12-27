import { describe, expect, it, vi } from "vitest";
import type { ActionUpdateInput } from "./action-update-audit";
import { prepareActionUpdate } from "./action-update-persistence";
import { buildActionUpdateCurrentWithPreparation as buildCurrent } from "./action-update.test-fixtures";

const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

describe("prepareActionUpdate persisted field boundaries", () => {
  it("rejects a partial coordinate patch when the effective pair is incomplete", async () => {
    await expect(
      prepareActionUpdate({
        current: buildCurrent({}),
        parsedBody: ({ latitude: 48.8566 } as unknown as ActionUpdateInput),
      }),
    ).rejects.toMatchObject({ field: "latitude" });
  });

  it("accepts changing one coordinate when the effective pair remains complete", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({}, { latitude: 48.8566, longitude: 2.3522 }),
      parsedBody: ({ latitude: 48.9 } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).toMatchObject({ latitude: 48.9 });
    expect(prepared.updateData.longitude).toBeUndefined();
  });

  it("completes a historical partial coordinate pair", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({}, { latitude: 48.8566, longitude: null }),
      parsedBody: ({ longitude: 2.3522 } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData.longitude).toBe(2.3522);
  });

  it("preserves historical partial coordinates when no geo field is submitted", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });
    const prepared = await prepareActionUpdate({
      current: buildCurrent({}, { latitude: 48.8566, longitude: null }),
      parsedBody: ({ notes: "Sans changement de localisation" } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).not.toHaveProperty("latitude");
    expect(prepared.updateData).not.toHaveProperty("longitude");
  });

  it("rejects out-of-bounds coordinates before building persistence fields", async () => {
    await expect(
      prepareActionUpdate({
        current: buildCurrent({}),
        parsedBody: ({ latitude: 91, longitude: 2 } as unknown as ActionUpdateInput),
      }),
    ).rejects.toMatchObject({ field: "latitude" });
  });

  it.each([
    ["pre-action", "pre_action"],
    ["post-action draft", "post_action_draft"],
  ] as const)("rejects finalization from %s without an explicit composition", async (_label, actionPhase) => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    await expect(
      prepareActionUpdate({
        current: buildCurrent({}, { action_phase: actionPhase }),
        parsedBody: ({ actionPhase: "post_action_complete" } as unknown as ActionUpdateInput),
      }),
    ).rejects.toMatchObject({ field: "volunteerParticipation" });
  });

  it.each([
    ["categories exceed total", 12, 13, 0],
    ["zero total", 0, 0, 0],
  ] as const)("rejects finalization when the composition is invalid: %s", async (_label, volunteersCount, childrenCount, retiredCount) => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    await expect(
      prepareActionUpdate({
        current: buildCurrent({}),
        parsedBody: ({
          actionPhase: "post_action_complete",
          volunteersCount,
          volunteerParticipation: { childrenCount, adultCount: 999, retiredCount },
        } as unknown as ActionUpdateInput),
      }),
    ).rejects.toMatchObject({ field: "volunteerParticipation" });
  });

  it("accepts a partial total PATCH when the current final composition is typed", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    const prepared = await prepareActionUpdate({
      current: buildCurrent({}, {
        action_phase: "post_action_complete",
        volunteers_count: 26,
        children_count: 18,
        adult_count: 8,
        retired_count: 0,
        notes: "Bilan final sans composition metadata",
      }),
      parsedBody: ({ volunteersCount: 26 } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).toMatchObject({
      volunteers_count: 26,
      children_count: 18,
      adult_count: 8,
      retired_count: 0,
    });
  });

  it("preserves a coherent partial typed composition without falling back to conflicting history", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    const prepared = await prepareActionUpdate({
        current: buildCurrent({}, {
          action_phase: "post_action_complete",
          volunteers_count: 26,
          children_count: 18,
          adult_count: null,
          retired_count: 0,
          notes: "[cmm-meta]{\"volunteerParticipation\":{\"childrenCount\":20,\"adultCount\":6,\"retiredCount\":0}}",
        }),
        parsedBody: ({ volunteersCount: 26 } as unknown as ActionUpdateInput),
      });

    expect(prepared.updateData).toMatchObject({
      volunteers_count: 26,
      children_count: 18,
      adult_count: 8,
      retired_count: 0,
    });
  });

  it("does not invent adults while editing a historical complete action without participant fields", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    const prepared = await prepareActionUpdate({
      current: buildCurrent({}, {
        action_phase: "post_action_complete",
        volunteers_count: 1,
      }),
      parsedBody: ({ notes: "Correction indépendante" } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).not.toHaveProperty("volunteers_count");
    expect(prepared.updateData.notes).toContain("Correction indépendante");
  });

  it("accepts a finalization with a known total and wholly unknown composition", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    const prepared = await prepareActionUpdate({
      current: buildCurrent({}, { action_phase: "post_action_draft" }),
      parsedBody: ({
        actionPhase: "post_action_complete",
        volunteersCount: 15,
      } as unknown as ActionUpdateInput),
    });

    expect(prepared.updateData).toMatchObject({
      action_phase: "post_action_complete",
      volunteers_count: 15,
      children_count: null,
      adult_count: null,
      retired_count: null,
    });
  });

  it("allows the post-action draft transition while requirements are pending", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    await expect(
      prepareActionUpdate({
        current: buildCurrent({
          administrativeRequirements: {
            status: "pending",
            validatedAt: null,
            validatedByUserId: null,
          },
        }),
        parsedBody: ({ actionPhase: "post_action_draft" } as unknown as ActionUpdateInput),
      }),
    ).resolves.toBeDefined();
  });

  it("blocks an incoherent pre-action forecast on an existing draft", async () => {
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({
      departmentCode: null,
      departmentName: null,
    });

    await expect(
      prepareActionUpdate({
        current: buildCurrent({}),
        parsedBody: ({
          actionPhase: "pre_action",
          preparationData: {
            volunteersExpected: 12,
            volunteerParticipation: {
              childrenCount: 2,
              adultCount: 4,
              retiredCount: 2,
            },
          },
        } as unknown as ActionUpdateInput),
      }),
    ).rejects.toThrow("La somme de la répartition (8) doit correspondre");
  });
});
