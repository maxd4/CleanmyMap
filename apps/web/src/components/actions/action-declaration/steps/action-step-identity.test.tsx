import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import {
  ORGANIZER_DIRECTORY,
} from "@/lib/actions/association-options";
import { getStaticOrganizerSuggestions } from "@/lib/actions/organizer-directory-registry";
import { ORGANIZER_TYPE_VALUES } from "@/lib/actions/organizer-type";
import { createInitialFormState } from "../payload";
import { ActionStepIdentity } from "./action-step-identity";

function readableMarkup(html: string): string {
  return html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
}

function renderIdentity(
  form: ComponentProps<typeof ActionStepIdentity>["form"],
  userMetadata: ComponentProps<typeof ActionStepIdentity>["userMetadata"] = {
    userId: "preview-local",
  },
  mode: ComponentProps<typeof ActionStepIdentity>["mode"] = "all",
): string {
  return readableMarkup(renderToStaticMarkup(
    React.createElement(ActionStepIdentity, {
      form,
      updateField: () => undefined,
      updateFields: () => undefined,
      userMetadata,
      recordType: form.recordType,
      hasAttemptedSubmit: false,
      mode,
    } as ComponentProps<typeof ActionStepIdentity>),
  ));
}

describe("ActionStepIdentity", () => {
  it("shows manual members without exposing the publication control in the complete form", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.associationName = "Action spontanée";
    form.participantAccounts = ["user-manual-1"];

    const html = renderIdentity(form, {
      userId: "preview-local",
      username: "preview-local",
      displayName: "Aperçu local",
    });

    expect(html).toContain("Comptes participants identifiés");
    expect(html).toContain("Type de structure");
    expect(html).toContain("Association étudiante");
    expect(html).toContain("user-manual-1");
    expect(html).not.toContain("Ouvrir le formulaire de groupe");
    expect(html).not.toContain("Publier en tant que formulaire de groupe");
  });

  it("keeps clean-place out of the action entry form", () => {
    const form = createInitialFormState("Aperçu local", "clean_place");
    const html = renderIdentity(form);

    expect(html).not.toContain("Type d&#x27;action");
    expect(html).not.toContain("Action terrain");
    expect(html).not.toContain("Lieu propre");
    expect(html).not.toContain("Partenaires et origine de l’initiative");
  });

  it("offers declarative organizational relations without treating them as accounts", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.organizerType = "association";
    const html = renderIdentity(form);
    expect(html).toContain("Partenaires et origine de l’initiative");
    expect(html).toContain("ni droit d’accès");
    expect(html).toContain("Ajouter un partenaire");
  });

  it("shows the optional direct collaboration declaration only for a selected non-spontaneous action organizer", () => {
    const form = createInitialFormState("Aperçu local", "action");
    expect(renderIdentity(form)).not.toContain("collaboration directe avec CleanMyMap");
    form.organizerType = "association";
    const html = renderIdentity(form);
    expect(html).toContain("Collaboration directe avec CleanMyMap");
    expect(html).toContain("Cette déclaration seule ne rend aucun lien public");
    form.organizerType = "spontaneous";
    expect(renderIdentity(form)).not.toContain("Collaboration directe avec CleanMyMap");
  });

  it("shows the English declaration copy when the action step locale is English", () => {
    const form = createInitialFormState("Local preview", "action");
    form.organizerType = "association";
    const html = readableMarkup(renderToStaticMarkup(React.createElement(ActionStepIdentity, {
      form, updateField: () => undefined, updateFields: () => undefined,
      userMetadata: { userId: "preview-local" }, recordType: "action", locale: "en",
    })));
    expect(html).toContain("Direct collaboration with CleanMyMap");
    expect(html).toContain("This declaration alone does not publish a relationship");
  });

  it("keeps an ambiguous historical collection place visible until explicit reclassification", () => {
    const form = createInitialFormState("Aperçu local", "action");
    const blankHtml = renderIdentity(form);

    expect(blankHtml).toContain("Type d’environnement non renseigné");
    expect(blankHtml).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Type d’environnement non renseigné<\/button>/);

    form.placeType = "Bois/Parc/Jardin/Square/Sentier";
    const selectedHtml = renderIdentity(form);
    expect(selectedHtml).toContain("Valeur historique conservée");
    expect(selectedHtml).toContain("Bois/Parc/Jardin/Square/Sentier");
    expect(selectedHtml).not.toMatch(/<button[^>]*aria-pressed="true"[^>]*>Rues &amp; espaces urbains/);
  });

  it("keeps Monument as a distinct editable historical value", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.placeType = "Monument";

    const html = renderIdentity(form);

    expect(html).toContain("Monument");
    expect(html).toContain("Valeur historique conservée");
    expect(html).toContain("Monument");
    expect(html).toContain("Type d’environnement non renseigné");
  });

  it("explains the unified action time and event window", () => {
    const form = createInitialFormState("Aperçu local", "action");
    const html = renderIdentity(form);

    expect(html).toContain("Participants & temps d’action");
    expect(html).toContain("Durée estimée");
    expect(html).toContain("Début de l’événement");
    expect(html).toContain("Fin de l’événement");
  });

  it.each([
    ["explicit school context", { actionContext: "school" as const }],
    [
      "suggested school context",
      { volunteersCount: "3", childrenCount: "3", retiredCount: "0" },
    ],
  ])("shows school safety guidance for %s", (_label, overrides) => {
    const form = createInitialFormState("Aperçu local", "action");
    Object.assign(form, overrides);

    const html = renderIdentity(form, undefined, "participants");

    expect(html).toContain('href="/learn/ecole"');
    expect(html).toContain("Élèves encadrés par des adultes");
    expect(html).toContain("déchets ordinaires");
    expect(html).toContain("mégots et objets dangereux");
    expect(html).toContain("gants, pinces et sacs adaptés");
  });

  it("renders one accessible organizer combobox per organizer type", () => {
    for (const organizerType of ORGANIZER_TYPE_VALUES) {
      const form = createInitialFormState("Aperçu local", "action");
      form.organizerType = organizerType;
      form.associationName = organizerType === "spontaneous" ? "Action spontanée" : "";
      form.organizerName = "";

       const html = renderIdentity(form);

      expect(html).toContain('role="combobox"');
      expect(html).toMatch(new RegExp(`<input[^>]*(?:value="${organizerType}"[^>]*checked=""|checked=""[^>]*value="${organizerType}")`));
      if (organizerType === "spontaneous") {
        expect(html).toContain("Sélectionner un compte utilisateur");
        expect(html).not.toContain('value="Aperçu local"');
      } else {
        expect(getStaticOrganizerSuggestions(organizerType).every((entry) => entry.organizerType === organizerType)).toBe(true);
        expect(html).not.toContain("World Cleanup Day France");
      }
    }
  });

  it.each(ORGANIZER_TYPE_VALUES)("shows the conditional identity and relations fields for %s", (organizerType) => {
    const form = createInitialFormState("Aperçu local", "action");
    form.organizerType = organizerType;
    form.organizerName = "Nom de test";
    form.associationName = organizerType === "spontaneous" ? "Action spontanée" : "Nom de test";
    const html = renderIdentity(form);

    expect(html).toMatch(new RegExp(`<input[^>]*(?:value="${organizerType}"[^>]*checked=""|checked=""[^>]*value="${organizerType}")`));
    if (organizerType === "spontaneous") {
      expect(html).not.toContain("Partenaires et origine de l’initiative");
    } else {
      expect(html).toContain("Partenaires et origine de l’initiative");
      expect(html).toContain("Origines descriptives facultatives des participants");
    }
    if (organizerType === "collective") expect(html).toContain("sans le présenter comme une association constituée");
    if (organizerType === "school") expect(html).toContain("Aucun participant mineur n’est requis");
  });

  it("keeps populated relations visible after switching to spontaneous so they are not silently dropped", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.organizerType = "spontaneous";
    form.organizationalRelations = {
      partners: [{ organizerType: "association", name: "Association partenaire", role: "material" }],
    };

    const html = renderIdentity(form);

    expect(html).toContain("Partenaires et origine de l’initiative");
    expect(html).toContain("Association partenaire");
    expect(html).toContain("prêt de matériel");
  });

  it("keeps the date slot and co-organizer picker stable across organizer types", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.actionDate = "2026-11-15";
    form.organizerAccounts = "user-organizer";

    const associationHtml = renderIdentity(form);
    form.organizerType = "spontaneous";
    const spontaneousHtml = renderIdentity(form);

    for (const html of [associationHtml, spontaneousHtml]) {
      expect(html).toContain('id="action-action-date"');
      expect(html).toContain('value="2026-11-15"');
      expect(html).toContain("Comptes coorganisateurs");
      expect((html.match(/id="action-action-date"/g) ?? []).length).toBe(1);
    }
  });

  it("shows national structures without a false Paris location and keeps a legacy value readable", () => {
    const nationalEntry = ORGANIZER_DIRECTORY.find(
      (entry) => entry.organizerType === "association" && entry.geographicScope === "national",
    );
    expect(nationalEntry).toBeDefined();

    const nationalForm = createInitialFormState("Aperçu local", "action");
    nationalForm.organizerType = "association";
    nationalForm.associationName = nationalEntry!.value;
    nationalForm.organizerName = nationalEntry!.name;
    const nationalHtml = renderIdentity(nationalForm);

    expect(nationalHtml).toContain(nationalEntry!.name);

    const legacyForm = createInitialFormState("Aperçu local", "action");
    legacyForm.organizerType = "association";
    legacyForm.associationName = "Paris Clean Walk";
    legacyForm.organizerName = "Paris Clean Walk";
    const legacyHtml = renderIdentity(legacyForm);

    expect(legacyHtml).toContain('value="Paris Clean Walk"');
  });

  it("uses the same combobox for companies and free names", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.organizerType = "company";
    form.associationName = "Entreprise";
    form.organizerName = "Entreprise - ACME";

    const html = renderIdentity(form);

    expect(html).toContain('role="combobox"');
    expect(html).toContain('value="Entreprise - ACME"');
    expect(html).not.toContain("World Cleanup Day France");
  });

  it("does not expose a Solo/Duo/Trio selector for spontaneous actions", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.organizerType = "spontaneous";
    form.associationName = "Action spontanée";
    form.organizerName = "";
    form.volunteersCount = "3";

    const html = renderIdentity(form);

    expect(html).toContain('role="combobox"');
    expect(html).not.toContain("Solo");
    expect(html).not.toContain("Duo");
    expect(html).not.toContain("Trio");
    expect(html).not.toContain("Quintet");
  });

  it("keeps each compact mode limited to its responsibility", () => {
    const form = createInitialFormState("Aperçu local", "action");

    const actionHtml = renderIdentity(form, undefined, "action");
    expect(actionHtml).toContain("Date de l’action");
    expect(actionHtml).toContain("Type de structure");
    expect(actionHtml).not.toContain("Enfants");

    const participantsHtml = renderIdentity(form, undefined, "participants");
    expect(participantsHtml).toContain("Nombre total de participants");
    expect(participantsHtml).toContain("Composition du groupe");
    expect(participantsHtml).toContain("Enfants");
    expect(participantsHtml).toContain("Retraités");
    expect(participantsHtml).toContain("Adultes calculés automatiquement");
    expect(participantsHtml).not.toContain('id="action-adult-count"');
    expect(participantsHtml).not.toContain("Date de l’action");

    const durationHtml = renderIdentity(form, undefined, "duration");
    expect(durationHtml).toContain("Durée estimée");
    expect(durationHtml).not.toContain("Rendez-vous · début");

    const timeHtml = renderIdentity(form, undefined, "time");
    expect(timeHtml).toContain("Rendez-vous · début");
    expect(timeHtml).not.toContain("Durée d’action (min)");
  });

  it("renders adults as a derived value without an editable field", () => {
    const form = createInitialFormState("Aperçu local", "action");
    form.volunteersCount = "12";
    form.childrenCount = "1";
    form.retiredCount = "0";

    const html = renderIdentity(form, undefined, "participants");

    expect(html).toContain("11 adultes calculés automatiquement");
    expect(html).not.toContain('id="action-adult-count"');
  });

  it("composes organizer, participants and collection modes without cross-rendering", () => {
    const form = createInitialFormState("Aperçu local", "action");

    const organizationHtml = renderIdentity(form, undefined, "organization");
    expect(organizationHtml).toContain("Comptes organisateurs");
    expect(organizationHtml).toContain("Participants identifiés ; présence à confirmer.");
    expect(organizationHtml).not.toContain("Environnement de collecte");

    const collectionHtml = renderIdentity(form, undefined, "collection");
    expect(collectionHtml).toContain("Environnement de collecte");
    expect(collectionHtml).not.toContain("Comptes organisateurs");
    expect(collectionHtml).not.toContain("Ajoutez les participants connus");

    const detailsHtml = renderIdentity(form, undefined, "details");
    expect(detailsHtml).toContain("Comptes organisateurs");
    expect(detailsHtml).toContain("Environnement de collecte");
  });
});
