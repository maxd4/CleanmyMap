import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActionAccountSelector } from "@/components/actions/action-participant-picker";
import type { ActionAccountOption } from "@/components/actions/action-participant-picker-model";
import { createInitialFormState } from "./payload";
import { ActionOrganizerSection } from "./steps/action-step-identity.organizer";
import { ActionOrganizingStructuresSection } from "./steps/action-organizing-structures-section";
import { SPONTANEOUS_PENDING_ORGANIZER_LABEL } from "@/lib/actions/organizer-type";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const selectedAccount: ActionAccountOption = {
  id: "user-referent",
  display_name: "Référent choisi",
  handle: "referent",
};

function findAccountSelector(renderer: ReactTestRenderer) {
  return renderer.root.findByType(ActionAccountSelector);
}

describe("spontaneous organizer selection behavior", () => {
  it("renders the accessible organizer type choices in identity metadata", () => {
    const form = createInitialFormState("Créateur", "action");
    const markup = renderToStaticMarkup(
      React.createElement(ActionOrganizerSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        userMetadata: { userId: "user-creator" },
        isActionMode: true,
        variant: "identity-meta",
      }),
    );

    expect(markup).toContain('name="action-organizer-type"');
    expect(markup).toContain("Spontanée");
    expect(markup).toContain("Collectivité");
    expect(markup).toContain('id="action-action-date"');
    expect(markup).toContain('class="sr-only"');
    expect(markup).not.toContain("Cadre &amp; calendrier");
  });

  it("prepends the selected account in the complete action form without dropping co-organizers", () => {
    const form = createInitialFormState("Créateur", "action");
    form.organizerType = "spontaneous";
    form.organizerName = SPONTANEOUS_PENDING_ORGANIZER_LABEL;
    form.organizerAccounts = "user-existing, user-helper";
    const updateFields = vi.fn();
    let renderer!: ReactTestRenderer;

    act(() => {
      renderer = create(
        React.createElement(ActionOrganizerSection, {
          form,
          updateField: vi.fn(),
          updateFields,
          userMetadata: { userId: "user-creator" },
          isActionMode: true,
          variant: "compact",
        }),
      );
    });

    act(() => { findAccountSelector(renderer).props.onSelectAccount(selectedAccount); });

    expect(updateFields).toHaveBeenCalledWith(expect.objectContaining({
      organizerName: "Référent choisi",
      organizerAccounts: "user-referent, user-existing, user-helper",
    }));
    renderer.unmount();
  });

  it("keeps spontaneous actions structure-free and managed by the creator without auto-registration", () => {
    const form = createInitialFormState("Créateur", "action");
    form.organizerType = "spontaneous";
    form.organizerName = "Créateur";
    const updateFields = vi.fn();
    const markup = renderToStaticMarkup(React.createElement(ActionOrganizingStructuresSection, {
      form,
      updateFields,
      userMetadata: { userId: "user-creator", displayName: "Créateur" },
    }));

    expect(markup).toContain("Aucune structure organisatrice n’est créée.");
    expect(markup).toContain("Le créateur gère l’action sans être inscrit comme participant.");
    expect(markup).not.toContain('data-testid="primary-organizer-card"');
    expect(markup).not.toContain('data-testid="coorganizer-card"');
    expect(updateFields).not.toHaveBeenCalled();
  });

  it("keeps a spontaneous creation draft within the required positive total while optional fields stay unset", async () => {
    const form = createInitialFormState("Créateur", "action");
    const updateFields = vi.fn();
    let renderer!: ReactTestRenderer;

    act(() => {
      renderer = create(React.createElement(ActionOrganizingStructuresSection, {
        form,
        updateFields,
        userMetadata: { userId: "user-creator" },
      }));
    });

    const organizerType = renderer.root.findAllByType("select").find((select) => select.props.id === "before-organizer-type");
    expect(organizerType).toBeDefined();
    await act(() => organizerType?.props.onChange({ target: { value: "spontaneous" } }));

    expect(updateFields).toHaveBeenCalledWith(expect.objectContaining({
      organizerType: "spontaneous",
      volunteersCount: "1",
      organizationalRelations: expect.objectContaining({
        primaryExpectedParticipants: 0,
        independentExpectedParticipants: 1,
      }),
    }));
    const updates = updateFields.mock.calls[0]?.[0];
    expect(updates).not.toHaveProperty("childrenCount");
    expect(updates).not.toHaveProperty("adultCount");
    expect(updates).not.toHaveProperty("retiredCount");
    renderer.unmount();
  });

  it("keeps the persisted primary and presents a selected account as a co-organizer in an existing action", () => {
    const form = createInitialFormState("Créateur", "action");
    form.organizerType = "spontaneous";
    form.organizerName = "Principal actuel";
    form.organizerAccounts = "user-existing, user-helper";
    const updateFields = vi.fn();
    let renderer!: ReactTestRenderer;

    act(() => {
      renderer = create(
        React.createElement(ActionOrganizerSection, {
          form,
          updateField: vi.fn(),
          updateFields,
          userMetadata: { userId: "user-creator" },
          isActionMode: true,
          isExistingAction: true,
          variant: "compact",
        }),
      );
    });

    act(() => { findAccountSelector(renderer).props.onSelectAccount(selectedAccount); });

    expect(updateFields).toHaveBeenCalledWith(expect.objectContaining({
      organizerName: "Principal actuel",
      organizerAccounts: "user-existing, user-referent, user-helper",
    }));
    renderer.unmount();
  });
});
