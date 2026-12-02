/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";
import { TeamLogisticsSection } from "./team-logistics-section";
import type { FormState } from "../model";

vi.mock("../../action-field-roles-panel", () => ({
  ActionFieldRolesPanel: () => <div data-testid="field-roles-panel" />,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;

function renderTeam(form: FormState, validationIssueFields: string[] = []) {
  const updateField = vi.fn();
  const updateFields = vi.fn();
  act(() => {
    root.render(
      <TeamLogisticsSection
        form={form}
        updateField={updateField}
        updateFields={updateFields}
        validationIssueFields={validationIssueFields}
      />,
    );
  });
  return { updateField, updateFields };
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("TeamLogisticsSection", () => {
  it("shows common materials and participant message directly while keeping management panels closed", () => {
    renderTeam(createInitialFormState("Organisateur", "action"));

    expect(host.querySelectorAll("#before-materials-complement")).toHaveLength(1);
    expect(host.querySelectorAll("#before-participant-message")).toHaveLength(1);
    expect(host.querySelectorAll('[data-testid="preparation-equipment-needs"]')).toHaveLength(1);
    expect(host.querySelectorAll("#team-logistics-attendance-registry")).toHaveLength(0);
    expect(host.querySelector("#team-logistics-invitations summary")).toBeNull();
    expect(host.querySelector("#team-logistics-coordination summary")).toBeNull();
    expect(host.querySelector("#team-logistics-equipment summary")).toBeNull();
    expect(Array.from(host.querySelectorAll<HTMLDetailsElement>("#team-logistics-section details")).every((item) => !item.open)).toBe(true);
    expect(host.textContent).toContain("Matériel conseillé supplémentaire");
  });

  it("adds catalog quantities, edits them and removes an equipment need", () => {
    const form = createInitialFormState("Organisateur", "action");
    const { updateField } = renderTeam(form);
    const catalog = Array.from(host.querySelectorAll<HTMLSelectElement>("select")).find((select) =>
      Array.from(select.options).some((option) => option.value === "glovesPairs"),
    );
    expect(catalog).not.toBeNull();
    act(() => {
      catalog!.value = "glovesPairs";
      catalog!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addCatalogButton = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent?.trim() === "Ajouter" && !button.disabled);
    expect(addCatalogButton).toBeDefined();
    act(() => addCatalogButton!.click());
    expect(updateField).toHaveBeenCalledWith("equipmentNeeds", [expect.objectContaining({ catalogKey: "glovesPairs", label: "Paires de gants", quantity: 1 })]);

    const need = { id: "0b89b44f-3282-49e1-9e54-24bdf42abf44", catalogKey: "glovesPairs" as const, label: "Paires de gants", quantity: 12 };
    const edited = createInitialFormState("Organisateur", "action");
    edited.equipmentNeeds = [need];
    const edit = renderTeam(edited);
    const quantity = host.querySelector<HTMLInputElement>('input[aria-label="Quantité nécessaire · Paires de gants"]');
    expect(quantity).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(quantity, "18");
      quantity!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(edit.updateField).toHaveBeenCalledWith("equipmentNeeds", [{ ...need, quantity: 18 }]);
    const removeButton = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent?.trim() === "Retirer");
    expect(removeButton).toBeDefined();
    act(() => removeButton!.click());
    expect(edit.updateField).toHaveBeenCalledWith("equipmentNeeds", []);
  });

  it("keeps safety guidance inside its collapsed, context-sensitive panel", () => {
    renderTeam(createInitialFormState("Organisateur", "action"));

    const mainDisclosures = ["safety", "flow"].map((name) =>
      host.querySelector<HTMLDetailsElement>(`#team-logistics-${name}`),
    ).filter((item): item is HTMLDetailsElement => item !== null);
    expect(mainDisclosures.map((item) => item.id)).toEqual([
      "team-logistics-safety",
      "team-logistics-flow",
    ]);
    expect(mainDisclosures.map((item) => item.querySelector("summary")?.textContent?.trim())).toEqual([
      expect.stringContaining("Sécurité et accessibilité"),
      "Logistique et checklist",
    ]);
    expect(mainDisclosures.every((item) => !item.open)).toBe(true);
    expect(host.textContent).toContain("Ne ramasser que les déchets clairement identifiés");
    expect(host.textContent).toContain("Ne pas toucher aux seringues");
    const essentialRule = Array.from(host.querySelectorAll("li")).find((item) => item.textContent?.includes("Ne pas toucher aux seringues"));
    expect(essentialRule).not.toBeNull();
    expect(essentialRule?.closest("#team-logistics-safety")).not.toBeNull();
    const safetyPanel = host.querySelector<HTMLDetailsElement>("#team-logistics-safety");
    expect(safetyPanel?.querySelector("summary")?.textContent).toContain("Sécurité et accessibilité");
    const fullGuideSummary = Array.from(safetyPanel?.querySelectorAll("summary") ?? [])
      .find((summary) => summary.textContent?.includes("Consulter le guide complet"));
    expect(fullGuideSummary).not.toBeUndefined();
    expect(safetyPanel?.querySelector("details")?.open).toBe(false);
    expect(host.textContent).not.toContain(">Complet<");
    expect(host.querySelectorAll("#before-volunteer-registration-title")).toHaveLength(0);
  });

  it("does not repeat zero counts or long coordination explanations", () => {
    const form = createInitialFormState("Lycée Ellipse", "action");
    form.organizerName = "Lycée Ellipse";
    form.organizerAccounts = "account-1";
    form.organizationalRelations = {
      ...form.organizationalRelations,
      partners: [{ organizerType: "association", name: "Association locale", role: "logistics" }],
    };
    renderTeam(form);

    expect(host.querySelector("#team-logistics-coordination")).toBeNull();
    expect(host.querySelector("#team-logistics-invitations")).toBeNull();
    expect(host.textContent).not.toContain("1 partenaire déclaré");
    expect(host.querySelector("#team-logistics-coordination")).toBeNull();
  });

  it("opens the disclosure that contains a field validation issue", () => {
    const form = createInitialFormState("Organisateur", "action");
    renderTeam(form, ["logisticsNotes"]);

    expect(host.querySelector<HTMLDetailsElement>("#team-logistics-flow")?.open).toBe(true);
    expect(host.querySelector<HTMLDetailsElement>("#team-logistics-coordination")).toBeNull();
  });

  it("keeps contextual school and multi-zone explanations out of the quick form", () => {
    const form = createInitialFormState("Lycée", "action");
    form.organizerType = "school";
    form.actionContext = "school";
    form.schoolContextConfirmed = true;
    form.interventionMode = { mode: "multi_zone" } as FormState["interventionMode"];
    renderTeam(form);

    expect(host.querySelector<HTMLDetailsElement>("#team-logistics-safety")?.open).toBe(false);
  });

  it("does not infer a school group from the organizer type alone", () => {
    const form = createInitialFormState("Lycée", "action");
    form.organizerType = "school";
    renderTeam(form);

    expect(form.schoolContextConfirmed).toBe(false);
    expect(host.textContent).not.toContain("Pour un contexte scolaire confirmé");
    expect(host.textContent).not.toContain("ne déduisent ni présence ni nombre de mineurs");
  });

  it.each(["fixed_area", "itinerary", "multi_zone"] as const)("keeps mode-specific safety details behind the safety panel for %s", (mode) => {
    const form = createInitialFormState("Organisateur", "action");
    form.interventionMode = { mode, version: "intervention-mode-v1" };
    renderTeam(form);

    expect(host.querySelector<HTMLDetailsElement>("#team-logistics-safety")?.open).toBe(false);
  });

  it("opens accessibility details for validation and invalidates route evidence when the alternative changes", () => {
    const form = createInitialFormState("Organisateur", "action");
    form.accessibilityStatus = "conditions_reported";
    form.accessibilityConditionsSource = "Gestionnaire du site";
    form.accessibilityConditionsVerifiedAt = "2026-11-10";
    form.accessibilityAlternativeRouteVersionId = "route-a";
    form.accessibilityRouteVersionOptions = [
      { versionId: "route-a", label: "Parcours A" },
      { versionId: "route-b", label: "Parcours B" },
    ];
    const { updateFields } = renderTeam(form, ["accessibilityAlternativeRouteVersionId"]);

    expect(host.querySelector<HTMLDetailsElement>("#team-logistics-safety")?.open).toBe(true);
    const accessibilityDisclosure = Array.from(host.querySelectorAll<HTMLDetailsElement>("#team-logistics-safety details"))
      .find((details) => details.querySelector("summary")?.textContent?.includes("Détails, preuves"));
    expect(accessibilityDisclosure?.open).toBe(true);

    const routeSelect = Array.from(host.querySelectorAll<HTMLSelectElement>("select"))
      .find((select) => Array.from(select.options).some((option) => option.value === "route-b"));
    expect(routeSelect).not.toBeNull();
    act(() => {
      routeSelect!.value = "route-b";
      routeSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(updateFields).toHaveBeenCalledTimes(1);
    expect(updateFields).toHaveBeenCalledWith({
      accessibilityAlternativeRouteVersionId: "route-b",
      accessibilityStatus: "to_confirm",
      accessibilityConditionsVerifiedAt: "",
    });
    expect(host.textContent).toContain("Source de vérification");
    expect(host.textContent).toContain("Date de vérification des conditions");
    expect(host.textContent).toContain("Modalités de pause");
    expect(host.textContent).toContain("Sortie anticipée");
  });

  it("opens the accessibility detail disclosure for a local historical value error without server issues", () => {
    const form = createInitialFormState("Organisateur", "action");
    form.accessibility = "Description historique ".repeat(80);
    renderTeam(form);

    const safetyPanel = host.querySelector<HTMLDetailsElement>("#team-logistics-safety");
    expect(safetyPanel?.open).toBe(true);
    const accessibilityDisclosure = Array.from(safetyPanel?.querySelectorAll<HTMLDetailsElement>("details") ?? [])
      .find((details) => details.querySelector("summary")?.textContent?.includes("Détails, preuves"));
    expect(accessibilityDisclosure?.open).toBe(true);
    expect(host.querySelector("#before-accessibility-details")?.getAttribute("aria-invalid")).toBe("true");
  });
});
