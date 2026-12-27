"use client";

import { ActionDayView } from "./action-day-view";
import { ActionBilanView, AfterActionCreationView } from "./action-creation-shell-completion";
import { ActionLifecycleNavigation } from "./action-creation-shell-navigation";
import { ActionCreationSectionContent, ActionCreationSectionsView } from "./action-creation-shell-sections";
import type { ActionCreationSectionFormProps, ActionCreationShellProps } from "./action-creation-shell.types";
import { useActionCreationShellController } from "./use-action-creation-shell-controller";
import { PageHeader } from "@/components/ui/page-header";
import { INACTIVE_LOCAL_DEV_AUTH } from "@/lib/domain/auth/effective-auth-contract";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import type { ActionCreationActionBarConfig } from "./action-creation-action-bar";
import { buildFormalitiesEmailActionDataFromForm } from "@/lib/actions/formalities/email-draft";

function useActionCreationShellViewModel(props: ActionCreationShellProps) {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  const {
    initialPanel,
    initialSection = "definir",
    initialSubsection,
    initialTab = "before",
    initialSpace = "prepare",
    tabSearchParams,
    initialMapLocation,
    localDevAuth = INACTIVE_LOCAL_DEV_AUTH,
    sectionsEnabled = true,
    territoryPreference,
    navigationMode,
    onActionCreated,
    ...formProps
  } = props;
  const initialActionId = formProps.initialActionId ?? null;
  const controllerInitialSpace = navigationMode === "embedded" && initialTab === "after" && initialActionId ? "bilan" : initialSpace;
  const controller = useActionCreationShellController({
    initialActionId,
    initialPanel,
    initialSection,
    initialSpace: controllerInitialSpace,
    tabSearchParams,
    initialMapLocation,
    defaultActorName: formProps.defaultActorName,
    sectionsEnabled,
    navigationMode,
    onActionCreated,
  });
  return { controller, fr, formProps, initialPanel, initialSubsection, initialTab, localDevAuth, navigationMode, territoryPreference };
}

export function ActionCreationShell(props: ActionCreationShellProps) {
  const viewModel = useActionCreationShellViewModel(props);
  return (
    <ActionCreationShellView
      key={viewModel.controller.draftResetVersion}
      controller={viewModel.controller}
      fr={viewModel.fr}
      formProps={viewModel.formProps}
      initialPanel={viewModel.initialPanel}
      initialSubsection={viewModel.initialSubsection}
      initialTab={viewModel.initialTab}
      initialSpace={viewModel.controller.initialSpace}
      navigationMode={viewModel.navigationMode ?? "route"}
      localDevAuth={viewModel.localDevAuth}
      territoryPreference={viewModel.territoryPreference}
    />
  );
}
type ActionCreationShellController = ReturnType<typeof useActionCreationShellController>;

