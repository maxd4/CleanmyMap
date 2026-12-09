"use client";

import { ActionDayView } from "./action-day-view";
import { ActionBilanView, AfterActionCreationView } from "./action-creation-shell-completion";
import { ActionLifecycleNavigation } from "./action-creation-shell-navigation";
import { ActionCreationSectionContent, ActionCreationSectionsView } from "./action-creation-shell-sections";
import { ActionWorkflowStepContent, GuidedActionWorkflowView } from "./action-creation-shell-workflow";
import type { ActionCreationSectionFormProps, ActionCreationShellProps } from "./action-creation-shell.types";
import { useActionCreationShellController } from "./use-action-creation-shell-controller";
import { PageHeader } from "@/components/ui/page-header";
import { INACTIVE_LOCAL_DEV_AUTH } from "@/lib/auth/effective-auth-contract";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import type { ActionCreationActionBarConfig } from "./action-creation-action-bar";
import { ACTION_WORKFLOW_STEPS } from "@/lib/actions/action-workflow";
import { ACTION_CREATION_SECTIONS } from "@/lib/actions/action-creation-sections";
import { buildFormalitiesEmailActionDataFromForm } from "@/lib/actions/formalities/email-draft";

export function ActionCreationShell({
  initialPanel,
  initialSection = "definir",
  initialSubsection,
  initialTab = "before",
  initialSpace = "prepare",
  tabSearchParams,
  localDevAuth = INACTIVE_LOCAL_DEV_AUTH,
  sectionsEnabled = true,
  territoryPreference,
  navigationMode,
  onActionCreated,
  ...formProps
}: ActionCreationShellProps) {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  const initialActionId = formProps.initialActionId ?? null;
  const controllerInitialSpace = navigationMode === "embedded" && initialTab === "after" && initialActionId ? "bilan" : initialSpace;
  const controller = useActionCreationShellController({
    initialActionId,
    initialPanel,
    initialSection,
    initialSpace: controllerInitialSpace,
    tabSearchParams,
    defaultActorName: formProps.defaultActorName,
    sectionsEnabled,
    navigationMode,
    onActionCreated,
  });
  return <ActionCreationShellView key={controller.draftResetVersion} controller={controller} fr={fr} formProps={formProps} initialPanel={initialPanel} initialSubsection={initialSubsection} initialTab={initialTab} initialSpace={controller.initialSpace} navigationMode={navigationMode ?? "route"} localDevAuth={localDevAuth} sectionsEnabled={sectionsEnabled} territoryPreference={territoryPreference} />;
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
  sectionsEnabled,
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
  sectionsEnabled: boolean;
  territoryPreference: ActionCreationShellProps["territoryPreference"];
}) {
  const {
    actionCreationSearchParams,
    actionIdForRender,
    activeStep,
    currentActionId,
    formSnapshot,
    formalitiesReadiness,
    handleBeforeActionPersisted,
    handleDiscardLocalDraft,
    handleBeforeFormChange,
    handleFormalitiesReadiness,
    handleNextSection,
    handleNextStep,
    handlePassToComplete,
    handlePreparationContextChange,
    handlePreparationSelection,
    handlePreparationValidated,
    handlePreviousSection,
    handleSectionFormChange,
    navigateToSection,
    navigateToStep,
    navigateToSpace,
    preparationContext,
    preparationContextReady,
    preparationPersistenceStatus,
    renderedSectionState,
    renderedWorkflow,
    transitionError,
    draftResetVersion,
  } = controller;
  const workflowStepIndex = ACTION_WORKFLOW_STEPS.indexOf(activeStep);
  const sectionIndex = ACTION_CREATION_SECTIONS.indexOf(renderedSectionState.activeSection);
  const actionBar: ActionCreationActionBarConfig = {
    actionId: actionIdForRender,
    onConfirmDiscard: handleDiscardLocalDraft,
    onPrevious: sectionsEnabled
      ? handlePreviousSection
      : () => {
          const previousStep = ACTION_WORKFLOW_STEPS[workflowStepIndex - 1];
          if (previousStep) navigateToStep(previousStep);
        },
    previousDisabled: sectionsEnabled ? sectionIndex === 0 : workflowStepIndex === 0,
    onNext: sectionsEnabled ? handleNextSection : handleNextStep,
    isFinalStep: sectionsEnabled
      ? renderedSectionState.activeSection === "preparer"
      : activeStep === "preformulaire",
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
  if (sectionsEnabled) {
    return <ActionCreationSectionsView state={renderedSectionState} fr={fr} activeSpace={initialSpace} activeTab={initialTab} currentActionId={actionIdForRender} transitionError={transitionError} actionCreationSearchParams={actionCreationSearchParams} onSelect={navigateToSection} onSelectSpace={sharedViewProps.onSelectSpace} content={<ActionCreationSectionContent {...sharedViewProps} onNavigateSection={navigateToSection} activeSection={renderedSectionState.activeSection} initialSubsection={initialSubsection} initialPanel={initialPanel} />} />;
  }
  return <GuidedActionWorkflowView state={renderedWorkflow} fr={fr} currentActionId={actionIdForRender} activeSpace={initialSpace} stepContent={<ActionWorkflowStepContent {...sharedViewProps} onFormChange={handleBeforeFormChange} activeStep={activeStep} />} transitionError={transitionError} actionCreationSearchParams={actionCreationSearchParams} onSelect={navigateToStep} onSelectSpace={sharedViewProps.onSelectSpace} actionBar={actionBar} />;
}
