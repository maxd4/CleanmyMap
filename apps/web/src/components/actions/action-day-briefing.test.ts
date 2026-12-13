import { describe, expect, it } from "vitest";
import { buildActionDayBriefingText } from "./action-day-briefing";
import type { ActionDayBriefing } from "@/lib/actions/day-briefing-http";

const briefing = {
  actionId: "action-1",
  access: "confirmed_volunteer",
  action: {
    title: "Cleanwalk",
    actionDate: "2026-10-18",
    meetingTime: "10:00",
    eventStartTime: "10:00",
    eventEndTime: null,
    meetingPoint: "Place centrale",
    locationLabel: "Berges",
    organizerLabel: "Collectif local",
    participantMessage: "Prendre de l'eau",
    safetyInstructions: "Gants obligatoires",
    recommendedMaterials: "Gants",
    materialsProvided: null,
    equipmentProvided: [],
    equipmentNotProvided: ["Paires de gants : aucune unité fournie"],
    refreshmentsProvided: ["Eau fournie pendant l'action"],
    accessibility: null,
    route: { topology: "loop", departureLabel: "Place centrale", arrivalLabel: null, hasSelectedOperationalRoute: false, groups: [], targetDistanceKm: null, networkDistanceKm: null },
    volunteerChecklist: {
      toBring: [],
      weatherRecommendations: [],
      provided: [],
      weatherStatus: "unavailable",
      weatherState: "idle",
      weatherMessage: "",
      staffing: { source: "unknown", count: null, label: "Effectif exploitable non renseigné" },
      insufficiencies: [],
    },
  },
} as unknown as ActionDayBriefing;

describe("action day briefing projection", () => {
  it("includes the active operational trace per group in the copied briefing", () => {
    const text = buildActionDayBriefingText({ ...briefing, action: { ...briefing.action, route: { ...briefing.action.route, groups: [{ routeId: "route-1", groupIndex: 1, coordinates: [[48.85, 2.35], [48.86, 2.36]], meetingPoint: { coordinates: [48.855, 2.355], cumulativeDistanceKm: 0.67, progress: 0.5, estimatedDurationMinutes: 18, provenance: "final_geometry_midpoint" } }] } } });
    expect(text).toContain("Groupe 1 — départ 48.85000, 2.35000 ; arrivée 48.86000, 2.36000 (tracé planifié)");
    expect(text).toContain("rendez-vous intermédiaire 48.85500, 2.35500");
  });
  it("contains practical public data and no private preparation notes", () => {
    const text = buildActionDayBriefingText(briefing);
    expect(text).toContain("Place centrale");
    expect(text).toContain("Gants obligatoires");
    expect(text).not.toContain("Paires de gants : 0");
    expect(text).not.toContain("Équipements déclarés");
    expect(text).toContain("Équipements non fournis : Paires de gants : aucune unité fournie");
    expect(text).toContain("Eau fournie pendant l'action");
    expect(text).not.toContain("notes");
    expect(text).not.toContain("actionId");
    expect(text).not.toContain("météo");
    expect(text).toContain("Règles essentielles");
    expect(text).toContain("ne jamais aller sur la chaussée");
    expect(text).toContain("bonbonnes et récipients sous pression");
    expect(text).toContain("Gants obligatoires");
  });

  it("includes weather only after a successful explicit forecast request", () => {
    const withWeather = {
      ...briefing,
      action: {
        ...briefing.action,
        volunteerChecklist: {
          ...briefing.action.volunteerChecklist,
          weatherState: "success",
          weatherRecommendations: [{ key: "rain", label: "Prévoir une veste imperméable", detail: null, provenance: ["weather_forecast"] }],
        },
      },
    } as ActionDayBriefing;

    expect(buildActionDayBriefingText(withWeather)).toContain("Checklist — météo : Prévoir une veste imperméable");
  });

  it("projects preparation status counts and missing information without private notes or checklist labels", () => {
    const text = buildActionDayBriefingText({
      ...briefing,
      action: {
        ...briefing.action,
        preparationReadiness: {
          confirmedChecks: 2,
          unconfirmedChecks: 3,
          missingInformation: ["Point de rendez-vous", "Consignes opérationnelles"],
        },
        logisticsNotes: "PRIVATE_INTERNAL_NOTE",
        preparationChecklist: [{ key: "private-key", label: "PRIVATE_CHECK_LABEL", checked: false }],
      },
    } as ActionDayBriefing);

    expect(text).toContain("Préparation déclarée : 2 contrôle(s) confirmé(s) · 3 à confirmer");
    expect(text).toContain("Informations à compléter : Point de rendez-vous, Consignes opérationnelles");
    expect(text).not.toContain("PRIVATE_INTERNAL_NOTE");
    expect(text).not.toContain("PRIVATE_CHECK_LABEL");
  });

  it("uses the catalog categories in the copyable guide and remains useful for legacy actions", () => {
    const categorized = buildActionDayBriefingText({
      ...briefing,
      action: { ...briefing.action, wasteCategories: ["sharps", "plastic"] },
    } as ActionDayBriefing);
    expect(categorized).toContain("Plastique :");
    expect(categorized).toContain("Seringue ou aiguille à risque");
    expect(categorized).toContain("Ne pas toucher");

    const legacy = buildActionDayBriefingText(briefing);
    expect(legacy).toContain("Aucune catégorie sûre n’est déclarée");
    expect(legacy).not.toContain("recommandations de préparation");
  });
});
