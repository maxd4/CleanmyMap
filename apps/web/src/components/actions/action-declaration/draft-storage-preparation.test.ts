import { describe, expect, it } from "vitest";
import { initialState } from "./model";
import { restoreDraftFields } from "./draft-storage-preparation";
import type { FormState } from "./types";

function restore(parsed: Record<string, unknown>, keys = Object.keys(parsed)) {
  const state = { ...initialState } as FormState & Record<string, unknown>;
  restoreDraftFields(state, parsed, keys);
  return state;
}

describe("preparation draft restoration", () => {
  it("restores all explicit access modes and ignores an unknown mode", () => {
    expect(restore({ accessMode: "internal" }).accessMode).toBe("internal");
    expect(restore({ accessMode: "invite_link" }).accessMode).toBe("invite_link");
    expect(restore({ accessMode: "public" }).accessMode).toBe("public");
    expect(restore({ accessMode: "internal" }, []).accessMode).toBe("public");
    expect(restore({ accessMode: "other" }).accessMode).toBe("public");
  });

  it("normalizes preparation collections and rejects malformed values", () => {
    const state = restore({
      accessibilityStatus: "not_evaluated",
      organizationalRelations: { partners: [{ organizerType: "association", name: "City", role: "participants" }] },
      organizerTypeDrafts: {
        association: { organizerId: null, organizerName: "Association", associationName: "Association", organizerReferenceStatus: "referenced" },
        company: { organizerId: 12, organizerName: "invalid", associationName: "invalid" },
      },
      suggestedMaterials: ["gloves", "bags"],
      equipmentInventory: [{ item: "gloves", quantity: 2 }],
      refreshmentsProvided: "yes",
      preparationChecklist: ["water"],
      participantAccounts: ["user-a", "user-b"],
      groupJoinEnabled: true,
      routeTargetDistanceKmManuallySet: true,
      cigaretteButtsLots: [{ id: "lot-a", source: "count", value: "3", condition: "propre" }],
      wasteCharacterizationKg: { plastic: "2", unknown: "3" },
    });
    expect(state.accessibilityStatus).toBe("not_evaluated");
    expect(state.organizationalRelations).toEqual({ partners: [{ organizerType: "association", name: "City", role: "participants" }] });
    expect(state.organizerTypeDrafts.association?.organizerName).toBe("Association");
    expect(state.organizerTypeDrafts.company).toBeUndefined();
    expect(state.suggestedMaterials).toEqual(["gloves", "bags"]);
    expect(state.participantAccounts).toEqual(["user-a", "user-b"]);
    expect(state.groupJoinEnabled).toBe(true);
    expect(state.routeTargetDistanceKmManuallySet).toBe(true);
    expect(state.cigaretteButtsLots).toHaveLength(1);
    expect(state.wasteCharacterizationKg.plastic).toBe("2");
  });
});
