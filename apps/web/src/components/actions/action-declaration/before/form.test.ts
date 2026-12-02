import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { ActionBeforeDeclarationForm } from "./form";
import { IdentityAndSharingSection } from "./identity-and-sharing-section";
import { PlannedActionSection } from "./planned-action-section";
import { PreparationAndSafetySection } from "./preparation-and-safety-section";
import { PreparationPlanningFields } from "./preparation-planning-fields";
import { ScheduleFields } from "./planned-action-schedule-fields";
import { createInitialFormState } from "../payload";
import { InterventionModeFields } from "./intervention-mode-fields";
import { TerrainActionSection } from "./terrain-action-section";
import { TeamLogisticsSection } from "./team-logistics-section";

describe("ActionBeforeDeclarationForm", () => {
  it("keeps advanced collection modes out of the standard optional route section", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.interventionMode = { version: "intervention-mode-v1", mode: "fixed_area" };
    const modeHtml = renderToStaticMarkup(React.createElement(InterventionModeFields, { form, updateFields: vi.fn() }));
    const html = renderToStaticMarkup(
      React.createElement(TerrainActionSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      }),
    );

    expect(modeHtml).toContain("Zone fixe");
    expect(modeHtml).toContain("Itinéraire");
    expect(modeHtml).toContain("Plusieurs groupes");
    expect(html).not.toContain('data-testid="intervention-mode-selector"');
    expect(html).not.toContain("Zone fixe : secteur et rendez-vous.");
    expect(html).toContain(">Décrire</button>");
    expect(html).toContain(">Importer GPX</button>");
    expect(html).toContain(">Ajouter une image</button>");
    expect(html).not.toContain("Coordonnées avancées");
    expect(html).not.toContain('data-testid="terrain-map-panel"');
  });

  it("shows a compact planned route preview only when a GPX trace is available", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.plannedRouteGpx = {
      files: [{ fileId: "planned-1", fileName: "boucle.gpx", provenance: "planned", segments: [{ traceIndex: 0, coordinates: [[2.3, 48.8], [2.31, 48.81]], distanceKm: 1, pointCount: 2, topology: "loop" }] }],
      observedDistanceKm: 1, pointCount: 2, segmentCount: 1, traceCount: 1,
      segmentTopologies: ["loop"], segmentDistancesKm: [1], segmentPointCounts: [2],
      provenance: "planned", gpxImportProvenance: "planned",
    } as NonNullable<typeof form.plannedRouteGpx>;
    const html = renderToStaticMarkup(React.createElement(TerrainActionSection, {
      form,
      updateField: vi.fn(),
      updateFields: vi.fn(),
      onEditDefinition: vi.fn(),
    }));

    expect(html).toContain("Parcours prévu");
    expect(html).toContain("Aperçu du parcours prévu");
    expect(html).not.toContain('id="before-departure-location"');
  });

  it("renders the lightweight pre-action form", () => {
    const html = renderToStaticMarkup(
      React.createElement(ActionBeforeDeclarationForm, {
        actorNameOptions: ["Aperçu local"],
        defaultActorName: "Aperçu local",
        userMetadata: {
          userId: "preview-local",
          username: "preview-local",
          displayName: "Aperçu local",
          email: undefined,
        },
        linkedEventId: undefined,
        initialRecordType: "action",
        isAuthenticated: true,
        onPassToComplete: () => undefined,
      } as ComponentProps<typeof ActionBeforeDeclarationForm>),
    );

    expect(html).toContain("Préparer une action future");
    expect(html).not.toContain('data-testid="before-action-stepper"');
    expect(html).not.toContain("Déclarer avant l&#x27;action");
    expect(html).not.toContain("Préparer le formulaire de groupe");
    expect(html).toContain("Enregistrer le brouillon");
    expect(html).not.toContain("Enregistrement privé.");
    expect(html).not.toContain("La publication reste explicite et ne crée jamais une seconde action.");
    expect(html.match(/data-testid="action-creation-action-bar"/g)).toHaveLength(1);
    expect(html.match(/type="submit"/g)).toHaveLength(1);
    expect(html).toContain("Organisation et comptes associés");
    expect(html).toContain("Type de structure");
    expect(html).toContain("Établissement scolaire ou universitaire");
    expect(html).toContain("Action prévue");
    expect(html).toContain("Préparer l’action");
    expect(html).toContain("Déchets attendus");
    expect(html).toContain("Déchets attendus");
    expect(html).toContain("Lieu d’action et point de rendez-vous");
    expect(html).not.toContain("Commune ou secteur d’intervention");
    expect(html).toContain("Boucle");
    expect(html).not.toContain("Zone cible prévue");
    expect(html).toContain('role="combobox"');
    expect(html).toContain("Bénévoles attendus (facultatif)");
    expect(html).toContain("Répartition facultative");
    expect(html).toContain("Enfants");
    expect(html).toContain("Adultes");
    expect(html).toContain("Retraités");
    expect(html).not.toContain("unités opérationnelles");
    expect(html).toContain("Message aux participants");
    expect(html).toContain("Notes logistiques internes");
    expect(html).toContain("Déroulement opérationnel");
    expect(html).toContain("Présentation");
    expect(html).toContain("Localisation et parcours");
    expect(html).toContain("Options avancées");
    expect(html).toContain("Bénévoles et informations pratiques");
    expect(html).not.toContain("Localisation du rendez-vous");
    expect(html).not.toContain("État de préparation");
    expect(html).not.toContain("Type d’action prévue");
    expect(html).toContain("Cleanwalk");
    expect(html).toContain("Plogging");
    expect(html).toContain('href="/signalement"');
    expect(html).toContain("Sélectionner");
    expect(html).toContain("Date et horaires");
    expect(html).not.toContain("Accueil des bénévoles au point de rendez-vous.");
    expect(html).not.toContain("Départ effectif après le rendez-vous.");
    expect(html).not.toContain("Début du créneau global");
    expect(html).not.toContain("Fin du créneau global");
    expect(html).toContain("Inscriptions des bénévoles");
    expect(html).toContain("Inviter des membres");
    expect(html).toContain("coordonnées facultatives");
    expect(html).toContain('class="cmm-disclosure"');
    expect(html).toContain('data-cmm-field-control="input"');
    expect(html).toContain('data-cmm-field-control="textarea"');
    expect(html).toContain('data-cmm-field-control="select"');
    expect(html).toContain("Obligatoire");
    expect(html).toContain('id="before-action-title"');
    expect(html).toContain('id="before-action-date"');
    expect(html).toContain('id="before-departure-location"');
    expect(html).toContain("Autoriser les demandes d&#x27;inscription");
    expect(html).not.toContain("Déchets collectés");
    expect(html).not.toContain("Photos de preuve");
    expect(html).not.toContain("Score d'impact");
    expect(html).not.toContain("Confirmer et publier");

    const presentationIndex = html.indexOf("Présentation");
    const scheduleIndex = html.indexOf("Date et horaires");
    const locationIndex = html.indexOf("Localisation et parcours");
    const practicalIndex = html.indexOf("Bénévoles et informations pratiques");
    expect(presentationIndex).toBeGreaterThan(-1);
    expect(scheduleIndex).toBeGreaterThan(presentationIndex);
    expect(locationIndex).toBeGreaterThan(scheduleIndex);
    expect(practicalIndex).toBeGreaterThan(locationIndex);
  });

  it("shows an explicit arrival only for point-to-point topology", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.routeTopology = "point_to_point";
    const html = renderToStaticMarkup(
      React.createElement(PlannedActionSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      }),
    );

    expect(html).toContain("Arrivée");
    expect(html).toContain('id="before-arrival-location"');
    expect(html).not.toContain("aucun point d’arrivée distinct n’est fabriqué");
  });

  it("does not invent a date or duration for a new action", () => {
    const html = renderToStaticMarkup(
      React.createElement(PlannedActionSection, {
        form: createInitialFormState("Aperçu local", "action"),
        updateField: vi.fn(),
        updateFields: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      }),
    );

    expect(html).toMatch(/id="before-action-date"[^>]*value=""/);
    expect(html).toMatch(/id="before-meeting-time"[^>]*value=""/);
    expect(html).toMatch(/id="before-departure-time"[^>]*value=""/);
    expect(html).toContain("Date et horaires");
    expect(html).not.toContain("Créneau global");
    expect(html).not.toContain("Fuseau horaire");
    expect(html).not.toContain('type="range"');
    expect(html).toContain('id="before-duration-minutes-hours"');
    expect(html).toContain('id="before-duration-minutes-minutes"');
    expect(html).not.toContain("Stockage précis ; affichage métier");
  });

  it("keeps existing global-hour values editable in a collapsed legacy panel", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.eventStartTime = "25:00";
    form.eventEndTime = "10:00";
    const html = renderToStaticMarkup(
      React.createElement(ScheduleFields, {
        form,
        updateField: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      }),
    );

    expect(html).toContain("Créneau global enregistré");
    expect(html).toContain('id="before-action-event-start"');
    expect(html).toContain('value="25:00"');
    expect(html).toContain('id="before-action-event-end"');
  });

  it("keeps expected waste optional and derives safety guidance from the catalog", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.durationMinutes = "60";
    form.wasteCategories = ["broken_glass"];
    const html = renderToStaticMarkup(
      React.createElement(PlannedActionSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      }),
    );

    const terrainHtml = renderToStaticMarkup(React.createElement(PreparationPlanningFields, {
      form,
      updateField: vi.fn(),
      validationIssueFields: [],
      embedded: true,
    }));
    expect(terrainHtml).toContain("1 sélectionnée(s)");
    expect(terrainHtml).toContain("Type de zone");
    expect(terrainHtml).toContain("Difficulté");
    expect(terrainHtml).toContain("Gants anti-coupure et contenant rigide adapté");
    expect(terrainHtml).toContain("Balisser ou signaler la zone si la collecte n&#x27;est pas sûre.");
    expect(html).toMatch(/id="before-duration-minutes-hours"[^>]*value="1"/);
    expect(html).toMatch(/id="before-duration-minutes-minutes"[^>]*value="0"/);
    expect(html).not.toContain("Stockage précis ; affichage métier");
    expect(html).not.toContain("affichage métier");
    expect((terrainHtml.match(/Déchets attendus/g) ?? []).length).toBe(1);
  });

  it("renders compact terrain, safety and practical preparation groups", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.wasteCategories = ["broken_glass"];
    form.safetyInstructions = "Rester en groupe.";
    form.materialsProvided = "Pinces disponibles.";
    form.suggestedMaterials = ["gloves", "grabbers"];
    form.recommendedMaterials = "Prévoir de l'eau.";
    form.equipmentInventory = { glovesPairs: 0, garbageBags: 6, firstAidKitAvailable: true };
    form.refreshmentsProvided = { waterDuringAction: true, snackAfterAction: true };
    form.accessibilityStatus = "conditions_reported";
    form.accessibility = "Accès par la rue latérale.";
    form.preparationChecklist[0] = { ...form.preparationChecklist[0], checked: true };
    form.logisticsNotes = "Prévoir un lieu de repli.";
    form.participantMessage = "Prévenir les bénévoles de la tenue requise.";
    form.operationalRoute = { routes: [] } as never;

    const html = renderToStaticMarkup(
      React.createElement(PreparationAndSafetySection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
      }),
    );

    const terrainIndex = html.indexOf("Terrain");
    const securityIndex = html.indexOf("Sécurité</h4>");
    const materialIndex = html.indexOf("Matériel");
    const accessibilityIndex = html.indexOf("Accessibilité");
    const practicalIndex = html.indexOf("Informations pratiques");
    const logisticsIndex = html.indexOf("Déroulement opérationnel");
    expect(terrainIndex).toBeGreaterThan(-1);
    expect(securityIndex).toBeGreaterThan(-1);
    expect(securityIndex).toBeGreaterThan(terrainIndex);
    expect(materialIndex).toBeGreaterThan(securityIndex);
    expect(accessibilityIndex).toBeGreaterThan(materialIndex);
    expect(practicalIndex).toBeGreaterThan(accessibilityIndex);
    expect(logisticsIndex).toBeGreaterThan(practicalIndex);
    expect(html).toContain("Guide de sécurité et de collecte");
    expect(html).toContain("Consulter le guide complet");
    expect(html).toContain("Gants anti-coupure et contenant rigide adapté");
    expect(html).toContain("bonbonnes et récipients sous pression");
    expect(html).toContain("Balisser");
    expect(html).toContain("Consignes particulières");
    expect(html).toContain("Matériel ou contribution annoncée sur place");
    expect(html).toContain("Autre matériel (facultatif)");
    expect(html).toContain("Précisions d&#x27;accessibilité");
    expect(html).toContain("Déroulement opérationnel");
    expect(html).toContain('class="cmm-disclosure"');
    expect(html).toContain("Notes logistiques internes");
    expect(html).toContain("Message aux participants");
    expect(html).toContain("Prévenir les bénévoles de la tenue requise.");
    expect(html).not.toContain("Bon à savoir");
    expect(html).not.toContain("Ce pré-formulaire ne comprend pas de tracé GPS");
    expect(html).not.toContain("min-h-[132px]");
    expect(html).toContain('data-cmm-field-control="textarea"');
    expect(html).toContain('data-cmm-field-control="select"');
    expect(html).toContain("Équipements quantifiables");
    expect(html).toContain("Paires de gants");
    expect(html).toContain("Convivialité");
    expect(html).toContain('data-testid="preparation-equipment-summary"');
    expect(html).not.toContain("Aperçu déclaré");
  });

  it("keeps historical preparation values editable in the team section", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.volunteersCount = "12";
    form.participantMessage = "Merci d’arriver dix minutes avant.";
    form.plannedObjective = "nettoyage";
    form.placeType = "Bois/Parc/Jardin/Square/Sentier";
    form.estimatedDifficulty = "moderee";
    form.wasteCategories = ["broken_glass"];

    const html = renderToStaticMarkup(
      React.createElement(PreparationPlanningFields, {
        form,
        updateField: vi.fn(),
        validationIssueFields: [],
      }),
    );

    expect(html).not.toContain('id="before-volunteers-count"');
    expect(html).not.toContain("Type d’action prévue");
    expect(html).not.toContain('id="before-action-objective"');
    expect(html).not.toContain("Merci d’arriver dix minutes avant.");
    expect(html).toContain("À identifier");
    expect(html).toContain("Bois/Parc/Jardin/Square/Sentier");
    expect(html).toContain("Modérée");
    expect(html).toContain("Gants anti-coupure et contenant rigide adapté");
  });

  it("keeps historical accessibility text visible when no status has been selected", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.accessibility = "Description historique à conserver.";

    const html = renderToStaticMarkup(
      React.createElement(PreparationAndSafetySection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
      }),
    );

    expect(html).toContain("Description historique à conserver.");
    expect(html).toContain("Précisions d&#x27;accessibilité");
    expect(html).toContain("Aucune catégorie sûre n’est déclarée pour cette action.");
  });

  it("keeps a length error beside an overlong legacy value", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.safetyInstructions = "x".repeat(2001);

    const html = renderToStaticMarkup(
      React.createElement(PreparationAndSafetySection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
      }),
    );

    expect(html).toContain("2001/2000 caractères");
    expect(html).toContain("Les consignes particulières dépasse la limite de 2000 caractères.");
    expect(html).toContain('aria-invalid="true"');
  });

  it("labels a typed rendez-vous without coordinates as a free non-geolocated address", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.departureLocationLabel = "Entrée non répertoriée";
    form.latitude = "";
    form.longitude = "";
    const html = renderToStaticMarkup(
      React.createElement(PlannedActionSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      }),
    );

    expect(html).toMatch(/<p\b[^>]*role="status"[^>]*>Adresse sans coordonnées<\/p>/);
  });

  it("keeps the authenticated creator read-only and separates co-organizers from participants", () => {
    const form = createInitialFormState("legacy-alias", "action");
    form.organizerType = "association";
    form.organizerAccounts = "user-organizer, user-organizer";
    form.participantAccounts = ["user-participant", "user-participant"];

    const html = renderToStaticMarkup(
      React.createElement(IdentityAndSharingSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        userMetadata: {
          userId: "user-creator",
          displayName: "Maxence",
          handle: "maxence_deroome",
        },
        showGroupJoinHelp: false,
        onToggleGroupJoinHelp: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      } as ComponentProps<typeof IdentityAndSharingSection>),
    );

    expect(html).toContain('data-clerk-user-id="user-creator"');
    expect(html).toContain('data-clerk-user-id="user-creator">Maxence</span>');
    expect(html).toContain("@maxence_deroome");
    expect(html).toContain("Organisateurs associés");
    expect(html).toContain("Inscriptions des bénévoles");
    expect(html).toContain("Inviter des membres");
    expect(html).toContain("Autoriser les demandes d&#x27;inscription");
    expect(html).toContain("Invitation après publication · présence non confirmée.");
    expect(html).toContain("Rechercher");
    expect(html).toContain('type="search"');
    expect(html).not.toContain('value="legacy-alias"');
    expect(html).not.toContain("actorNameOptions");
  });

  it("regroups organizer, registration and operational preparation in one team section", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.organizerType = "association";
    form.organizerName = "Association locale";
    form.participantAccounts = ["user-accepted"];
    form.groupJoinEnabled = false;
    form.accessibilityStatus = "not_evaluated";
    const html = renderToStaticMarkup(
      React.createElement(TeamLogisticsSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        userMetadata: { userId: "user-creator", displayName: "Maxence" },
        showGroupJoinHelp: false,
        onToggleGroupJoinHelp: vi.fn(),
        invitationStatuses: [
          { userId: "user-accepted", status: "accepted" },
          { userId: "user-refused", status: "rejected" },
          { userId: "user-withdrawn", status: "withdrawn" },
        ],
        validationIssueFields: [],
      }),
    );

    expect(html.indexOf("Coordination et partenaires")).toBeLessThan(html.indexOf("Invitations"));
    expect(html.indexOf("Invitations")).toBeLessThan(html.indexOf("Matériel avancé"));
    expect(html.indexOf("Matériel avancé")).toBeLessThan(html.indexOf("Sécurité et accessibilité"));
    expect(html.indexOf("Sécurité et accessibilité")).toBeLessThan(html.indexOf("Logistique et checklist"));
    expect(html.indexOf("Partenaires et comptes associés")).toBeLessThan(html.indexOf("Inscriptions des bénévoles"));
    expect(html).toContain("Acceptée");
    expect(html).toContain("Refusée");
    expect(html).toContain("Retirée");
    expect(html).toContain("Invitation après publication · présence non confirmée.");
    expect(html).toContain("Non évaluée");
    expect(html).toContain('id="team-logistics-safety"');
    expect(html).toContain("Notes logistiques internes");
    expect(html).toContain("Déroulement opérationnel");
    expect(html).not.toContain('id="before-organizer-structure"');
    expect(html).not.toContain('id="before-volunteers-count"');
    expect(html).not.toContain("Visibilité de l’action");
  });

  it.each([
    [false, [], "Facultatif"],
    [false, ["user-one"], "1 membre"],
    [true, [], "Facultatif"],
    [true, ["user-one", "user-two"], "2 membres"],
  ] as const)("keeps public requests and pre-registered members independent (%s / %s)", (groupJoinEnabled, participantAccounts, countLabel) => {
    const form = createInitialFormState("legacy-alias", "action");
    form.groupJoinEnabled = groupJoinEnabled;
    form.participantAccounts = [...participantAccounts];

    const html = renderToStaticMarkup(
      React.createElement(IdentityAndSharingSection, {
        form,
        updateField: vi.fn(),
        updateFields: vi.fn(),
        userMetadata: { userId: "user-creator", displayName: "Maxence" },
        showGroupJoinHelp: false,
        onToggleGroupJoinHelp: vi.fn(),
        hasAttemptedSubmit: false,
        validationIssueFields: [],
      } as ComponentProps<typeof IdentityAndSharingSection>),
    );

    expect(html).toContain('id="before-group-join-enabled"');
    expect(html).toContain('for="before-group-join-enabled"');
    expect(html).toContain(countLabel);
    expect(html).toContain("Ouverture après publication.");
    expect(html).toContain("Invitation après publication · présence non confirmée.");
  });
});
