import React, { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";

vi.mock("./essential-action-section", () => ({ EssentialActionSection: () => <div data-testid="essential-fields" /> }));
vi.mock("./terrain-action-section", () => ({ TerrainActionSection: ({ generatorContent }: { generatorContent?: React.ReactNode }) => <div data-testid="terrain-fields">{generatorContent}</div> }));
vi.mock("./team-logistics-section", () => ({ TeamLogisticsSection: () => <div data-testid="team-fields" /> }));
vi.mock("./action-before-formalities-section", () => ({ ActionBeforeFormalitiesSection: () => <div data-testid="formalities-fields">Formalités locales</div> }));
vi.mock("./preparation-planning-fields", () => ({ PreparationPlanningFields: () => <div data-testid="terrain-characteristics" /> }));
vi.mock("./preparation-accessibility-fields", () => ({ PreparationAccessibilityFields: () => <div data-testid="accessibility-fields" /> }));

import { ActionBeforeSectionedContent } from "./action-before-sectioned-content";

const sharedProps = {
  form: createInitialFormState("Alice", "action"),
  updateField: vi.fn(), updateFields: vi.fn(), userMetadata: { userId: "user-1" },
  showGroupJoinHelp: false, onToggleGroupJoinHelp: vi.fn(), invitationStatuses: [],
  validationIssues: [], validationIssueFields: [], errorMessage: null, guidedReadiness: "unknown" as const,
};

describe("unified pre-action form", () => {
  it.each(["definir", "preparer"] as const)("keeps all form sections available for the historical %s route", (activeSection) => {
    const props: ComponentProps<typeof ActionBeforeSectionedContent> = { ...sharedProps, activeSection, routePlanner: <div data-testid="inline-planner" /> };
    const markup = renderToStaticMarkup(<ActionBeforeSectionedContent {...props} />);
    expect(markup).toContain('data-testid="essential-fields"');
    expect(markup).toContain('data-testid="terrain-fields"');
    expect(markup).toContain('data-testid="team-fields"');
    expect(markup).toContain('data-testid="inline-planner"');
    expect(markup).toContain("Formalités locales");
    expect(markup).not.toContain("Vérifier et publier");
    expect(markup).not.toContain("Aperçu public bénévole");
    expect(markup).not.toContain("Suggestions facultatives");
    expect(markup).not.toContain("Récapitulatif");
    expect(markup.indexOf('data-testid="terrain-characteristics"')).toBeLessThan(markup.indexOf('data-testid="terrain-fields"'));
    expect(markup.indexOf('data-testid="accessibility-fields"')).toBeLessThan(markup.indexOf('data-testid="team-fields"'));
    expect(markup.match(/data-testid="formalities-fields"/g)).toHaveLength(1);
    expect(markup.indexOf('data-testid="team-fields"')).toBeLessThan(markup.indexOf('data-testid="formalities-fields"'));
    expect(markup.indexOf('data-testid="essential-fields"')).toBeLessThan(markup.indexOf('data-testid="terrain-fields"'));
    expect(markup.indexOf('data-testid="terrain-fields"')).toBeLessThan(markup.indexOf('data-testid="team-fields"'));
  });
  it("retains real submission errors without a review", () => {
    const markup = renderToStaticMarkup(<ActionBeforeSectionedContent {...sharedProps} activeSection="definir" errorMessage="Titre manquant" validationIssues={["Titre manquant", "Lieu manquant"]} />);
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Titre manquant");
    expect(markup).toContain("Lieu manquant");
  });
});
