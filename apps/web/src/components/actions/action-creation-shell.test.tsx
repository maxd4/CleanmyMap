import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActionCreationShell } from "./action-creation-shell";
import { ActionCreationActionBar } from "./action-creation-action-bar";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis });

const beforeFormPropsMock = vi.hoisted(() => vi.fn());
const completeFormPropsMock = vi.hoisted(() => vi.fn());
const updateActionMock = vi.hoisted(() => vi.fn(() => Promise.resolve({ id: "action-42" })));
const fetchActionByIdMock = vi.hoisted(() => vi.fn(() => Promise.resolve({ id: "action-42", finalizationEligible: true })));
const routerReplaceMock = vi.hoisted(() => vi.fn());
const weatherSectionPropsMock = vi.hoisted(() => vi.fn());
const draftStorageMocks = vi.hoisted(() => ({
  load: vi.fn(() => ({ snapshot: null, readError: false })),
  clear: vi.fn(() => true),
}));
const preparationContextHookMock = vi.hoisted(() => vi.fn(({ actionId }: { actionId: string | null }) => ({
  preparationContext: {
    actionId,
    actionDate: "",
    departureTime: "",
    locationLabel: "",
    latitude: "",
    longitude: "",
    preparationChecklist: [],
    suggestedMaterials: [],
    materialsProvided: "",
    recommendedMaterials: "",
  },
  setPreparationContext: vi.fn(),
  preparationContextReady: true,
  preparationPersistenceStatus: "saved",
  markPreparationPersisted: vi.fn(),
  resetPreparationContext: vi.fn(),
})));

vi.mock("./action-declaration/before/form", () => ({
  ActionBeforeDeclarationForm: (props: Record<string, unknown>) => {
    beforeFormPropsMock(props);
    const renderRoutePlanner = props.renderRoutePlanner as ((context: Record<string, unknown>) => React.ReactNode) | undefined;
    const planner = renderRoutePlanner?.({ form: {}, actionId: null, onAttachRecommendation: () => true, onRemoveRecommendation: () => undefined, onPlannerStateChange: () => undefined });
    return <><div data-testid="pre-formulaire-engine" />{planner}</>;
  },
}));
vi.mock("./action-declaration/action-declaration-form", () => ({
  ActionDeclarationForm: (props: Record<string, unknown>) => {
    completeFormPropsMock(props);
    return <div data-testid="formulaire-engine" />;
  },
}));
vi.mock("./action-declaration/form", () => ({
  ActionDeclarationForm: (props: Record<string, unknown>) => {
    completeFormPropsMock(props);
    return <div data-testid="formulaire-engine" />;
  },
}));
vi.mock("@/lib/actions/http", () => ({ updateAction: updateActionMock, fetchActionById: fetchActionByIdMock }));
vi.mock("./action-declaration/draft-storage", async (importOriginal) => ({
  ...await importOriginal<typeof import("./action-declaration/draft-storage")>(),
  loadDraftSnapshotResult: draftStorageMocks.load,
  clearDraft: draftStorageMocks.clear,
}));
vi.mock("@/lib/route/route-action-handoff", () => ({
  clearPlannerActionHandoff: vi.fn(() => true),
  peekPlannerActionHandoff: vi.fn(() => null),
  writePlannerActionHandoff: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: routerReplaceMock }),
  usePathname: () => "/actions/new",
}));
vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => ({ locale: "fr" }),
}));
vi.mock("./action-preparation-context-hook", () => ({
  useActionPreparationContext: preparationContextHookMock,
}));
vi.mock("./action-creation-legal-panel", () => ({
  ActionCreationLegalPanel: ({ actionId }: { actionId?: string | null }) => (
    <div data-testid="formalities-action-id">{actionId ?? "none"}</div>
  ),
}));
vi.mock("./action-day-view", () => ({ ActionDayView: () => <div data-testid="action-day-view" /> }));
vi.mock("@/components/sections/rubriques/route", () => ({
  RouteSection: () => <div data-testid="route-engine" />,
}));
vi.mock("./action-declaration/before/action-before-route-planner", () => ({
  ActionBeforeRoutePlanner: () => <div data-testid="route-engine" />,
}));
vi.mock("@/components/sections/rubriques/weather/weather-section", () => ({
  WeatherSection: (props: Record<string, unknown>) => {
    weatherSectionPropsMock(props);
    return <div data-testid="weather-engine" />;
  },
}));

