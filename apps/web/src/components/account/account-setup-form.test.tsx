import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const controllerState = vi.hoisted(() => ({
  currentStep: "identity" as "identity" | "usage" | "location",
  locale: "fr" as "fr" | "en",
  visitedSteps: new Set(["identity"] as ("identity" | "usage" | "location")[]),
  savedPersistenceSteps: new Set<string>(),
}));

vi.mock("./use-account-setup-controller", () => ({
  useAccountSetupController: () => ({
    currentStep: controllerState.currentStep,
    visitedSteps: controllerState.visitedSteps,
    savedPersistenceSteps: controllerState.savedPersistenceSteps,
    isLoaded: true,
    clerkReachable: true,
    user: { id: "user_1" },
    locale: controllerState.locale,
    profileOptions: ["benevole", "coordinateur", "scientifique", "entreprise"],
    selectedProfile: "benevole",
    selectedDisplayMode: "sobre",
    residence: null,
    work: null,
    residenceEnabled: false,
    workEnabled: false,
    noneSelected: true,
    isSaving: false,
    isDirty: false,
    error: null,
    firstName: "Ada",
    lastName: "Lovelace",
    firstNameError: null,
    lastNameError: null,
    profileError: null,
    locationError: null,
    displayNameMode: "pseudo",
    ageBand: "unknown",
    publicDisplayName: "@ada-lovelace",
    publicHandle: "ada-lovelace",
    shouldShowFieldError: () => false,
    markFormDirty: vi.fn(),
    touchField: vi.fn(),
    handleFirstNameChange: vi.fn(),
    handleLastNameChange: vi.fn(),
    handleProfileChange: vi.fn(),
    handleDisplayModeChange: vi.fn(),
    handleDisplayNameModeChange: vi.fn(),
    handleAgeBandChange: vi.fn(),
    updateResidence: vi.fn(),
    updateWork: vi.fn(),
    updateResidenceEnabled: vi.fn(),
    updateWorkEnabled: vi.fn(),
    updateNoneSelected: vi.fn(),
    handleDefer: vi.fn(),
    handleSubmit: vi.fn(),
    handleNext: vi.fn(),
    handlePrevious: vi.fn(),
    getDeferralLabel: () => "Configurer plus tard",
  }),
}));

vi.mock("./account-setup-sections", () => ({
  AccountSetupLocationFields: ({ noneSelected }: { noneSelected: boolean }) => <div>{noneSelected ? "Aucune zone sélectionnée" : "Zone sélectionnée"}</div>,
  AccountSetupProfileGrid: () => <div />,
}));

vi.mock("./account-setup-primitives", () => ({
  AccountSetupSection: ({ children, title, description }: { children: React.ReactNode; title: string; description?: string }) => (
    <section><h2>{title}</h2>{description ? <p>{description}</p> : null}{children}</section>
  ),
  AccountSetupChoiceCard: ({ label, description }: { label: string; description: string }) => (
    <label><span>{label}</span><span>{description}</span></label>
  ),
}));

vi.mock("@/components/ui/cmm-field", () => ({
  CmmField: ({ children, label, required }: { children: React.ReactNode; label: string; required?: boolean }) => (
    <label>{label}{required ? "*" : ""}{children}</label>
  ),
  CmmInput: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/components/ui/cmm-button", () => ({
  CmmButton: (props: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; tone?: string; size?: string }) => {
    const { children, loading, tone, size, ...buttonProps } = props;
    void loading;
    void tone;
    void size;
    return <button {...buttonProps}>{children}</button>;
  },
}));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/navigation/app-navigation-ribbon-tour", () => ({
  RibbonTutorial: ({ entryPoint }: { entryPoint: string }) => (
    <button type="button" data-navigation-tutorial-entry={entryPoint}>Découvrir le ruban</button>
  ),
}));
vi.mock("@/components/ui/error-message", () => ({ ErrorMessage: () => null }));
vi.mock("@/components/ui/permission-error-state", () => ({ PermissionErrorState: () => null }));
vi.mock("@/components/ui/system-state", () => ({
  SystemStateAction: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SystemStateDescription: () => null,
  SystemStateIcon: () => null,
  SystemStateLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SystemStateMeta: () => null,
  SystemStateTitle: () => null,
}));

