import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createInitialFormState, buildPreparationDataFromForm } from "../payload";
import { buildPublicActionPracticalInformation } from "@/lib/actions/participation/group-participation-public-projection";
import { ActionBeforeFormalitiesSection } from "./action-before-formalities-section";

vi.mock("../../action-creation-legal-panel", () => ({ ActionCreationLegalPanel: ({ actionId }: { actionId?: string | null }) => <div data-testid="formalities-panel">{actionId}</div> }));

describe("ActionBeforeFormalitiesSection", () => {
  it("retains the canonical formalities panel for the same action without a publication review", () => {
    const form = createInitialFormState("Organisateur");
    const markup = renderToStaticMarkup(<ActionBeforeFormalitiesSection form={form} actionId="action-42" updateField={vi.fn()} />);
    expect(markup).toContain('data-testid="formalities-panel">action-42');
    expect(markup).not.toContain("Vérifier et publier");
    expect(markup).not.toContain("Récapitulatif");
  });
  it("keeps private logistics out of the public projection after removing the preview", () => {
    const form = createInitialFormState("Organisateur");
    form.participantMessage = "Prévoyez une tenue adaptée.";
    form.safetyInstructions = "Restez en binôme.";
    form.logisticsNotes = "NOTE INTERNE NE PAS PUBLIER";
    const result = buildPublicActionPracticalInformation(buildPreparationDataFromForm(form));
    expect(result.participantMessage).toBe(form.participantMessage);
    expect(result.safetyInstructions).toBe(form.safetyInstructions);
    expect(JSON.stringify(result)).not.toContain(form.logisticsNotes);
  });
});
