// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReactDomHarness } from "@/__tests__/support/action-behavior-test-helpers";
import { buildBaseForm } from "../payload.test-fixtures";
import { ActionOrganizingStructuresSection } from "./action-organizing-structures-section";

vi.mock("@/components/actions/organizer-combobox", () => ({ OrganizerCombobox: () => null }));
vi.mock("../action-organizational-relations-section", () => ({ ActionOrganizationalRelationsSection: () => null }));
vi.mock("@/components/actions/action-attendance-registry-panel", () => ({
  ActionAttendanceRegistryPanel: (props: {
    onParticipantAdded?: (structureKey: string) => void;
    onStructureMoved?: (source: string | null, target: string | null) => void;
  }) => <section data-testid="unique-attendance-registry">
    <button type="button" onClick={() => props.onParticipantAdded?.("00000000-0000-4000-8000-000000000001")}>Simuler ajout après succès serveur</button>
    <button type="button" onClick={() => props.onStructureMoved?.("00000000-0000-4000-8000-000000000001", "71c7013e-ace8-4a82-bf27-108f9b1d995e")}>Simuler transfert après succès serveur</button>
  </section>,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const harness = createReactDomHarness();
afterEach(() => harness.cleanup());

describe("ActionOrganizingStructuresSection global planning", () => {
  it("uses one global count and one team count without per-structure inputs", async () => {
    const form = buildBaseForm();
    form.volunteersCount = "10";
    form.organizerName = "Primary";
    form.organizationalRelations = {
      primaryExpectedParticipants: 5, independentExpectedParticipants: 2, expectedTeamCount: 2,
      coorganizers: [{ structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", organizerType: "association", organizerId: null, name: "Partner", expectedParticipants: 3 }],
    };
    const updateFields = vi.fn();
    const mounted = harness.mount(<ActionOrganizingStructuresSection form={form} updateFields={updateFields}
      userMetadata={{ userId: "owner" }} actionId="action-saved" unifiedPreparation />);
    const count = mounted.querySelector<HTMLInputElement>('input[aria-label^="Effectif"]');
    expect(count?.value).toBe("10");
    expect(mounted.querySelectorAll('input[type="number"]')).toHaveLength(2);
    expect(mounted.querySelectorAll('[data-testid="unique-attendance-registry"]')).toHaveLength(1);
    if (!count) throw new Error("Global count missing");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(count, "12");
      count.dispatchEvent(new Event("input", { bubbles: true }));
      count.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      volunteersCount: "12",
      organizationalRelations: expect.objectContaining({ primaryExpectedParticipants: 0, independentExpectedParticipants: 12,
        coorganizers: [expect.objectContaining({ expectedParticipants: 0 })] }),
    }));
  });
});
