import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpogomiPracticalInformation } from "./spogomi-practical-information";

describe("SpogomiPracticalInformation", () => {
  it("labels action guidance separately from missing verified SPOGOMI instructions", () => {
    const markup = renderToStaticMarkup(
      <SpogomiPracticalInformation
        startsAt="2027-05-01T08:00:00.000Z"
        endsAt={null}
        officialTimezone="Europe/Paris"
        locationLabel="Parc"
        lifecycleLabel="À venir"
        registrationLabel="Ouvert"
        resultsLabel="Indisponibles"
        practicalInformation={{
          meetingPoint: null,
          collectionZone: null,
          unfoldingMessage: null,
          recommendedMaterials: [],
          materialsProvided: [],
          safetyInstructions: null,
          actionSafetyInstructions: "Consigne publique de l’action associée.",
          organizationContact: null,
          assistanceProcedure: null,
          schedules: [],
        }}
      />,
    );

    expect(markup).toContain("Consignes de sécurité SPOGOMI");
    expect(markup).toContain("Consignes détaillées non communiquées");
    expect(markup).toContain("Consignes de l’action associée");
    expect(markup).toContain("Provenance : action associée");
    expect(markup).toContain("Consigne publique de l’action associée.");
  });

  it("renders published times for both divisions and their approved practical details", () => {
    const markup = renderToStaticMarkup(<SpogomiPracticalInformation
      startsAt="2027-05-01T08:00:00.000Z"
      endsAt="2027-05-01T12:00:00.000Z"
      officialTimezone="Europe/Paris"
      locationLabel="Parc synthétique"
      lifecycleLabel="À venir"
      registrationLabel="Ouvert"
      resultsLabel="Masqués"
      practicalInformation={{
        meetingPoint: "Entrée nord",
        collectionZone: "Parcours annoncé",
        unfoldingMessage: "Accueil puis consignes terrain.",
        recommendedMaterials: ["Gants", "Sac réutilisable"],
        materialsProvided: ["Pinces"],
        safetyInstructions: "Marcher sans courir.",
        actionSafetyInstructions: null,
        organizationContact: "Accueil de l’événement",
        assistanceProcedure: "Rejoindre le point d’accueil.",
        schedules: [
          { divisionId: "casual", divisionType: "casual", timezoneName: "Europe/Paris", officialStartAt: "2027-05-01T08:00:00.000Z", collectionLimitAt: "2027-05-01T09:00:00.000Z", sortingLimitAt: "2027-05-01T09:20:00.000Z", weighingStartAt: "2027-05-01T09:20:00.000Z", weighingEndAt: "2027-05-01T09:40:00.000Z" },
          { divisionId: "world", divisionType: "world_cup", timezoneName: "Europe/Paris", officialStartAt: "2027-05-01T08:00:00.000Z", collectionLimitAt: "2027-05-01T09:00:00.000Z", sortingLimitAt: "2027-05-01T09:20:00.000Z", weighingStartAt: "2027-05-01T09:20:00.000Z", weighingEndAt: "2027-05-01T09:40:00.000Z" },
        ],
      }}
    />);

    expect(markup).toContain("Horaires officiels par division");
    expect(markup).toContain("Casual");
    expect(markup).toContain("World Cup");
    expect(markup).toContain("Entrée nord");
    expect(markup).toContain("Gants");
    expect(markup).toContain("Pinces");
    expect(markup).toContain("Marcher sans courir.");
    expect(markup).toContain("Parcours annoncé");
  });
});
