// @vitest-environment jsdom

import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBlockClasses } from "@/lib/ui/block-accents";
import { buildCreateActionPayload, createInitialFormState } from "./payload";
import type { FormState, ValidationIssue } from "./model";
import {
  getActionDeclarationSubmissionIssues,
} from "./utils/action-declaration-submission.model";
import {
  getActionValidationFieldErrorId,
} from "./action-declaration-form.model";
import { useActionDeclarationFormPresentation } from "./hooks/use-action-declaration-form-presentation";

vi.mock("./ui/action-declaration-form.feedback", () => ({
  ActionDeclarationFormFeedback: () => null,
}));

vi.mock("./action-declaration-form-sections", () => ({
  ActionDeclarationFormSections: ({
    form,
    identity,
    validationIssues,
    hasAttemptedSubmit,
    onSetGeometryValid,
  }: {
    form: FormState;
    identity: { updateField: (field: keyof FormState, value: string) => void };
    validationIssues: ValidationIssue[];
    hasAttemptedSubmit: boolean;
    onSetGeometryValid: () => void;
  }) => (
    <div>
      <label htmlFor="action-title">Titre de l’action</label>
      <input id="action-title" value={form.actionTitle} onChange={(event) => identity.updateField("actionTitle", event.target.value)} />
      <label htmlFor="action-description">Description</label>
      <input id="action-description" value={form.shortDescription} onChange={(event) => identity.updateField("shortDescription", event.target.value)} />
      <label htmlFor="action-address">Adresse</label>
      <input id="action-address" value={form.departureLocationLabel} onChange={(event) => identity.updateField("departureLocationLabel", event.target.value)} />
      <label htmlFor="action-organizer">Organisateur</label>
      <input id="action-organizer" value={form.organizerName} onChange={(event) => identity.updateField("organizerName", event.target.value)} />
      <label htmlFor="action-organizer-type">Type de structure</label>
      <select
        id="action-organizer-type"
        required
        value={form.organizerType}
        onChange={(event) => identity.updateField("organizerType", event.target.value)}
      >
        <option value="">Choisissez</option>
        <option value="association">Association</option>
      </select>

      <label htmlFor="action-volunteers-count">Nombre total de participants présents</label>
      <input
        id="action-volunteers-count"
        type="number"
        min={1}
        max={500}
        value={form.volunteersCount}
        aria-invalid={validationIssues.some((issue) => issue.field === "volunteerParticipation") ? "true" : undefined}
        aria-describedby={validationIssues.some((issue) => issue.field === "volunteerParticipation") ? "action-validation-error-volunteerParticipation" : undefined}
        onChange={(event) => identity.updateField("volunteersCount", event.target.value)}
      />
      <label htmlFor="action-retired-count">Retraités</label>
      <input
        id="action-retired-count"
        type="number"
        min={0}
        max={500}
        value={form.retiredCount}
        onChange={(event) => identity.updateField("retiredCount", event.target.value)}
      />
      <label htmlFor="action-children-count">Enfants</label>
      <input
        id="action-children-count"
        type="number"
        min={0}
        max={500}
        value={form.childrenCount}
        onChange={(event) => identity.updateField("childrenCount", event.target.value)}
      />

      <label htmlFor="harvest-waste-recyclables-kg">Recyclables hors verre</label>
      <input
        id="harvest-waste-recyclables-kg"
        type="number"
        min={0}
        max={100000}
        value={form.wasteRecyclablesKg}
        onChange={(event) => identity.updateField("wasteRecyclablesKg", event.target.value)}
      />
      <input id="harvest-waste-glass-kg" value={form.wasteGlassKg} onChange={event => identity.updateField("wasteGlassKg", event.target.value)} />
      <input id="harvest-waste-household-kg" value={form.wasteHouseholdKg} onChange={event => identity.updateField("wasteHouseholdKg", event.target.value)} />

      <div id="action-location-geometry">
        <button id="manual-drawing-control" type="button" onClick={onSetGeometryValid}>
          Ajouter un tracé manuel
        </button>
      </div>

      {hasAttemptedSubmit && validationIssues.length > 0 ? (
        <section id="action-declaration-validation-summary" role="alert">
          <h2>Corrigez les points suivants</h2>
          <ul>
            {validationIssues.map((issue) => (
              <li id={getActionValidationFieldErrorId(issue.field)} key={`${issue.field}-${issue.message}`}>
                {issue.message}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <button type="submit">Vérifier et envoyer</button>
    </div>
  ),
}));

import { ActionDeclarationFormSurface } from "./action-declaration-form-content";

function buildInvalidForm(): FormState {
  return {
    ...createInitialFormState("Alex", "action"),
    associationName: "Association locale",
    actionDate: "2026-10-09",
    locationLabel: "Quai nord",
    departureLocationLabel: "Quai nord",
    volunteersCount: "0",
    wasteKg: "",
  };
}

function buildSubmissionIssues(form: FormState, hasValidDrawing: boolean) {
  return getActionDeclarationSubmissionIssues({
    form,
    payload: buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: hasValidDrawing,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    }),
    isAuthenticated: true,
    declarationMode: "complete",
    hasValidDrawing,
    hasServerRouteInput: false,
    isCleanPlaceMode: false,
    manualDrawingSource: null,
  });
}

function FormSubmissionHarness() {
  const [form, setForm] = useState(buildInvalidForm);
  const [hasValidDrawing, setHasValidDrawing] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([]);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [searchCountryCode, setSearchCountryCode] = useState<"FR" | "BE">("FR");
  const presentation = useActionDeclarationFormPresentation({
    validationIssues,
    hasAttemptedSubmit,
    initialActionId: null,
    loadedActionPhase: null,
  });

  function updateField(field: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const issues = buildSubmissionIssues(form, hasValidDrawing);
    setHasAttemptedSubmit(true);
    setValidationIssues(issues);
    setShowConfirmation(issues.length === 0);
  }

  const sections = {
    form,
    identity: { form, updateField, updateFields: vi.fn(), userMetadata: { userId: "user-1" }, recordType: "action", hasAttemptedSubmit },
    harvest: {},
    location: {},
    showPreparationSummary: presentation.showPreparationSummary,
    hasAttemptedSubmit,
    validationIssues,
    submissionState: "idle",
    onOpenExport: vi.fn(),
    onSetGeometryValid: () => setHasValidDrawing(true),
  } as never;

  return (
    <>
      <ActionDeclarationFormSurface
        countryCode={searchCountryCode}
        onCountryCodeChange={(countryCode) => {
          if (countryCode === "FR" || countryCode === "BE") setSearchCountryCode(countryCode);
        }}
        actClasses={getBlockClasses("act")}
        showDraftBanner={false}
        draftStorageReadError={false}
        isCompletionBlocked={false}
        formattedPendingDraftSavedAt={null}
        onResumeDraft={vi.fn()}
        onIgnoreDraft={vi.fn()}
        onRetryDraftLoad={vi.fn()}
        onSubmit={handleSubmit}
        sections={sections}
        feedback={{} as never}
        onReset={vi.fn()}
      />
      <output id="confirmation-state">{showConfirmation ? "open" : "closed"}</output>
    </>
  );
}

function renderHarness() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<FormSubmissionHarness />));
  return { container, root };
}

function setControlValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = Object.getPrototypeOf(element) as object;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("ActionDeclarationFormSurface native submission boundary", () => {
  let originalRequestAnimationFrame: typeof window.requestAnimationFrame;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    originalRequestAnimationFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    }) as typeof window.requestAnimationFrame;
  });

  afterEach(() => {
    window.requestAnimationFrame = originalRequestAnimationFrame;
    document.body.replaceChildren();
  });

  it("lets the application validator aggregate native-invalid controls before confirmation", async () => {
    const { container, root } = renderHarness();
    const form = container.querySelector("form");
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    const organizerType = container.querySelector("#action-organizer-type") as HTMLSelectElement;
    const volunteersCount = container.querySelector("#action-volunteers-count") as HTMLInputElement;

    expect(form?.noValidate).toBe(true);
    expect(form?.classList.contains("action-declaration-full-form")).toBe(true);
    expect(form?.checkValidity()).toBe(false);

    await act(async () => {
      submit.click();
      await Promise.resolve();
    });

    expect(container.querySelector("#confirmation-state")?.textContent).toBe("closed");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Sélectionnez un type de structure");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("nombre total de participants entier");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("au moins une mesure de déchets");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("tracé manuel valide");
    expect(organizerType.getAttribute("aria-invalid")).toBe("true");
    expect(organizerType.getAttribute("aria-describedby")).toContain("action-validation-error-organizerType");
    expect(volunteersCount.getAttribute("aria-invalid")).toBe("true");
    expect(volunteersCount.getAttribute("aria-describedby")).toContain("action-validation-error-volunteerParticipation");
    expect(document.activeElement).toBe(organizerType);

    await act(async () => root.unmount());
  });

  it("keeps the after-action search country local to address suggestions", async () => {
    const { container, root } = renderHarness();
    const country = container.querySelector("#action-search-country") as HTMLSelectElement;

    expect(country.value).toBe("FR");
    await act(async () => {
      setControlValue(country, "BE");
      await Promise.resolve();
    });

    expect(country.value).toBe("BE");
    await act(async () => root.unmount());
  });

  it("preserves character-by-character text entry in the realized-action form", async () => {
    const { container, root } = renderHarness();
    for (const [id, value] of [
      ["action-title", "Titre saisi "],
      ["action-description", "Description saisie "],
      ["action-address", "12 rue des Fleurs "],
      ["action-organizer", "Association locale "],
    ]) {
      const input = container.querySelector(`#${id}`) as HTMLInputElement;
      let typed = "";
      for (const character of value) {
        typed += character;
        await act(async () => { setControlValue(input, typed); });
        expect(input.value).toBe(typed);
      }
    }
    await act(async () => root.unmount());
  });

  it("opens confirmation after the same form is corrected", async () => {
    const { container, root } = renderHarness();
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    const organizerType = container.querySelector("#action-organizer-type") as HTMLSelectElement;
    const volunteersCount = container.querySelector("#action-volunteers-count") as HTMLInputElement;
    const retiredCount = container.querySelector("#action-retired-count") as HTMLInputElement;
    const childrenCount = container.querySelector("#action-children-count") as HTMLInputElement;
    const wasteKg = container.querySelector("#harvest-waste-recyclables-kg") as HTMLInputElement;
    const geometry = container.querySelector("#manual-drawing-control") as HTMLButtonElement;

    await act(async () => {
      submit.click();
      await Promise.resolve();
    });

    await act(async () => {
      setControlValue(organizerType, "association");
      setControlValue(volunteersCount, "15");
      setControlValue(retiredCount, "");
      setControlValue(childrenCount, "");
      setControlValue(wasteKg, "2");
      setControlValue(container.querySelector("#harvest-waste-glass-kg")!, "0");
      setControlValue(container.querySelector("#harvest-waste-household-kg")!, "0");
      geometry.click();
      await Promise.resolve();
    });

    await act(async () => {
      submit.click();
      await Promise.resolve();
    });

    expect(container.querySelector("#confirmation-state")?.textContent).toBe("open");
    expect(container.querySelector('[role="alert"]')).toBeNull();

    await act(async () => root.unmount());
  });

  it("runs application measurement validation even when the native range is invalid", async () => {
    const { container, root } = renderHarness();
    const form = container.querySelector("form") as HTMLFormElement;
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    const organizerType = container.querySelector("#action-organizer-type") as HTMLSelectElement;
    const volunteersCount = container.querySelector("#action-volunteers-count") as HTMLInputElement;
    const retiredCount = container.querySelector("#action-retired-count") as HTMLInputElement;
    const childrenCount = container.querySelector("#action-children-count") as HTMLInputElement;
    const wasteKg = container.querySelector("#harvest-waste-recyclables-kg") as HTMLInputElement;
    const geometry = container.querySelector("#manual-drawing-control") as HTMLButtonElement;

    await act(async () => {
      setControlValue(organizerType, "association");
      setControlValue(volunteersCount, "15");
      setControlValue(retiredCount, "0");
      setControlValue(childrenCount, "0");
      setControlValue(wasteKg, "-1");
      setControlValue(container.querySelector("#harvest-waste-glass-kg")!, "0");
      setControlValue(container.querySelector("#harvest-waste-household-kg")!, "0");
      geometry.click();
      await Promise.resolve();
    });

    expect(form.checkValidity()).toBe(false);

    await act(async () => {
      submit.click();
      await Promise.resolve();
    });

    expect(container.querySelector("#confirmation-state")?.textContent).toBe("closed");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("masses requises");

    await act(async () => root.unmount());
  });
});
