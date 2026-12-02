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
  FieldShell: ({ label, children }: { label: string; children: unknown }) => createElement("label", null, label, children as never),
  GroupJoinPublishCard: ({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) => createElement("button", { "data-testid": "publish-group", onClick: () => onChange(!checked) }, String(checked)),
  SectionLabel: ({ title }: { title: string }) => createElement("h2", null, title),
}));
vi.mock("../steps/action-organizer-type-choices", () => ({ ActionOrganizerTypeChoices: ({ onChange }: { onChange: (value: string) => void }) => createElement("button", { "data-testid": "organizer-type", onClick: () => onChange("spontaneous") }, "Spontaneous"), getOrganizerFieldPresentation: () => ({ label: "Organisateur", description: "Organisateur de l'action" }) }));
vi.mock("../steps/action-organizational-relations-section", () => ({
  ActionOrganizationalRelationsSection: () => createElement("output", { "data-testid": "relations" }),
  shouldShowActionOrganizationalRelations: (form: { associationName?: string }) => Boolean(form.associationName),
}));

import { IdentityAndSharingSection, VolunteerRegistrationPanel } from "./identity-and-sharing-section";

let host: HTMLDivElement;
let root: Root;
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
  it("shows the primary structure before optional co-organizers and derives the forecast total", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("8c9c4daa-3aa8-4c28-9a9a-3ca10ad1a201");
    const value = props({
      organizationScoped: false,
      fieldMode: "definition",
      form: { ...initialState, recordType: "action", organizerType: "association", organizerName: "Association principale", volunteersCount: "5" },
    });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    const primaryType = host.querySelector<HTMLSelectElement>("#before-organizer-type");
    const primarySearch = host.querySelector('[data-testid="organizer-choice"]');
    expect(primaryType).not.toBeNull();
    expect(primarySearch).not.toBeNull();
    expect(primaryType!.value).toBe("association");
    expect(primaryType!.closest(".grid")).toBe(primarySearch!.closest(".grid"));
    expect(Boolean(primaryType!.compareDocumentPosition(primarySearch!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(host.textContent).toContain("Effectif prévu · structure principale");
    expect(host.textContent).toContain("Effectif prévisionnel total : 5");
    await act(async () => (host.querySelector('[aria-label="Ajouter une structure coorganisatrice"]') as HTMLButtonElement).click());
    expect(value.updateFields).toHaveBeenCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({
        primaryExpectedParticipants: 5,
        independentExpectedParticipants: 0,
        coorganizers: [expect.objectContaining({ structureKey: "8c9c4daa-3aa8-4c28-9a9a-3ca10ad1a201", organizerType: "association" })],
      }),
      volunteersCount: "5",
    }));
  });

  it("renders organization-scoped controls and applies explicit organizer and access choices", async () => {
    const value = props();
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

  it("shows the personal account as spontaneous primary organizer without a structure search", async () => {
    const value = props({
      organizationScoped: false,
      fieldMode: "definition",
      form: { ...initialState, recordType: "action", organizerType: "spontaneous", organizerId: null, volunteersCount: "3" },
    });
    await act(async () => root.render(createElement(IdentityAndSharingSection, value as never)));
    expect(host.querySelector('[data-testid="personal-primary-organizer"]')?.textContent).toContain("fallback");
    expect(host.querySelector('[data-testid="organizer-choice"]')).toBeNull();
    expect(host.textContent).toContain("Effectif prévu · compte personnel");
    expect(host.textContent).toContain("Effectif prévisionnel total : 3");
  });

  it("keeps field modes distinct and sends private registration text for invitation access", async () => {
    await act(async () => root.render(createElement(IdentityAndSharingSection, props({
      fieldMode: "coordination", embedded: true,
      form: { ...initialState, organizerType: "company", accessMode: "invite_link", groupJoinEnabled: true },
    }) as never)));
    expect(host.textContent).toContain("Partenaires et comptes associés");
    expect(host.textContent).toContain("Demandes via lien privé.");
    expect(host.querySelector('[data-testid="private-access"]')).toBeNull();
    expect(host.querySelector('[data-testid="organizer-type"]')).toBeNull();
  });

  it("renders the embedded registration panel for public and private modes", async () => {
    const updateField = vi.fn();
    await act(async () => root.render(createElement(VolunteerRegistrationPanel, {
      form: { ...initialState, accessMode: "public", groupJoinEnabled: false },
      updateField, userMetadata: { userId: "user-1" }, showGroupJoinHelp: false,
      onToggleGroupJoinHelp: vi.fn(), embedded: true,
    })));
    await act(async () => (host.querySelector('[data-testid="publish-group"]') as HTMLButtonElement).click());
    expect(updateField).toHaveBeenCalledWith("groupJoinEnabled", true);
    await act(async () => root.render(createElement(VolunteerRegistrationPanel, {
      form: { ...initialState, accessMode: "internal", groupJoinEnabled: false },
      updateField, userMetadata: { userId: "user-1" }, showGroupJoinHelp: false,
      onToggleGroupJoinHelp: vi.fn(), embedded: true,
    })));
    expect(host.textContent).toContain("Les demandes publiques sont désactivées");
  });
});