import { AccountSetupForm } from "./account-setup-form";

describe("AccountSetupForm progressive setup", () => {
  afterEach(() => {
    controllerState.currentStep = "identity";
    controllerState.locale = "fr";
    controllerState.visitedSteps = new Set(["identity"]);
    controllerState.savedPersistenceSteps = new Set();
  });

  it("renders required names, public identity choices and progress on the identity step", () => {
    const markup = renderToStaticMarkup(
      <AccountSetupForm initialProfile="benevole" clerkReachable initialRole="benevole" initialHandle="ada-lovelace" />,
    );

    expect(markup).toContain("Prénom*");
    expect(markup).toContain("Nom*");
    expect(markup).toContain('autoComplete="given-name"');
    expect(markup).toContain('autoComplete="family-name"');
    expect(markup).toContain("Pseudonyme");
    expect(markup).toContain("@ada-lovelace");
    expect(markup).toContain("Progression de la configuration");
    expect(markup).toContain("Suivant");
    expect(markup).toContain("Étape actuelle");
    expect(markup).toContain("À venir");
    expect(markup).not.toContain("Affichage du site");
  });

  it("renders the open usage paths and Clerk-controlled role explanation", () => {
    controllerState.currentStep = "usage";
    controllerState.visitedSteps = new Set(["identity", "usage"]);
    const markup = renderToStaticMarkup(<AccountSetupForm initialProfile="benevole" clerkReachable initialRole="benevole" />);

    expect(markup).toContain("Utilisation de CleanMyMap");
    expect(markup).toContain("Choisissez l&#x27;espace CleanMyMap qui correspond à votre utilisation. Vous pourrez changer de parcours plus tard. Certaines fonctions nécessitent des autorisations particulières.");
    expect(markup).toContain("réellement attribués à votre compte Clerk");
    expect(markup).toContain('href="/compte/evolution"');
    expect(markup).toContain("Demander l&#x27;accès à un autre parcours");
    expect(markup).toContain("Déjà parcourue");
    expect(markup).not.toContain("mandat public");
    expect(markup).toContain("Précédent");
  });

  it("renders optional locations and the explicit no-location path", () => {
    controllerState.currentStep = "location";
    controllerState.visitedSteps = new Set(["identity", "usage", "location"]);
    const markup = renderToStaticMarkup(<AccountSetupForm initialProfile="benevole" clerkReachable initialRole="benevole" />);

    expect(markup).toContain("Localisation");
    expect(markup).toContain("Aucune zone sélectionnée");
    expect(markup).toContain("Terminer la configuration");
    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain("Déjà parcourue");
  });

  it("shows saved state only for persistence ledger entries", () => {
    controllerState.currentStep = "location";
    controllerState.visitedSteps = new Set(["identity", "usage", "location"]);
    controllerState.savedPersistenceSteps = new Set(["identity", "displayMode", "metadata", "ageBand", "activeProfile"]);
    const markup = renderToStaticMarkup(<AccountSetupForm initialProfile="benevole" clerkReachable initialRole="benevole" />);

    expect(markup.match(/Enregistrée/g)).toHaveLength(3);
  });

  it("keeps the updated labels available in English", () => {
    controllerState.locale = "en";
    controllerState.currentStep = "location";
    controllerState.visitedSteps = new Set(["identity", "usage", "location"]);
    const markup = renderToStaticMarkup(<AccountSetupForm initialProfile="benevole" clerkReachable initialRole="benevole" />);

    expect(markup).toContain("Configure your profile");
    expect(markup).toContain("Finish setup");
    expect(markup).toContain("Location");
    expect(markup).toContain("Current step");
  });

  it("exposes the onboarding tutorial entry on every setup step without submitting the form", () => {
    for (const currentStep of ["identity", "usage", "location"] as const) {
      controllerState.currentStep = currentStep;
      const markup = renderToStaticMarkup(
        <AccountSetupForm
          initialProfile="benevole"
          clerkReachable
          initialRole="benevole"
          showRibbonTutorial
        />,
      );

      expect(markup).toContain('data-navigation-tutorial-entry="onboarding"');
      expect(markup).toContain('type="button"');
      expect(markup).not.toContain('data-navigation-tutorial-entry="homepage"');
    }
  });
});
