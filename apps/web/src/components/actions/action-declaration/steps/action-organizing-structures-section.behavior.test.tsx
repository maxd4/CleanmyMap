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

describe("ActionOrganizingStructuresSection registry synchronization", () => {
  it("keeps one registry and updates only the affected structure counts before payload round-trip", async () => {
    const form = buildBaseForm();
    form.volunteersCount = "10";
    form.organizerName = "Association principale";
    form.organizationalRelations = {
      primaryExpectedParticipants: 5,
      independentExpectedParticipants: 2,
      expectedTeamCount: 2,
      coorganizers: [{ structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", organizerType: "association", organizerId: "association-partenaire", name: "Association partenaire", expectedParticipants: 3 }],
    };
    const updateFields = vi.fn();
    const mounted = harness.mount(<ActionOrganizingStructuresSection
      form={form}
      updateFields={updateFields}
      userMetadata={{ userId: "clerk-owner" }}
      actionId="action-saved"
      unifiedPreparation
    />);

    expect(mounted.querySelectorAll('[data-testid="unique-attendance-registry"]')).toHaveLength(1);
    const add = [...mounted.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("ajout après succès serveur"));
    const move = [...mounted.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("transfert après succès serveur"));
    if (!add || !move) throw new Error("registry callbacks not rendered");
    await act(async () => { add.click(); });
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({ primaryExpectedParticipants: 6, independentExpectedParticipants: 2, coorganizers: [{ structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", organizerType: "association", organizerId: "association-partenaire", name: "Association partenaire", expectedParticipants: 3 }] }),
      volunteersCount: "11",
    }));

    await act(async () => { move.click(); });
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({ primaryExpectedParticipants: 5, independentExpectedParticipants: 2, coorganizers: [{ structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", organizerType: "association", organizerId: "association-partenaire", name: "Association partenaire", expectedParticipants: 4 }] }),
      volunteersCount: "11",
    }));
  });
});
