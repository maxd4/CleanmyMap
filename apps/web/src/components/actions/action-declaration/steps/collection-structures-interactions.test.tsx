// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReactDomHarness } from "@/__tests__/support/action-behavior-test-helpers";
import { buildBaseForm } from "../payload.test-fixtures";
import { ActionOrganizationalRelationsSection } from "./action-organizational-relations-section";
import { ActionOrganizingStructuresSection } from "./action-organizing-structures-section";
import { PRIMARY_ACTION_STRUCTURE_KEY } from "@/lib/actions/participation/collection-structures";

vi.mock("@/components/actions/organizer-combobox", () => ({
  OrganizerCombobox: (props: { onChange: (selection: { id: string; name: string }) => void }) =>
    <button type="button" onClick={() => props.onChange({ id: "selected", name: "Sélection" })}>Choisir structure test</button>,
}));
vi.mock("@/components/actions/action-attendance-registry-panel", () => ({
  ActionAttendanceRegistryPanel: (props: { onParticipantAdded: () => void }) =>
    <button type="button" onClick={props.onParticipantAdded}>Ajout confirmé</button>,
}));
vi.mock("@/components/actions/action-attendance-team-composition-section", () => ({
  ActionAttendanceTeamCompositionSection: (props: { onParticipantAdded: () => void }) =>
    <button type="button" onClick={props.onParticipantAdded}>Ajout équipe confirmé</button>,
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const harness = createReactDomHarness();
afterEach(() => { harness.cleanup(); vi.unstubAllGlobals(); });
const coKey = "11111111-1111-4111-8111-111111111111";
const partnerKey = "22222222-2222-4222-8222-222222222222";
function formFixture() {
  const form = buildBaseForm();
  form.organizerType = "association";
  form.organizerId = "primary";
  form.organizerName = "Principal";
  form.volunteersCount = "10";
  form.organizationalRelations = {
    primaryExpectedParticipants: 5, independentExpectedParticipants: 2, expectedTeamCount: 2,
    coorganizers: [{ structureKey: coKey, organizerId: "primary", organizerType: "association", name: "Alias", expectedParticipants: 3 }],
    partners: [{ structureKey: partnerKey, directoryEntryId: "other", organizerType: "company", name: "Principal", role: "other" }],
    collectionContributorKeys: [coKey, partnerKey],
  };
  return form;
}
function click(element: Element | null) {
  if (!(element instanceof HTMLElement)) throw new Error("Missing interactive element");
  act(() => element.click());
}
function change(element: Element | null, value: string) {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement))
    throw new Error("Missing field");
  const proto = element instanceof HTMLInputElement ? HTMLInputElement.prototype
    : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function button(host: HTMLElement, text: string) {
  return [...host.querySelectorAll("button")].find(item => item.textContent?.includes(text)) ?? null;
}
function field(host: HTMLElement, label: string, selector: string) {
  return [...host.querySelectorAll("label")].find(item => item.textContent?.includes(label))?.querySelector(selector) ?? null;
}
function mountOrganizer(form: ReturnType<typeof formFixture>, updateFields: ComponentProps<typeof ActionOrganizingStructuresSection>["updateFields"],
  options: Partial<ComponentProps<typeof ActionOrganizingStructuresSection>> = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
  return harness.mount(<ActionOrganizingStructuresSection form={form} updateFields={updateFields}
    userMetadata={{ userId: "actor" }} {...options} />);
}

describe("collection structure form transitions", () => {
  it("preserves historical aliases, separates homonyms and updates draft selections", () => {
    const form = formFixture();
    const updateField = vi.fn();
    const host = harness.mount(<ActionOrganizationalRelationsSection form={form}
      directory={{ identities: { primary: "canonical" }, ready: true, failed: false }} updateField={updateField} />);
    expect(host.textContent).toContain("1/2");
    const checkboxes = host.querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]');
    expect(checkboxes).toHaveLength(3);
    expect(checkboxes[1].checked).toBe(true);
    click(checkboxes[0]);
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      collectionContributorKeys: [coKey, partnerKey, PRIMARY_ACTION_STRUCTURE_KEY],
    }));
    harness.render(<ActionOrganizationalRelationsSection form={form}
      directory={{ identities: { primary: "canonical" }, ready: false, failed: false }} updateField={updateField} />);
    expect(host.textContent).toContain("Vérification des structures");
    expect([...host.querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]')].every(item => item.disabled)).toBe(true);
  });

  it("saves existing selections only after confirmation and preserves a rejected change", async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    vi.stubGlobal("fetch", fetch);
    const updateField = vi.fn();
    const form = formFixture();
    const host = harness.mount(<ActionOrganizationalRelationsSection form={form} actionId="action/id" isExistingAction
      directory={{ identities: { primary: "canonical" }, ready: true, failed: false }} updateField={updateField} />);
    click(host.querySelector('fieldset input[type="checkbox"]'));
    expect(updateField).not.toHaveBeenCalled();
    click(button(host, "Confirmer la modification"));
    await harness.flush();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Modification refusée");
    expect(updateField).not.toHaveBeenCalled();
    click(button(host, "Confirmer la modification"));
    await harness.flush();
    expect(fetch).toHaveBeenCalledWith("/api/actions/action%2Fid/collection-contributors", expect.objectContaining({
      method: "PUT", body: JSON.stringify({ keys: [coKey, partnerKey, PRIMARY_ACTION_STRUCTURE_KEY], expectedKeys: [coKey, partnerKey] }),
    }));
    expect(updateField).toHaveBeenCalledWith("organizationalRelations", expect.objectContaining({
      collectionContributorKeys: [coKey, partnerKey, PRIMARY_ACTION_STRUCTURE_KEY],
    }));
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("handles directory failures and adds only eligible directory partners", async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true, json: async () => ({
      items: [{ id: "other", name: "Existing", kind: "association" }, { id: "event", name: "Event", kind: "evenement" },
        { id: "new", name: "School", kind: "etablissement_enseignement" }, { name: "Invalid" }],
    }) });
    vi.stubGlobal("fetch", fetch);
    const updateField = vi.fn();
    const host = harness.mount(<ActionOrganizationalRelationsSection form={formFixture()}
      directory={{ identities: {}, ready: false, failed: true }} updateField={updateField} />);
    expect(host.textContent).toContain("Annuaire indisponible");
    click(button(host, "Choisir un partenaire"));
    await harness.flush();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Impossible de charger");
    click(button(host, "Choisir un partenaire"));
    await harness.flush();
    const select = [...host.querySelectorAll("select")].find(item => item.textContent?.includes("Sélectionner une fiche publique"));
    expect([...select!.options].map(option => option.value)).toEqual(["", "new"]);
    change(select!, "new");
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      partners: expect.arrayContaining([expect.objectContaining({ directoryEntryId: "new", organizerType: "school", name: "School" })]),
    }));
  });

  it("switches to spontaneous actions without retaining coorganizers and enforces count bounds", () => {
    const form = formFixture();
    const updateFields = vi.fn();
    const host = mountOrganizer(form, updateFields, { missingOrganizer: true, missingOrganizerType: true, missingVolunteersCount: true });
    change(host.querySelector("#before-organizer-type"), "spontaneous");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizerType: "spontaneous", organizerId: null, volunteersCount: "10",
      organizationalRelations: expect.objectContaining({ coorganizers: [], primaryExpectedParticipants: 0, independentExpectedParticipants: 10 }),
    }));
    updateFields.mockClear();
    change(host.querySelector('[aria-label="Nombre d’équipes souhaité"]'), "10001");
    expect(updateFields).not.toHaveBeenCalled();
    change(host.querySelector('[aria-label="Nombre d’équipes souhaité"]'), "3");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({ expectedTeamCount: 3 }),
    }));
    expect(host.textContent).toContain("Renseignez un organisateur");
  });

  it("adds and removes coorganizers, resets identity on type change and reports registry additions", () => {
    const form = formFixture();
    const updateFields = vi.fn();
    const host = mountOrganizer(form, updateFields, { actionId: "saved", unifiedPreparation: true });
    click(button(host, "Ajouter une structure coorganisatrice"));
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({ coorganizers: expect.arrayContaining([
        expect.objectContaining({ organizerType: "association", organizerId: null, expectedParticipants: 0 }),
      ]) }),
    }));
    click(host.querySelector('[aria-label="Retirer la structure coorganisatrice 1"]'));
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({ coorganizers: [] }),
    }));
    change(host.querySelector('[data-testid="coorganizer-card"] select'), "company");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizationalRelations: expect.objectContaining({ coorganizers: [expect.objectContaining({ organizerType: "company", organizerId: null, name: "" })] }),
    }));
    click(button(host, "Ajout confirmé"));
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ volunteersCount: "11" }));
  });

  it("edits initiators and links or unlinks a partner to a declared structure", () => {
    const form = formFixture();
    form.organizerType = "school";
    form.organizationalRelations = {
      initiator: { kind: "external_structure", organizerType: "company", name: "Initiateur" },
      partners: [{ organizerType: "association", name: "Partenaire libre", role: "funding" }],
    };
    const updateField = vi.fn();
    const render = () => <ActionOrganizationalRelationsSection form={form} updateField={updateField} embedded />;
    const host = harness.mount(render());
    expect(host.textContent).toContain("Initiative de l’établissement");
    change(field(host, "Nom déclaré", "input"), "Entreprise invitée");
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      initiator: expect.objectContaining({ name: "Entreprise invitée" }),
    }));
    change(field(host, "Structure à l’initiative", "select"), PRIMARY_ACTION_STRUCTURE_KEY);
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      initiator: expect.objectContaining({ structureKey: PRIMARY_ACTION_STRUCTURE_KEY, name: "Principal" }),
    }));
    change(field(host, "Structure partenaire", "select"), PRIMARY_ACTION_STRUCTURE_KEY);
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      partners: [expect.objectContaining({ structureKey: PRIMARY_ACTION_STRUCTURE_KEY, name: "Principal", role: "funding" })],
    }));
    change(host.querySelector('[aria-label="Contribution du partenaire 1"]'), "material");
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      partners: [expect.objectContaining({ role: "material" })],
    }));
    change(field(host, "Nom du partenaire", "input"), "Nom corrigé");
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      partners: [expect.objectContaining({ name: "Nom corrigé" })],
    }));
    click(button(host, "Retirer"));
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({ partners: [] }));
    click(button(host, "Ajouter un partenaire"));
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      partners: expect.arrayContaining([expect.objectContaining({ name: "", role: "other", organizerType: "company" })]),
    }));
    change(host.querySelector("textarea"), "Étudiants\nSalariés");
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      participantOrigins: [{ category: "Étudiants" }, { category: "Salariés" }],
    }));
  });

  it("switches initiative modes and limits partner creation", () => {
    const form = formFixture();
    form.organizerType = "company";
    form.organizationalRelations = { partners: Array.from({ length: 10 }, (_, index) => ({
      organizerType: "association" as const, name: "Partner " + index, role: "other" as const,
    })) };
    const updateField = vi.fn();
    const host = harness.mount(<ActionOrganizationalRelationsSection form={form} updateField={updateField} />);
    expect(button(host, "Ajouter un partenaire")).toBeNull();
    expect(button(host, "Choisir un partenaire")).toBeNull();
    const radios = host.querySelectorAll('input[type="radio"]');
    click(radios[1]);
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({
      initiator: { kind: "external_structure", organizerType: "association", name: "" },
    }));
    click(radios[0]);
    expect(updateField).toHaveBeenLastCalledWith("organizationalRelations", expect.objectContaining({ initiator: { kind: "organizer" } }));
  });

  it("restores organizer drafts and handles scoped and unsaved preparation", () => {
    const form = formFixture();
    const updateFields = vi.fn();
    const host = mountOrganizer(form, updateFields, { organizationScoped: true, organizationName: "Entreprise", unifiedPreparation: true });
    expect(host.querySelector('[aria-readonly="true"]')).toHaveProperty("value", "Entreprise");
    expect(host.querySelector('[data-testid="team-registry-requires-draft"]')).not.toBeNull();
    harness.render(<ActionOrganizingStructuresSection form={form} updateFields={updateFields}
      userMetadata={{ userId: "actor" }} />);
    change(host.querySelector("#before-organizer-type"), "company");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizerType: "company", organizerId: null, organizerTypeDrafts: expect.objectContaining({
        association: expect.objectContaining({ organizerId: "primary" }),
      }),
    }));
    click(button(host, "Choisir structure test"));
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ organizerId: "selected", organizerName: "Sélection" }));
    click(button(host, "Ajout équipe confirmé"));
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ volunteersCount: "11" }));
  });

  it("restores a previously selected structure when returning to its type", () => {
    const form = formFixture();
    form.organizerTypeDrafts = {
      company: { organizerId: "company-id", organizerName: "Entreprise", associationName: "Entreprise", organizerReferenceStatus: null },
    };
    const updateFields = vi.fn();
    const host = mountOrganizer(form, updateFields, { unifiedPreparation: true });
    change(host.querySelector("#before-organizer-type"), "company");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      organizerType: "company", organizerId: "company-id", organizerName: "Entreprise",
    }));
    change(host.querySelector("#before-organizer-type"), "spontaneous");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ organizerType: "spontaneous", volunteersCount: "10" }));
    const spontaneous = { ...form, organizerType: "spontaneous" as const, organizerId: null,
      organizationalRelations: { independentExpectedParticipants: 0, coorganizers: [] } };
    harness.render(<ActionOrganizingStructuresSection form={spontaneous} updateFields={updateFields} userMetadata={{ userId: "actor" }} />);
    expect(host.querySelector('[data-testid="spontaneous-action-participants"]')).not.toBeNull();
    change(host.querySelector('[aria-label="Nombre de participants de l’action spontanée"]'), "7");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({
      volunteersCount: "7", organizationalRelations: expect.objectContaining({ independentExpectedParticipants: 7 }),
    }));
    updateFields.mockClear();
    change(host.querySelector('[aria-label="Nombre de participants de l’action spontanée"]'), "-1");
    expect(updateFields).not.toHaveBeenCalled();
  });

  it("prevents additions at the participant limit and hides coorganizer creation at capacity", () => {
    const form = formFixture();
    form.volunteersCount = "10000";
    form.organizationalRelations = {
      primaryExpectedParticipants: 10000, independentExpectedParticipants: 0,
      coorganizers: Array.from({ length: 9 }, (_, index) => ({
        structureKey: String(index), organizerType: "association" as const, organizerId: null, name: "Structure " + index, expectedParticipants: 0,
      })),
    };
    const updateFields = vi.fn();
    const host = mountOrganizer(form, updateFields, { actionId: "saved", unifiedPreparation: true });
    expect(button(host, "Ajouter une structure coorganisatrice")).toBeNull();
    click(button(host, "Ajout confirmé"));
    expect(updateFields).not.toHaveBeenCalled();
    change(host.querySelector('[aria-label="Effectif prévisionnel global"]'), "0");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ volunteersCount: "0" }));
  });

  it("shows invalid team plans and handles incomplete spontaneous drafts", async () => {
    const form = formFixture();
    form.volunteersCount = "";
    form.organizationalRelations = { expectedTeamCount: 12, coorganizers: [] };
    const updateFields = vi.fn();
    const host = mountOrganizer(form, updateFields, { actionId: "saved", unifiedPreparation: true });
    expect(host.querySelector('[data-testid="team-composition-preview"]')?.textContent).toContain("Choisissez un nombre");
    await harness.flush();
    click(button(host, "Ajout confirmé"));
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ volunteersCount: "1" }));
    change(host.querySelector("#before-organizer-type"), "spontaneous");
    expect(updateFields).toHaveBeenLastCalledWith(expect.objectContaining({ volunteersCount: "1" }));
    harness.render(<ActionOrganizingStructuresSection form={{ ...form, organizerType: "spontaneous",
      organizerId: null, organizationalRelations: { independentExpectedParticipants: 3, expectedTeamCount: 0 } }}
      updateFields={updateFields} userMetadata={{ userId: "actor" }} />);
    expect(host.querySelector('[data-testid="team-composition-preview"]')?.textContent).toContain("sans équipe prévue");
    expect(host.querySelector('[data-testid="forecast-team-composition"]')?.textContent).not.toContain("Partenaires et origine");
  });
});
