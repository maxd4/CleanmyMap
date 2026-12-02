import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";
import type { FormState } from "../model";
import { EssentialActionSection } from "./essential-action-section";

function renderEssential(form: FormState) {
  return renderToStaticMarkup(
    React.createElement(EssentialActionSection, {
      form,
      updateField: vi.fn(),
      updateFields: vi.fn(),
      hasAttemptedSubmit: false,
      validationIssueFields: [],
      userMetadata: { userId: "user-1", displayName: "Alice" },
      showGroupJoinHelp: false,
      onToggleGroupJoinHelp: vi.fn(),
    }),
  );
}

describe("EssentialActionSection", () => {
  it("keeps the first section focused on editable essentials", () => {
    const form = {
      ...createInitialFormState("Alice"),
      actionTitle: "Nettoyage du quai",
      shortDescription: "Ramassage local",
      plannedObjective: "nettoyage" as const,
      communeZoneLabel: "Paris 15e",
      actionDate: "2026-10-12",
      meetingTime: "09:00",
      departureTime: "09:15",
      durationMinutes: "60",
      departureLocationLabel: "Quai nord",
    };
    const markup = renderEssential(form);

    expect(markup).toContain("Titre de l’action");
    expect(markup).toContain("Description courte");
    expect(markup).toContain("Type d’action");
    expect(markup).toContain("Cleanwalk");
    expect(markup).toContain("Plogging");
    expect(markup).toContain("Lieu propre");
    expect(markup).toContain('href="/signalement"');
    expect(markup).toContain("Date prévue");
    expect(markup).toContain("Heure de rendez-vous");
    expect(markup).toContain("Heure de départ");
    expect(markup).toContain("Durée estimée");
    expect(markup).toContain("Lieu d’action et point de rendez-vous");
    expect(markup).toContain('id="before-duration-minutes-hours"');
    expect(markup).toContain('id="before-duration-minutes-minutes"');
    expect(markup).not.toContain("Commune ou secteur");
    expect(markup).not.toContain("Fuseau horaire");
    expect(markup).not.toContain("Créneau global");
    expect(markup).not.toContain('type="range"');
    expect(markup).not.toContain('id="before-latitude"');
    expect(markup).not.toContain('id="before-longitude"');
    expect(markup).toContain('id="before-volunteers-count"');
    expect(markup).toContain('data-testid="expected-participants-total">0</output>');
    expect(markup).not.toContain('id="before-volunteers-count" type="number"');
    expect(markup).not.toContain('data-testid="intervention-mode-selector"');
    expect(markup).toContain("Organisation");
    expect(markup).toContain("Visibilité");
    expect(markup).not.toContain("Les informations essentielles");
    expect(markup).not.toContain("Identité de l’action");
    expect(markup).not.toContain("Mode de collecte</h4>");
    expect(markup).not.toContain("Difficulté");
  });

  it("keeps hidden legacy schedule values and validates the arrival in the first step", () => {
    const form = {
      ...createInitialFormState("Alice"),
      actionTitle: "Nettoyage du quai",
      actionDate: "2026-10-12",
      meetingTime: "09:00",
      departureTime: "09:15",
      durationMinutes: "60",
      eventStartTime: "08:30",
      eventEndTime: "11:00",
      departureLocationLabel: "Quai nord",
      routeTopology: "point_to_point" as const,
      arrivalLocationLabel: "Place de la République",
    };
    const markup = renderEssential(form);

    expect(markup).toContain('id="before-action-event-start"');
    expect(markup).toContain('id="before-action-event-end"');
    expect(markup).toContain('>Créneau global enregistré</span>');
    expect(markup).toContain('id="before-arrival-location"');
    expect(markup).not.toContain("aucune arrivée pour une boucle");
  });
});