function ActionCreationShellView({
  controller,
  fr,
  formProps,
  initialPanel,
  initialSubsection,
  initialTab,
  initialSpace,
  navigationMode,
  localDevAuth,
  territoryPreference,
}: {
  controller: ActionCreationShellController;
  fr: boolean;
  formProps: ActionCreationSectionFormProps;
  initialPanel: ActionCreationShellProps["initialPanel"];
  initialSubsection?: ActionCreationShellProps["initialSubsection"];
  initialTab: NonNullable<ActionCreationShellProps["initialTab"]>;
  initialSpace: NonNullable<ActionCreationShellProps["initialSpace"]>;
  navigationMode: NonNullable<ActionCreationShellProps["navigationMode"]>;
  localDevAuth: NonNullable<ActionCreationShellProps["localDevAuth"]>;
  territoryPreference: ActionCreationShellProps["territoryPreference"];
}) {
  const {
    actionCreationSearchParams,
    actionIdForRender,
    currentActionId,
    formSnapshot,
    formalitiesReadiness,
    handleBeforeActionPersisted,
    handleDiscardLocalDraft,
    handleFormalitiesReadiness,
    handlePassToComplete,
    handlePreparationContextChange,
    handlePreparationSelection,
    handlePreparationValidated,
    handlePreviousSection,
    handleSectionFormChange,
    navigateToSection,
    navigateToSpace,
    preparationContext,
    preparationContextReady,
    preparationPersistenceStatus,
    renderedSectionState,
    transitionError,
    draftResetVersion,
  } = controller;
  const actionBar: ActionCreationActionBarConfig = {
    actionId: actionIdForRender,
    onConfirmDiscard: handleDiscardLocalDraft,
    onPrevious: handlePreviousSection,
    previousDisabled: true,
    singlePage: true,
    isFinalStep: true,
    isAuthenticated: formProps.isAuthenticated,
    signInHref: formProps.signInHref,
    signUpHref: formProps.signUpHref,
  };
  const sharedViewProps = {
    actionBar,
    draftResetVersion,
    currentActionId,
    draftContext: {
      locationLabel: preparationContext.locationLabel,
      actionDate: preparationContext.actionDate,
      departureTime: preparationContext.departureTime,
      latitude: preparationContext.latitude,
      longitude: preparationContext.longitude,
      contextReady: preparationContextReady,
      emailActionData: buildFormalitiesEmailActionDataFromForm(formSnapshot),
    },
    preparationContext,
    formalitiesReadiness,
    formProps: { ...formProps, preserveCurrentRoute: navigationMode === "embedded" },
    localDevAuth,
    preparationPersistenceStatus,
    onActionPersisted: handleBeforeActionPersisted,
    onFormChange: handleSectionFormChange,
    onFormalitiesReadiness: handleFormalitiesReadiness,
    onPassToComplete: handlePassToComplete,
    onPreparationValidated: handlePreparationValidated,
    onPreparationSelection: handlePreparationSelection,
    onPreparationContextChange: handlePreparationContextChange,
    territoryPreference,
    onSelectSpace: navigationMode === "embedded" ? navigateToSpace : undefined,
  };

  if (initialSpace === "day" && actionIdForRender) {
    return <div data-testid="action-day-shell" className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-[#ECF8EF] via-white to-[#F7FCF8] px-3 py-4 md:px-5 md:py-6"><div className="cmm-page-width space-y-4"><PageHeader tone="emerald" title="Jour J" subtitle="Retrouvez le rendez-vous et le briefing de la même action." /><ActionLifecycleNavigation actionId={actionIdForRender} activeSpace="day" activeTab={initialTab} fr={fr} searchParams={actionCreationSearchParams} onSelectSpace={navigationMode === "embedded" ? navigateToSpace : undefined} /><ActionDayView actionId={actionIdForRender} /></div></div>;
  }
  if (initialSpace === "bilan" && actionIdForRender) return <ActionBilanView formProps={formProps} actionId={actionIdForRender} searchParams={actionCreationSearchParams} fr={fr} onSelectSpace={navigationMode === "embedded" ? navigateToSpace : undefined} />;
  if (initialTab === "after" && (navigationMode === "route" || !actionIdForRender || initialSpace === "bilan")) return <AfterActionCreationView formProps={formProps} actionId={actionIdForRender} searchParams={actionCreationSearchParams} fr={fr} onActionPersisted={handleBeforeActionPersisted} onSelectSpace={navigationMode === "embedded" ? navigateToSpace : undefined} />;
  return <ActionCreationSectionsView state={renderedSectionState} fr={fr} activeSpace={initialSpace} activeTab={initialTab} currentActionId={actionIdForRender} transitionError={transitionError} actionCreationSearchParams={actionCreationSearchParams} onSelect={navigateToSection} onSelectSpace={sharedViewProps.onSelectSpace} content={<ActionCreationSectionContent {...sharedViewProps} onNavigateSection={navigateToSection} activeSection={renderedSectionState.activeSection} initialSubsection={initialSubsection} initialPanel={initialPanel} />} />;
}
