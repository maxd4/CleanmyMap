// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialState } from "../model";

vi.mock("@/components/actions/organizer-combobox", () => ({ OrganizerCombobox: ({ onChange }: { onChange: (value: unknown) => void }) => createElement("button", { "data-testid": "organizer-choice", onClick: () => onChange({ id: "org-ref", name: "Selected", accountIds: ["user-b"], referenceStatus: "referenced" }) }, "Choose organizer") }));
vi.mock("@/components/actions/action-participant-picker", () => ({ ActionParticipantPicker: ({ onChange, onRoleSelectionsChange }: { onChange?: (value: string[]) => void; onRoleSelectionsChange?: (value: Record<string, string[]>) => void }) => createElement("div", null, createElement("button", { "data-testid": "participants-change", onClick: () => onChange?.(["user-c"]) }, "Choose participants"), createElement("button", { "data-testid": "roles-change", onClick: () => onRoleSelectionsChange?.({ "user-c": ["coordinator"] }) }, "Choose roles")) }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children }: { children: unknown }) => createElement("div", null, children as never) }));
vi.mock("@/components/ui/cmm-disclosure", () => ({ CmmDisclosure: ({ summary, children }: { summary: unknown; children: unknown }) => createElement("section", null, summary as never, children as never) }));
vi.mock("../action-form-disclosure-summary", () => ({ ActionFormDisclosureSummary: ({ label }: { label: string }) => createElement("h3", null, label) }));
vi.mock("./private-action-access-section", () => ({ PrivateActionAccessSection: ({ organizationScoped, onChange }: { organizationScoped?: boolean; onChange: (mode: string) => void }) => createElement("button", { "data-testid": "private-access", "data-scoped": String(Boolean(organizationScoped)), onClick: () => onChange("internal") }, "Access mode") }));
vi.mock("./ui", () => ({
  GroupJoinPublishCard: ({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) => createElement("button", { "data-testid": "publish-group", onClick: () => onChange(!checked) }, String(checked)),
  SectionLabel: ({ title }: { title: string }) => createElement("h2", null, title),
}));
vi.mock("../steps/action-organizer-type-choices", () => ({ ActionOrganizerTypeChoices: ({ onChange }: { onChange: (value: string) => void }) => createElement("button", { "data-testid": "organizer-type", onClick: () => onChange("spontaneous") }, "Spontaneous"), getOrganizerFieldPresentation: () => ({ label: "Organisateur", description: "Organisateur de l'action" }) }));
vi.mock("../steps/action-organizational-relations-section", () => ({
  ActionOrganizationalRelationsSection: () => createElement("output", { "data-testid": "relations" }),
}));

import { IdentityAndSharingSection } from "./identity-and-sharing-section";

let host: HTMLDivElement;
let root: Root;
function setControlValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

function props(overrides: Record<string, unknown> = {}) {
  return {
    form: { ...initialState, organizerType: "spontaneous", organizerAccounts: "user-a", organizerName: "Pending organizer", participantAccounts: ["user-a"], groupJoinEnabled: false, accessMode: "public" },
    updateField: vi.fn(), updateFields: vi.fn(),
    userMetadata: { userId: "user-1", username: "fallback", displayName: "" },
    showGroupJoinHelp: false, onToggleGroupJoinHelp: vi.fn(),
    organizationScoped: true, isExistingAction: true,
    ...overrides,
  };
}

describe("IdentityAndSharingSection organization access", () => {
  it("keeps declaration optional, persists its change, and clears it when switching to spontaneous", async () => {
    const updateField = vi.fn();
    const updateFields = vi.fn();
    const value = props({
      form: { ...initialState, recordType: "action", organizerType: "association", cleanmymapCollaborationDeclared: false },
      organizationScoped: false,
      isExistingAction: false,
      updateField,
      updateFields,
    });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    const declaration = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!declaration) throw new Error("collaboration declaration checkbox was not rendered");
    await act(async () => {
      declaration.click();
    });
    expect(updateField).toHaveBeenCalledWith("cleanmymapCollaborationDeclared", true);

    const organizerType = host.querySelector<HTMLSelectElement>("#before-organizer-type");
    if (!organizerType) throw new Error("organizer type control was not rendered");
    await act(async () => setControlValue(organizerType, "spontaneous"));
    expect(updateFields).toHaveBeenCalledWith(expect.objectContaining({
      organizerType: "spontaneous",
      cleanmymapCollaborationDeclared: false,
    }));
  });

  it("shows the primary structure before optional co-organizers and derives the forecast total", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("8c9c4daa-3aa8-4c28-9a9a-3ca10ad1a201");
    const value = props({
      organizationScoped: false,
      form: { ...initialState, recordType: "action", organizerType: "association", organizerName: "Association principale", volunteersCount: "5" },
    });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    const globalType = host.querySelector<HTMLSelectElement>("#before-organizer-type");
    const primaryType = host.querySelector<HTMLSelectElement>('[aria-label="Type de structure principale"]');
    const primarySearch = host.querySelector('[data-testid="organizer-choice"]');
    expect(globalType).not.toBeNull();
    expect(primaryType).not.toBeNull();
    expect(primarySearch).not.toBeNull();
    expect(primaryType!.value).toBe("association");
    expect(globalType!.options[0]?.value).toBe("spontaneous");
    expect(primaryType!.closest('[data-testid="primary-organizer-card"]')).toBe(primarySearch!.closest('[data-testid="primary-organizer-card"]'));
    expect(Boolean(primaryType!.compareDocumentPosition(primarySearch!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(host.textContent).toContain("Effectif prévisionnel global");
    expect(host.textContent).toContain("Effectif prévisionnel total : 5");
    expect(globalType!.options[0]?.textContent).toContain("Action spontanée");
    const addButton = host.querySelector<HTMLButtonElement>('[aria-label="Ajouter une structure coorganisatrice"]');
    expect(addButton?.textContent).toContain("Ajouter une structure coorganisatrice");
    expect(addButton?.className).toContain("min-h-12");
    await act(async () => (host.querySelector('[aria-label="Ajouter une structure coorganisatrice"]') as HTMLButtonElement).click());
    const coorganizerForm = {
      ...value.form,
      organizationalRelations: {
        coorganizers: [{ structureKey: "coorganizer-grid", organizerType: "association", organizerId: null, name: "Association secondaire", expectedParticipants: 1 }],
      },
    };
    await act(async () => root.render(createElement(IdentityAndSharingSection, { ...value, form: coorganizerForm } as never)));
    const primaryCard = host.querySelector<HTMLElement>('[data-testid="primary-organizer-card"]');
    const coorganizerCard = host.querySelector<HTMLElement>('[data-testid="coorganizer-card"]');
    expect(primaryCard?.className).toContain("sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_2.5rem]");
    expect(coorganizerCard?.className).toContain("sm:grid-cols-[minmax(9rem,0.8fr)_minmax(14rem,1.35fr)_2.5rem]");
    expect(value.updateFields).toHaveBeenCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({
        independentExpectedParticipants: 0,
        coorganizers: [expect.objectContaining({ structureKey: "8c9c4daa-3aa8-4c28-9a9a-3ca10ad1a201", organizerType: "association" })],
      }),
      volunteersCount: "5",
    }));
  });

  it("keeps the global participant forecast editable and synchronizes the legacy total", async () => {
    const updateFields = vi.fn();
    const value = props({
      organizationScoped: false,
      form: {
        ...initialState,
        recordType: "action",
        organizerType: "association",
        organizerId: "association-main",
        organizerName: "Association principale",
        volunteersCount: "61",
        organizationalRelations: { primaryExpectedParticipants: 60, independentExpectedParticipants: 1 },
      },
      updateFields,
    });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    expect(host.querySelector('[data-testid="expected-participants-total"]')?.textContent).toBe("61");
    const input = host.querySelector<HTMLInputElement>('[aria-label="Effectif prévisionnel global"]');
    expect(input?.value).toBe("61");
    await act(async () => {
      setControlValue(input!, "60");
    });
    expect(updateFields).toHaveBeenCalledWith(expect.objectContaining({
      volunteersCount: "60",
      organizationalRelations: expect.objectContaining({ primaryExpectedParticipants: 0, independentExpectedParticipants: 60 }),
    }));
  });

  it("renders organization-scoped controls and applies explicit organizer and access choices", async () => {
    const value = props({ form: { ...initialState, organizerType: "association", organizerName: "Association vérifiée" } });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    expect(host.querySelector('[data-testid="private-access"]')?.getAttribute("data-scoped")).toBe("true");
    expect(host.querySelector('[data-testid="relations"]')).not.toBeNull();
    await act(async () => (host.querySelector('[data-testid="private-access"]') as HTMLButtonElement).click());
    await act(async () => (host.querySelector('[data-testid="participants-change"]') as HTMLButtonElement).click());
    await act(async () => (host.querySelector('[data-testid="roles-change"]') as HTMLButtonElement).click());
    expect(value.updateField).toHaveBeenCalledWith("accessMode", "internal");
    expect(host.querySelector('[data-testid="organizer-choice"]')).toBeNull();
    expect(host.querySelector('[aria-label="Type d’organisation vérifiée"]')).not.toBeNull();
    expect(value.updateField).toHaveBeenCalledWith("organizerAccounts", "user-c");
    expect(value.updateField).toHaveBeenCalledWith("fieldRoleSelections", { "user-c": [] });
  });

  it("shows spontaneous participants without assigning the creator as a participant", async () => {
    const value = props({
      organizationScoped: false,
      form: { ...initialState, recordType: "action", organizerType: "spontaneous", organizerId: null, volunteersCount: "3" },
    });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    expect(host.querySelector('[data-testid="spontaneous-action-participants"]')?.textContent).toContain("sans être inscrit comme participant");
    expect(host.querySelector('[data-testid="organizer-choice"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="Nombre de participants de l’action spontanée"]')?.value).toBe("3");
    expect(host.textContent).toContain("Effectif prévisionnel total : 3");
  });

  it("clears the primary structure when switching to spontaneous and preserves the forecast", async () => {
    const updateFields = vi.fn();
    const value = props({
      organizationScoped: false,
      updateFields,
      form: {
        ...initialState,
        recordType: "action",
        organizerType: "association",
        organizerId: "association-1",
        organizerName: "Association locale",
        volunteersCount: "61",
        organizationalRelations: { primaryExpectedParticipants: 60, independentExpectedParticipants: 1 },
      },
    });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    const organizerType = host.querySelector<HTMLSelectElement>("#before-organizer-type")!;

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(organizerType), "value")?.set;
      setter?.call(organizerType, "spontaneous");
      organizerType.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ organizerType: "spontaneous", organizerId: null }));
    expect(host.querySelector('[data-testid="expected-participants-total"]')?.textContent).toBe("61");
  });

  it("keeps visibility and registrations in the shared participants section", async () => {
    await act(async () => root.render(createElement(IdentityAndSharingSection, props({
      embedded: true,
      form: { ...initialState, organizerType: "company", accessMode: "invite_link", groupJoinEnabled: true },
    }) as never)));
    expect(host.textContent).toContain("Participants et équipes");
    expect(host.textContent).toContain("Visibilité et inscriptions");
    expect(host.querySelector('[data-testid="private-access"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Demandes via lien privé.");
  });
});
