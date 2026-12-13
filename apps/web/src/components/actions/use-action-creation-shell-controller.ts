"use client";

import { startTransition, useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { useActionPreparationContext } from "./action-preparation-context-hook";
import { useActionCreationPreparationSync } from "./use-action-creation-preparation-sync";
import type { ActionCreationPanelId, ActionCreationSectionId } from "@/lib/actions/action-creation-routes";
import { buildActionCreationSectionHref, buildActionCreationSpaceHref, buildActionWorkflowStepHref, type ActionCreationSpace } from "@/lib/actions/action-creation-routes";
import { ACTION_CREATION_SECTIONS, createActionCreationSectionState, loadActionCreationSectionState, saveActionCreationSectionState, setActionCreationSectionStatus, type ActionCreationSectionState } from "@/lib/actions/action-creation-sections";
import { ACTION_WORKFLOW_STEPS, createActionWorkflowState, loadActionWorkflowState, markActionWorkflowStep, saveActionWorkflowState, setActionWorkflowStepStatus, type ActionWorkflowState, type ActionWorkflowStepId } from "@/lib/actions/action-workflow";
import { fetchActionById, updateAction } from "@/lib/actions/http";
import type { FormState } from "./action-declaration/model";
import { createInitialFormState } from "./action-declaration/payload";
import { clearDraft, loadDraftSnapshotResult } from "./action-declaration/draft-storage";
import { clearPlannerActionHandoff, peekPlannerActionHandoff, writePlannerActionHandoff } from "@/lib/route/route-action-handoff";

const PANEL_TO_STEP: Record<ActionCreationPanelId, ActionWorkflowStepId> = {
  itineraire: "itineraire",
  meteo: "preparation",
  formalites: "paris",
  "pre-formulaire": "preformulaire",
};

type SearchParams = Record<string, string | string[] | undefined>;

function initialWorkflowStep(initialPanel: ActionCreationPanelId, initialActionId: string | null | undefined, params?: SearchParams): ActionWorkflowStepId {
  const candidate = params?.step;
  const value = Array.isArray(candidate) ? candidate[0] : candidate;
  if (ACTION_WORKFLOW_STEPS.includes(value as ActionWorkflowStepId)) return value as ActionWorkflowStepId;
  if (params?.from === "planner") return "paris";
  if (initialActionId) return "preformulaire";
  return params?.panel ? PANEL_TO_STEP[initialPanel] : "itineraire";
}
function hasLegacySectionUrl(params?: SearchParams): boolean {
  if (!params) return false;
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
  const section = first(params.section);
  const panel = first(params.panel);
  const subsection = first(params.subsection);
  const step = first(params.step);
  if (panel === "itineraire" || panel === "meteo") {
    return Boolean(step || subsection || (section && !["definir", "preparer"].includes(section)));
  }
  return Boolean(step || panel || subsection || (section && !["definir", "preparer"].includes(section)));
}

function useActionCreationSectionState(initialActionId: string | null, initialSection: ActionCreationSectionId, tabSearchParams?: SearchParams): [ActionCreationSectionState, Dispatch<SetStateAction<ActionCreationSectionState>>] {
  const [state, setState] = useState<ActionCreationSectionState>(() => createActionCreationSectionState(initialActionId, initialSection));
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const saved = loadActionCreationSectionState();
    startTransition(() => {
      setState(saved && saved.actionId === initialActionId && !hasLegacySectionUrl(tabSearchParams) ? saved : createActionCreationSectionState(initialActionId, initialSection));
      setHydrated(true);
    });
  }, [initialActionId, initialSection, tabSearchParams]);
  useEffect(() => {
    if (hydrated && state.actionId === initialActionId) saveActionCreationSectionState(state);
  }, [hydrated, initialActionId, state]);
  return [state, setState];
}