describe("ActionCreationShell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateActionMock.mockResolvedValue({ id: "action-42" });
    fetchActionByIdMock.mockResolvedValue({ id: "action-42", finalizationEligible: true });
    draftStorageMocks.load.mockReturnValue({ snapshot: null, readError: false });
    draftStorageMocks.clear.mockReturnValue(true);
  });

  it("keeps the preparation resume instruction visible and concise in the guided flow", () => {
    const markup = renderToStaticMarkup(React.createElement(ActionCreationShell, {
      actorNameOptions: ["Test"],
      defaultActorName: "Test",
      isAuthenticated: false,
      userMetadata: { userId: "test" },
      initialPanel: "pre-formulaire",
      sectionsEnabled: false,
    } as ComponentProps<typeof ActionCreationShell>));

    expect(markup).toContain("Quittez à tout moment et reprenez la préparation avant sa publication.");
    expect(markup).not.toContain("Suivez les étapes");
  });

  it("renders the direct pre-form and keeps the transition on the same action", async () => {
    renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialActionId: "action-42",
        initialPanel: "pre-formulaire",
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(beforeFormPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        onActionPersisted: expect.any(Function),
        onPassToComplete: expect.any(Function),
      }),
    );

    const beforeProps = beforeFormPropsMock.mock.lastCall?.[0] as {
      onPassToComplete: (actionId: string) => Promise<void>;
    };
    await beforeProps.onPassToComplete("action-42");
    expect(updateActionMock).toHaveBeenCalledWith("action-42", {
      actionPhase: "post_action_draft",
    });
    expect(fetchActionByIdMock).toHaveBeenCalledWith("action-42");
    expect(routerReplaceMock).toHaveBeenCalledWith(
      "/actions/new?space=bilan&actionId=action-42",
    );
  });

  it("makes the first persisted action resumable before publication", () => {
    renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel: "pre-formulaire",
      } as ComponentProps<typeof ActionCreationShell>),
    );

    const beforeProps = beforeFormPropsMock.mock.lastCall?.[0] as {
      onActionPersisted: (actionId: string) => void;
    };
    beforeProps.onActionPersisted("action-created");

    expect(routerReplaceMock).toHaveBeenCalledWith(
      "/actions/new?section=definir&actionId=action-created",
    );
  });

  it("keeps the real controller embedded and refreshes the parent once after creation", async () => {
    const onActionCreated = vi.fn();
    fetchActionByIdMock.mockResolvedValue({ id: "action-enterprise", finalizationEligible: true });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"], defaultActorName: "Test", isAuthenticated: true,
        userMetadata: { userId: "test" }, initialPanel: "pre-formulaire",
        navigationMode: "embedded", onActionCreated,
      } as ComponentProps<typeof ActionCreationShell>));
    });
    const props = beforeFormPropsMock.mock.lastCall?.[0] as {
      onActionPersisted: (actionId: string) => void;
      actionBar: { onNext: () => void };
      onPassToComplete: (actionId: string) => Promise<void>;
      preserveCurrentRoute: boolean;
    };
    expect(props.preserveCurrentRoute).toBe(true);
    await act(async () => {
      props.actionBar.onNext();
    });
    expect(renderer.root.findByProps({ "data-workflow-section": "preparer" })).toBeTruthy();
    await act(async () => {
      props.onActionPersisted("action-enterprise");
      props.onActionPersisted("action-enterprise");
    });
    expect(routerReplaceMock).not.toHaveBeenCalled();
    expect(onActionCreated).toHaveBeenCalledTimes(1);
    expect(onActionCreated).toHaveBeenCalledWith("action-enterprise");
    await act(async () => {
      await props.onPassToComplete("action-enterprise");
    });
    expect(renderer.root.findByProps({ "data-testid": "action-bilan-view" })).toBeTruthy();
    expect(routerReplaceMock).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });

  it("tracks preparation readiness and keeps rejected finalization transitions visible", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"], defaultActorName: "Test", isAuthenticated: true,
        userMetadata: { userId: "user-1" }, initialActionId: "action-42", initialPanel: "pre-formulaire",
        navigationMode: "embedded", sectionsEnabled: false, tabSearchParams: { step: "preparation" },
      } as ComponentProps<typeof ActionCreationShell>));
    });
    const weatherProps = weatherSectionPropsMock.mock.lastCall?.[0] as {
      onPreparationValidated: (value: boolean) => void;
      onPreparationContextChange: (value: Record<string, unknown>) => void;
      onPreparationSelection: (value: Record<string, unknown>) => void;
    };
    await act(async () => {
      weatherProps.onPreparationValidated(true);
      weatherProps.onPreparationValidated(false);
      weatherProps.onPreparationContextChange({ actionDate: "2026-10-01", locationLabel: "Paris" });
      weatherProps.onPreparationSelection({ selected: ["gloves"] });
    });
    await act(async () => renderer.unmount());

    await act(async () => {
      renderer = create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"], defaultActorName: "Test", isAuthenticated: true,
        userMetadata: { userId: "user-1" }, initialActionId: "action-42", initialPanel: "pre-formulaire",
        navigationMode: "embedded",
      } as ComponentProps<typeof ActionCreationShell>));
    });
    const props = beforeFormPropsMock.mock.lastCall?.[0] as {
      onFormalitiesReadiness: (value: { known: boolean; blocked: boolean }) => void;
      onPassToComplete: (actionId: string) => Promise<void>;
    };
    await act(async () => {
      props.onFormalitiesReadiness({ known: true, blocked: true });
      props.onFormalitiesReadiness({ known: true, blocked: false });
      props.onFormalitiesReadiness({ known: false, blocked: false });
    });

    fetchActionByIdMock.mockResolvedValueOnce({ id: "different-action", finalizationEligible: true });
    await act(async () => props.onPassToComplete("action-42"));
    expect(renderer.root.findAll((node) => node.props.role === "alert").map((node) => node.children.join("")))
      .toContain("L’action chargée ne correspond pas à cette demande.");

    fetchActionByIdMock.mockResolvedValueOnce({ id: "action-42", finalizationEligible: false });
    await act(async () => props.onPassToComplete("action-42"));
    expect(renderer.root.findAll((node) => node.props.role === "alert").map((node) => node.children.join("")))
      .toContain("Le bilan sera disponible après la fin de l’action.");
    await act(async () => renderer.unmount());
  });

  it("navigates to the previous guided workflow step when sections are disabled", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"], defaultActorName: "Test", isAuthenticated: true,
        userMetadata: { userId: "test" }, initialPanel: "pre-formulaire", sectionsEnabled: false,
        tabSearchParams: { step: "paris" },
      } as ComponentProps<typeof ActionCreationShell>));
    });
    const actionBar = renderer.root.findByType(ActionCreationActionBar);
    await act(async () => actionBar.props.config.onPrevious());
    expect(routerReplaceMock).toHaveBeenCalledWith(expect.stringContaining("step=itineraire"));
    await act(async () => renderer.unmount());
  });

  it("renders the day-of-action shell for an action inside the enterprise workspace", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"], defaultActorName: "Test", isAuthenticated: true,
        userMetadata: { userId: "test" }, initialActionId: "action-42", initialPanel: "pre-formulaire",
        initialSpace: "day", navigationMode: "embedded",
      } as ComponentProps<typeof ActionCreationShell>));
    });
    expect(renderer.root.findByProps({ "data-testid": "action-day-shell" })).toBeTruthy();
    expect(renderer.root.findByProps({ "data-testid": "action-day-view" })).toBeTruthy();
    expect(routerReplaceMock).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });

  it("replaces historical stage links with the two-stage URL while preserving the action identity", async () => {
    await act(async () => {
      create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialActionId: "action-42",
        initialPanel: "formalites",
        initialSection: "preparer",
        tabSearchParams: { step: "paris", panel: "formalites", subsection: "formalites", actionId: "action-42", from: "planner" },
      } as ComponentProps<typeof ActionCreationShell>));
    });

    expect(routerReplaceMock).toHaveBeenCalledWith("/actions/new?section=preparer&actionId=action-42&from=planner");
  });

  it("switches the form and section identity when the resource changes", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(ActionCreationShell, {
            actorNameOptions: ["Test"],
            defaultActorName: "Test",
            isAuthenticated: false,
            userMetadata: { userId: "test" },
            initialActionId: "action-a",
            initialPanel: "pre-formulaire",
            initialSection: "preparer",
          } as ComponentProps<typeof ActionCreationShell>),
        ),
      );
    });

    await act(async () => {
      renderer.update(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(ActionCreationShell, {
            actorNameOptions: ["Test"],
            defaultActorName: "Test",
            isAuthenticated: false,
            userMetadata: { userId: "test" },
            initialActionId: "action-b",
            initialPanel: "pre-formulaire",
            initialSection: "definir",
          } as ComponentProps<typeof ActionCreationShell>),
        ),
      );
    });

    expect(beforeFormPropsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ initialActionId: "action-b", activeSection: "definir" }),
    );
    expect(preparationContextHookMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ actionId: "action-b" }),
    );
  });

  it("renders the complete form directly on the Formulaire tab without creating an action", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: true,
        userMetadata: { userId: "test" },
        initialActionId: "action-42",
        initialPanel: "pre-formulaire",
        initialTab: "after",
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).toContain("Vérification de l’échéance de l’action");
    expect(markup).not.toContain('data-testid="formulaire-engine"');
    expect(markup).not.toContain('data-testid="pre-formulaire-engine"');
    expect(updateActionMock).not.toHaveBeenCalled();
    expect(completeFormPropsMock).not.toHaveBeenCalled();
  });

  it("deletes only the local draft after a readable check and resets navigation without changing the server action id", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialActionId: "action-42",
        initialPanel: "pre-formulaire",
        initialSection: "preparer",
      } as ComponentProps<typeof ActionCreationShell>));
    });

    const formProps = beforeFormPropsMock.mock.lastCall?.[0] as {
      actionBar: { onConfirmDiscard: () => boolean };
      initialActionId: string;
    };
    expect(formProps.initialActionId).toBe("action-42");
    let cleared = false;
    await act(async () => {
      cleared = formProps.actionBar.onConfirmDiscard();
    });

    expect(cleared).toBe(true);
    expect(draftStorageMocks.load).toHaveBeenCalledWith(expect.any(Object), "action", "action-42");
    expect(draftStorageMocks.clear).toHaveBeenCalledWith("action-42");
    expect(routerReplaceMock).toHaveBeenCalledWith("/actions/new?section=definir&actionId=action-42");
    expect(beforeFormPropsMock).toHaveBeenLastCalledWith(expect.objectContaining({ initialActionId: "action-42" }));
    await act(async () => renderer.unmount());
  });

  it("blocks discard when local storage cannot be read", async () => {
    draftStorageMocks.load.mockReturnValue({ snapshot: null, readError: true });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel: "pre-formulaire",
      } as ComponentProps<typeof ActionCreationShell>));
    });

    const formProps = beforeFormPropsMock.mock.lastCall?.[0] as {
      actionBar: { onConfirmDiscard: () => boolean };
    };
    let cleared = true;
    await act(async () => {
      cleared = formProps.actionBar.onConfirmDiscard();
    });

    expect(cleared).toBe(false);
    expect(draftStorageMocks.clear).not.toHaveBeenCalled();
    expect(routerReplaceMock).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });

  it("opens the Formalités locales step with the existing action id", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialActionId: "action-42",
        initialPanel: "formalites",
        initialSection: "preparer",
        tabSearchParams: { step: "paris" },
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).toContain('data-testid="pre-formulaire-engine"');
    expect(beforeFormPropsMock).toHaveBeenCalledWith(expect.objectContaining({ activeSection: "preparer", initialActionId: "action-42" }));
  });

  it("keeps advanced route and weather modules inside on-demand panels", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel: "itineraire",
        initialSection: "preparer",
        tabSearchParams: { step: "itineraire" },
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).toContain('data-testid="action-creation-section-nav"');
    expect(markup).toContain("Définir l&#x27;action");
    expect(markup).toContain("Organiser une action");
    expect(markup).toContain("Préparer et publier");
    expect(markup).toContain('data-workflow-section="preparer"');
    expect(markup).toContain('data-testid="route-engine"');
    expect(markup).toContain('<details open="" data-disclosure-tone="emerald"');
    expect(beforeFormPropsMock).toHaveBeenLastCalledWith(expect.objectContaining({
      actionBar: expect.objectContaining({ isFinalStep: true, previousDisabled: false }),
    }));
    expect(markup).not.toContain('data-testid="weather-engine"');
    expect(markup).toContain("Options avancées");
    expect(markup).toContain("Prévisions météo");
    expect(weatherSectionPropsMock).not.toHaveBeenCalled();
    expect(markup).not.toContain('data-testid="action-creation-context-preview"');
    expect(markup).toContain('data-testid="pre-formulaire-engine"');
    expect(beforeFormPropsMock).toHaveBeenCalledTimes(1);
    expect(beforeFormPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        activeSection: "preparer",
        guidedWorkflow: true,
      }),
    );
  });

  it("removes the repeated contextual preview from the preparation stage", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel: "pre-formulaire",
        initialSection: "preparer",
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).not.toContain('data-testid="action-creation-context-preview"');
  });

  it.each([
    { label: "section parcours", sectionsEnabled: true, initialPanel: "meteo" as const, initialSection: "preparer" as const, tabSearchParams: undefined },
    { label: "workflow parcours", sectionsEnabled: false, initialPanel: "meteo" as const, initialSection: undefined, tabSearchParams: { step: "preparation" } },
  ])("transmits the server territory preference through the $label", ({ sectionsEnabled, initialPanel, initialSection, tabSearchParams }) => {
    const preference = {
      country: "SN",
      level: "country",
      label: "Sénégal",
      subtitle: "Dakar",
      arrondissement: null,
      arrondissementCity: null,
      locationType: "residence",
    } as const;

    renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel,
        initialSection,
        sectionsEnabled,
        tabSearchParams,
        territoryPreference: preference,
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(weatherSectionPropsMock).toHaveBeenLastCalledWith(expect.objectContaining({ territoryPreference: preference }));
  });

  it.each([
    { label: "section parcours", sectionsEnabled: true, initialPanel: "meteo" as const, initialSection: "preparer" as const, tabSearchParams: undefined },
    { label: "workflow parcours", sectionsEnabled: false, initialPanel: "meteo" as const, initialSection: undefined, tabSearchParams: { step: "preparation" } },
  ])("preserves an explicit empty or absent preference in the $label", ({ sectionsEnabled, initialPanel, initialSection, tabSearchParams }) => {
    renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel,
        initialSection,
        sectionsEnabled,
        tabSearchParams,
        territoryPreference: null,
      } as ComponentProps<typeof ActionCreationShell>),
    );
    expect(weatherSectionPropsMock).toHaveBeenLastCalledWith(expect.objectContaining({ territoryPreference: null }));

    renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel,
        initialSection,
        sectionsEnabled,
        tabSearchParams,
      } as ComponentProps<typeof ActionCreationShell>),
    );
    expect(weatherSectionPropsMock).toHaveBeenLastCalledWith(expect.objectContaining({ territoryPreference: undefined }));
  });

  it("starts a new guided preparation on the route step", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel: "pre-formulaire",
        initialSection: "preparer",
        initialSubsection: "route",
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).toContain('data-workflow-section="preparer"');
    expect(markup).toContain('data-testid="route-engine"');
    expect(markup).toContain('<details open="" data-disclosure-tone="emerald"');
  });

  it("keeps the legacy guided journey available behind the migration flag", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialPanel: "itineraire",
        sectionsEnabled: false,
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).not.toContain('data-testid="action-creation-section-nav"');
    expect(markup).toContain("Itinéraire");
    expect(markup).toContain('data-testid="route-engine"');
    expect(markup.match(/data-testid="action-creation-action-bar"/g)).toHaveLength(1);
    expect(markup).toContain("Supprimer le brouillon");
    expect(markup).toContain("Suivant");
  });

  it("uses the form-owned action bar on the legacy final step without a duplicate shell bar", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: true,
        userMetadata: { userId: "test" },
        initialPanel: "pre-formulaire",
        sectionsEnabled: false,
        tabSearchParams: { step: "preformulaire" },
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).not.toContain('data-testid="action-creation-action-bar"');
    expect(beforeFormPropsMock).toHaveBeenLastCalledWith(expect.objectContaining({
      actionBar: expect.objectContaining({ isFinalStep: true, onNext: expect.any(Function) }),
    }));
  });

  it("renders the shared before/after tabs with an independent panel query", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionCreationShell, {
        actorNameOptions: ["Test"],
        defaultActorName: "Test",
        isAuthenticated: false,
        userMetadata: { userId: "test" },
        initialActionId: "action-42",
        initialPanel: "pre-formulaire",
        initialTab: "after",
        tabSearchParams: {
          tab: "before",
          panel: "meteo",
          actionId: "action-42",
          tag: ["terrain", "safety"],
        },
      } as ComponentProps<typeof ActionCreationShell>),
    );

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('id="action-creation-space-prepare"');
    expect(markup).toContain('id="action-creation-space-day"');
    expect(markup).toContain('id="action-creation-space-bilan"');
    expect(markup).toContain('role="tabpanel"');
    expect(markup).toContain('aria-labelledby="action-creation-space-bilan"');
    expect(markup).toContain(
      "/actions/new?space=prepare&amp;tab=before&amp;panel=meteo&amp;actionId=action-42&amp;tag=terrain&amp;tag=safety",
    );
    expect(markup).not.toContain('id="action-creation-panel-itineraire"');
    expect(markup).not.toContain('id="action-creation-panel-meteo"');
    expect(markup).not.toContain('id="action-creation-panel-formalites"');
    expect(markup).not.toContain('data-testid="weather-engine"');
    expect(markup).toContain("Vérification de l’échéance de l’action");
    expect(completeFormPropsMock).not.toHaveBeenCalled();
  });
});