function useActionWorkflowState(initialActionId: string | null, initialPanel: ActionCreationPanelId, tabSearchParams?: SearchParams): [ActionWorkflowState, Dispatch<SetStateAction<ActionWorkflowState>>] {
  const [workflow, setWorkflow] = useState<ActionWorkflowState>(() => createActionWorkflowState(initialActionId, initialWorkflowStep(initialPanel, initialActionId, tabSearchParams)));
  const [workflowHydrated, setWorkflowHydrated] = useState(false);
  const requestedInitialStep = initialWorkflowStep(initialPanel, initialActionId, tabSearchParams);
  useEffect(() => {
    const saved = loadActionWorkflowState();
    startTransition(() => {
      setWorkflow(saved && saved.actionId === initialActionId ? saved : createActionWorkflowState(initialActionId, requestedInitialStep));
      setWorkflowHydrated(true);
    });
  }, [initialActionId, requestedInitialStep]);
  useEffect(() => {
    if (workflowHydrated && workflow.actionId === initialActionId) saveActionWorkflowState(workflow);
  }, [initialActionId, workflow, workflowHydrated]);
  return [workflow, setWorkflow];
}

export function useActionCreationShellController({
  initialActionId,
  initialPanel,
  initialSection,
  initialSpace,
  tabSearchParams,
  initialMapLocation,
  defaultActorName,
  sectionsEnabled,
  navigationMode = "route",
  onActionCreated,
}: {
  initialActionId: string | null;
  initialPanel: ActionCreationPanelId;
  initialSection: ActionCreationSectionId;
  initialSpace: ActionCreationSpace;
  tabSearchParams?: SearchParams;
  initialMapLocation?: { latitude: number; longitude: number } | null;
  defaultActorName: string;
  sectionsEnabled: boolean;
  navigationMode?: "route" | "embedded";
  onActionCreated?: (actionId: string) => void;
}) {
  const router = useRouter();
  const [createdActionId, setCreatedActionId] = useState<string | null>(null);
  const refreshedCreatedActionId = useRef<string | null>(null);
  const [activeSpaceState, setActiveSpaceState] = useState({ source: initialSpace, value: initialSpace });
  if (activeSpaceState.source !== initialSpace) setActiveSpaceState({ source: initialSpace, value: initialSpace });
  const activeSpace = activeSpaceState.value;
  const setActiveSpace = useCallback((space: ActionCreationSpace) => setActiveSpaceState({ source: initialSpace, value: space }), [initialSpace]);
  const currentActionId = initialActionId ?? createdActionId;
  const [workflow, setWorkflow] = useActionWorkflowState(initialActionId, initialPanel, tabSearchParams);
  const [sectionState, setSectionState] = useActionCreationSectionState(initialActionId, initialSection, tabSearchParams);
  const [formSnapshotState, setFormSnapshotState] = useState<{ actionId: string | null; form: Partial<FormState> }>({ actionId: initialActionId, form: {} });
  const [formalitiesState, setFormalitiesState] = useState<{ actionId: string | null; readiness: "unknown" | "ready" | "blocked" }>({ actionId: initialActionId, readiness: "unknown" });
  const [transitionState, setTransitionState] = useState<{ actionId: string | null; error: string | null }>({ actionId: initialActionId, error: null });
  const [draftResetVersion, setDraftResetVersion] = useState(0);
  const formSnapshot = formSnapshotState.actionId === currentActionId ? formSnapshotState.form : {};
  const formalitiesReadiness = formalitiesState.actionId === currentActionId ? formalitiesState.readiness : "unknown";
  const transitionError = transitionState.actionId === currentActionId ? transitionState.error : null;
  const actionIdForRender = currentActionId;
  const renderedWorkflow = workflow.actionId === actionIdForRender ? workflow : createActionWorkflowState(actionIdForRender, initialWorkflowStep(initialPanel, actionIdForRender, tabSearchParams));
  const renderedSectionState = sectionState.actionId === actionIdForRender ? sectionState : createActionCreationSectionState(actionIdForRender, initialSection);
  const { preparationContext, setPreparationContext, preparationContextReady, preparationPersistenceStatus, markPreparationPersisted, resetPreparationContext } = useActionPreparationContext({ defaultActorName, actionId: actionIdForRender, initialMapLocation });
  const { handleBeforeFormChange, handlePreparationSelection, handlePreparationContextChange } = useActionCreationPreparationSync({ preparationContext, setPreparationContext, setWorkflow });

  const navigateToStep = useCallback((step: ActionWorkflowStepId) => {
    setWorkflow((current) => ({ ...current, activeStep: step }));
    if (navigationMode === "route") router.replace(buildActionWorkflowStepHref(step, { ...(tabSearchParams ?? {}), actionId: actionIdForRender ?? undefined }));
  }, [actionIdForRender, navigationMode, router, setWorkflow, tabSearchParams]);
  const handleBeforeActionPersisted = useCallback((actionId: string) => {
    const searchParams = { ...(tabSearchParams ?? {}), actionId };
    if (navigationMode === "route") router.replace(sectionsEnabled ? buildActionCreationSectionHref(sectionState.activeSection, searchParams) : buildActionWorkflowStepHref(workflow.activeStep, searchParams));
    if (!initialActionId && refreshedCreatedActionId.current !== actionId) {
      refreshedCreatedActionId.current = actionId;
      onActionCreated?.(actionId);
    }
    setCreatedActionId(actionId);
    setPreparationContext((current) => ({ ...current, actionId }));
    setWorkflow((current) => ({ ...current, actionId, activeStep: "preformulaire", statuses: { ...current.statuses, preformulaire: "done" } }));
    setSectionState((current) => setActionCreationSectionStatus({ ...current, actionId }, "definir", "done"));
    markPreparationPersisted(actionId);
  }, [initialActionId, markPreparationPersisted, navigationMode, onActionCreated, router, sectionState.activeSection, sectionsEnabled, setPreparationContext, setSectionState, setWorkflow, tabSearchParams, workflow.activeStep]);
  const handlePreparationValidated = useCallback((validated: boolean) => {
    setWorkflow((current) => setActionWorkflowStepStatus(current, "preparation", validated ? "done" : "review"));
    setSectionState((current) => setActionCreationSectionStatus(current, "preparer", validated ? "review" : "todo"));
  }, [setSectionState, setWorkflow]);
  const handleFormalitiesReadiness = useCallback((readiness: { known: boolean; blocked: boolean }) => {
    setFormalitiesState({ actionId: currentActionId, readiness: !readiness.known ? "unknown" : readiness.blocked ? "blocked" : "ready" });
    if (readiness.known) setWorkflow((current) => ({ ...current, statuses: { ...current.statuses, paris: readiness.blocked ? "review" : "done" } }));
    setSectionState((current) => setActionCreationSectionStatus(current, "preparer", !readiness.known ? "todo" : "review"));
  }, [currentActionId, setSectionState, setWorkflow]);
  const handlePassToComplete = useCallback(async (actionId: string) => {
    setTransitionState({ actionId: currentActionId, error: null });
    try {
      const action = await fetchActionById(actionId);
      if (action.id !== actionId) throw new Error("L’action chargée ne correspond pas à cette demande.");
      if (!action.finalizationEligible) throw new Error("Le bilan sera disponible après la fin de l’action.");
      await updateAction(actionId, { actionPhase: "post_action_draft" });
      if (navigationMode === "route") router.replace(buildActionCreationSpaceHref("bilan", { ...(tabSearchParams ?? {}), actionId }));
      setActiveSpace("bilan");
    } catch (error: unknown) {
      setTransitionState({ actionId: currentActionId, error: error instanceof Error && error.message ? error.message : "Impossible d’ouvrir le formulaire complet pour le moment." });
    }
  }, [currentActionId, navigationMode, router, setActiveSpace, tabSearchParams]);
  const actionCreationSearchParams = actionIdForRender ? { ...(tabSearchParams ?? {}), actionId: actionIdForRender } : tabSearchParams;
  useEffect(() => {
    if (navigationMode === "embedded" || !sectionsEnabled || initialSpace !== "prepare" || tabSearchParams?.tab === "after" || !hasLegacySectionUrl(tabSearchParams)) return;
    router.replace(buildActionCreationSectionHref(initialSection, { ...(tabSearchParams ?? {}), actionId: actionIdForRender ?? undefined }));
  }, [actionIdForRender, initialSection, initialSpace, navigationMode, router, sectionsEnabled, tabSearchParams]);
  const handleSectionFormChange = useCallback((form: FormState) => {
    setFormSnapshotState({ actionId: currentActionId, form });
    handleBeforeFormChange(form);
  }, [currentActionId, handleBeforeFormChange]);
  const navigateToSection = useCallback((section: ActionCreationSectionId) => {
    setSectionState((current) => ({ ...current, activeSection: section }));
    if (navigationMode === "route") router.replace(buildActionCreationSectionHref(section, { ...(tabSearchParams ?? {}), actionId: actionIdForRender ?? undefined }));
  }, [actionIdForRender, navigationMode, router, setSectionState, tabSearchParams]);
  const navigateToSpace = useCallback((space: ActionCreationSpace) => {
    setActiveSpace(space);
    if (navigationMode === "route") router.replace(buildActionCreationSpaceHref(space, { ...(tabSearchParams ?? {}), actionId: actionIdForRender ?? undefined }));
  }, [actionIdForRender, navigationMode, router, setActiveSpace, tabSearchParams]);
  const activeStep = renderedWorkflow.activeStep;
  const stepIndex = ACTION_WORKFLOW_STEPS.indexOf(activeStep);
  const activeSectionIndex = ACTION_CREATION_SECTIONS.indexOf(renderedSectionState.activeSection);
  const handleNextStep = useCallback(() => {
    setWorkflow((current) => markActionWorkflowStep(current, activeStep));
    const nextStep = ACTION_WORKFLOW_STEPS[stepIndex + 1];
    if (nextStep) navigateToStep(nextStep);
  }, [activeStep, navigateToStep, setWorkflow, stepIndex]);
  const handlePreviousSection = useCallback(() => {
    const previousSection = ACTION_CREATION_SECTIONS[activeSectionIndex - 1];
    if (previousSection) navigateToSection(previousSection);
  }, [activeSectionIndex, navigateToSection]);
  const handleNextSection = useCallback(() => {
    const nextSection = ACTION_CREATION_SECTIONS[activeSectionIndex + 1];
    if (nextSection) navigateToSection(nextSection);
  }, [activeSectionIndex, navigateToSection]);
  const handleDiscardLocalDraft = useCallback((): boolean => {
    const draftRead = loadDraftSnapshotResult(
      createInitialFormState(defaultActorName, "action"),
      "action",
      actionIdForRender,
    );
    if (draftRead.readError) return false;

    const plannerHandoff = peekPlannerActionHandoff();
    if (!clearPlannerActionHandoff()) return false;
    if (!clearDraft(actionIdForRender)) {
      if (plannerHandoff) writePlannerActionHandoff(plannerHandoff);
      return false;
    }

    const resetSectionState = createActionCreationSectionState(actionIdForRender, "definir");
    const resetWorkflowState = createActionWorkflowState(actionIdForRender, "itineraire");
    setSectionState(resetSectionState);
    setWorkflow(resetWorkflowState);
    saveActionCreationSectionState(resetSectionState);
    saveActionWorkflowState(resetWorkflowState);
    setFormSnapshotState({ actionId: actionIdForRender, form: {} });
    setFormalitiesState({ actionId: actionIdForRender, readiness: "unknown" });
    setTransitionState({ actionId: actionIdForRender, error: null });
    resetPreparationContext();
    setDraftResetVersion((version) => version + 1);

    const searchParams = { ...(tabSearchParams ?? {}), actionId: actionIdForRender ?? undefined };
    if (navigationMode === "route") router.replace(sectionsEnabled
      ? buildActionCreationSectionHref("definir", searchParams)
      : buildActionWorkflowStepHref("itineraire", searchParams));
    return true;
  }, [actionIdForRender, defaultActorName, navigationMode, resetPreparationContext, router, sectionsEnabled, setSectionState, setWorkflow, tabSearchParams]);

  return {
    actionIdForRender,
    actionCreationSearchParams,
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
    initialSpace: activeSpace,
  };
}
