"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useBeforeActionForm } from "./use-before-action-form";
import { PersonalAiCleanwalkPrefill } from "./personal-ai-cleanwalk-prefill";
import type { ActionBeforeDeclarationFormProps } from "./model";
import {
  ActionBeforeHydrationView,
  ActionBeforePublicationView,
  ActionBeforeTerminalView,
} from "./form-status-views";
import { ActionBeforeFormView } from "./action-before-form-view";
import { ActionBeforePersistenceStatus } from "./persistence-status";
import { DEFAULT_COUNTRY_CODE, parseCountryCode, type CountryCode } from "@/lib/user-location-preference";
import { attachPlannerRecommendation } from "./planner-form-attachment";

const BEFORE_VALIDATION_FIELD_IDS: Record<string, string> = {
  actionTitle: "before-action-title",
  actionDate: "before-action-date",
  associationName: "before-organizer-structure",
  organizerType: "action-organizer-type",
  departureLocationLabel: "before-departure-location",
  arrivalLocationLabel: "before-arrival-location",
  meetingTime: "before-meeting-time",
  departureTime: "before-departure-time",
  durationMinutes: "before-duration-minutes-hours",
  eventStartTime: "before-action-event-start",
  eventEndTime: "before-action-event-end",
  volunteersCount: "before-volunteers-count",
};

function resolveActionSearchCountry(countryCode: string | null | undefined, preferredCountry: string | null | undefined): CountryCode {
  const selectedCountry = parseCountryCode(countryCode);
  if (selectedCountry) return selectedCountry;
  return parseCountryCode(preferredCountry) ?? DEFAULT_COUNTRY_CODE;
}

type BeforeFormControllerState = ReturnType<typeof useBeforeActionForm>;

function ActionBeforePublicationResult({ state, planner, guidedWorkflow, guidedReadiness, shareActionId, onShare }: {
  state: BeforeFormControllerState;
  planner: ReactNode;
  guidedWorkflow: boolean;
  guidedReadiness: ActionBeforeDeclarationFormProps["guidedReadiness"];
  shareActionId: string | null;
  onShare: (id: string | null) => void;
}) {
  return <>
    <ActionBeforePersistenceStatus status={state.persistenceStatus ?? "clean"} onRetry={() => {
      void /* fire-and-forget -- the UI status control delegates rejection handling to the workflow. */ state.retryDraftPersistence();
    }} />
    <ActionBeforePublicationView
      form={state.form} publishedAction={state.publishedAction} createdId={state.createdId}
      publishedAt={state.publishedAt} publicationState={state.publicationState}
      publicationError={state.publicationError} publicationConfirmationOpen={state.publicationConfirmationOpen}
      guidedWorkflow={guidedWorkflow} guidedReadiness={guidedReadiness ?? "unknown"} shareActionId={shareActionId}
      onRequestPublish={state.requestPublish} onCancelPublication={state.cancelPublication}
      onConfirmPublish={() => { void /* UI confirmation delegates rejection handling to the workflow. */ state.confirmPublish().catch(() => undefined); }}
      onContinueComplete={state.onContinueComplete} onShare={onShare}
    />
    {planner}
  </>;
}

function focusBeforeDefinitionField(field: string | undefined, onEditDefinition: ActionBeforeDeclarationFormProps["onEditDefinition"]): void {
  onEditDefinition?.(field);
  const id = BEFORE_VALIDATION_FIELD_IDS[field ?? "departureLocationLabel"];
  if (!id) return;
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    const target = document.getElementById(id);
    if (target instanceof HTMLElement) target.focus();
  }));
}

function useBeforeValidationIssueFocus(validationIssueFields: string[]): void {
  useEffect(() => {
    if (validationIssueFields.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(BEFORE_VALIDATION_FIELD_IDS[validationIssueFields[0]] ?? "");
      if (target instanceof HTMLElement) target.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [validationIssueFields]);
}

function usePublishedActionRouteSync(publishedAt: string | null, createdId: string | null, initialActionId: string | null | undefined, preserveCurrentRoute: boolean): void {
  useEffect(() => {
    if (!publishedAt || !createdId || initialActionId || preserveCurrentRoute) return;
    window.history.replaceState(null, "", `/actions/new?from=before&actionId=${encodeURIComponent(createdId)}`);
  }, [createdId, initialActionId, preserveCurrentRoute, publishedAt]);
}

function resolveUnifiedBeforeForm(props: ActionBeforeDeclarationFormProps): boolean {
  return (props.activeSection ?? "all") !== "all" && !(props.plannerOnly ?? false);
}

function isBeforePublicationComplete(state: BeforeFormControllerState, unifiedForm: boolean): boolean {
  const completedSubmission = state.submissionState === "success" &&
    (!unifiedForm || state.publishedAt || state.publishedAction?.reviewState === "pending_review");
  return Boolean(completedSubmission || (unifiedForm && state.publicationState === "success"));
}

function useBeforeFormController(props: ActionBeforeDeclarationFormProps): BeforeFormControllerState {
  return useBeforeActionForm({
    actorNameOptions: props.actorNameOptions, defaultActorName: props.defaultActorName,
    isAuthenticated: props.isAuthenticated, userMetadata: props.userMetadata, linkedEventId: props.linkedEventId,
    initialActionId: props.initialActionId, duplicateFromActionId: props.duplicateFromActionId,
    organizationLink: props.organizationLink, initialRecordType: props.initialRecordType ?? "action",
    onPassToComplete: props.onPassToComplete, onFormChange: props.onFormChange,
    onActionPersisted: props.onActionPersisted, preparationContext: props.preparationContext,
  });
}

function renderBeforePlanner(
  props: ActionBeforeDeclarationFormProps,
  state: BeforeFormControllerState,
): ReactNode {
  if (!props.renderRoutePlanner || state.publishedAt || state.submissionState === "pending") return null;
  return props.renderRoutePlanner({
    form: state.form,
    actionId: state.createdId ?? props.initialActionId ?? null,
    onAttachRecommendation: (handoff) => attachPlannerRecommendation(
      state.form, handoff, state.createdId ?? props.initialActionId ?? null, state.updateFields,
    ),
    onRemoveRecommendation: () => state.updateFields({ operationalRoute: null, routeCalibrationContext: null, plannerProof: null, ...(state.form.geometryMethod === "generator" ? { geometryMethod: undefined } : {}) }),
    onPlannerStateChange: (routePlannerOptions, routePlanningMode) => state.updateFields({ routePlannerOptions, routePlanningMode }),
  });
}

function ActionBeforeInlinePublication({ enabled, state, props, shareActionId, onShare }: {
  enabled: boolean;
  state: BeforeFormControllerState;
  props: ActionBeforeDeclarationFormProps;
  shareActionId: string | null;
  onShare: (id: string | null) => void;
}) {
  if (!enabled || !state.createdId) return null;
  const publishDisabled = state.persistenceStatus !== "account" || state.submissionState === "pending";
  return <ActionBeforePublicationView
    form={state.form} publishedAction={state.publishedAction} createdId={state.createdId} publishedAt={state.publishedAt}
    publicationState={state.publicationState} publicationError={state.publicationError}
    publicationConfirmationOpen={state.publicationConfirmationOpen} guidedWorkflow={props.guidedWorkflow ?? false}
    guidedReadiness={props.guidedReadiness ?? "unknown"} shareActionId={shareActionId} publishDisabled={publishDisabled} materialTrackingInline
    onRequestPublish={() => { if (!publishDisabled) state.requestPublish(); }} onCancelPublication={state.cancelPublication}
    onConfirmPublish={() => { if (!publishDisabled) void state.confirmPublish(); }}
    onContinueComplete={state.onContinueComplete} onShare={onShare}
  />;
}

function ActionBeforeFormLayout({ plannerOnly, unifiedForm, planner, aiPrefill, formView }: {
  plannerOnly: boolean;
  unifiedForm: boolean;
  planner: ReactNode;
  aiPrefill: ReactNode;
  formView: ReactNode;
}) {
  if (plannerOnly) return <>{planner ?? <p role="status">Le planificateur n’est pas disponible pour cette action.</p>}</>;
  return <>{aiPrefill}{formView}{unifiedForm ? null : planner}</>;
}

function ActionBeforeRegularView({ props, state, planner, searchCountryCode, onCountryCodeChange, shareActionId, onShare, onEditField }: {
  props: ActionBeforeDeclarationFormProps;
  state: BeforeFormControllerState;
  planner: ReactNode;
  searchCountryCode: CountryCode;
  onCountryCodeChange: (code: CountryCode) => void;
  shareActionId: string | null;
  onShare: (id: string | null) => void;
  onEditField: (field?: string) => void;
}) {
  const activeSection = props.activeSection ?? "all";
  const plannerOnly = props.plannerOnly ?? false;
  const unifiedForm = activeSection !== "all" && !plannerOnly;
  const actionBar = props.actionBar ?? {
    actionId: props.initialActionId ?? null,
    onPrevious: () => undefined,
    previousDisabled: true,
    isFinalStep: true,
    isAuthenticated: props.isAuthenticated,
    signInHref: props.signInHref,
    signUpHref: props.signUpHref,
  };
  const retainedPublication = <ActionBeforeInlinePublication enabled={unifiedForm && props.isAuthenticated} state={state}
    props={props} shareActionId={shareActionId} onShare={onShare} />;
  const formView = <ActionBeforeFormView
    activeSection={activeSection} onEditDefinition={onEditField} form={state.form} submissionState={state.submissionState}
    validationIssues={state.validationIssues} validationIssueFields={state.validationIssueFields ?? []}
    errorMessage={state.errorMessage} countryCode={searchCountryCode} onCountryCodeChange={onCountryCodeChange}
    userMetadata={props.userMetadata} updateField={state.updateField} updateFields={state.updateFields}
    showGroupJoinHelp={state.showGroupJoinHelp} onToggleGroupJoinHelp={() => state.setShowGroupJoinHelp((current) => !current)}
    invitationStatuses={state.invitationStatuses} handleSubmit={state.handleSubmit}
    guidedReadiness={props.guidedReadiness ?? "unknown"} persistenceStatus={state.persistenceStatus ?? "clean"}
    actionId={state.createdId} organizationScoped={Boolean(props.organizationLink)}
    organizationName={props.organizationLink?.organizationName} isExistingAction={Boolean(props.initialActionId)}
    onFormalitiesReadiness={props.onFormalitiesReadiness} onRetryDraftLoad={state.retryDraftPersistence}
    actionBar={actionBar} routePlanner={planner} initialRouteMode={props.initialRouteMode}
    publicationControls={retainedPublication} publicationPending={state.publicationState === "pending"}
  />;
  const aiPrefill = <PersonalAiCleanwalkPrefill form={state.form} updateFields={state.updateFields}
    enabled={props.isAuthenticated && !props.initialActionId && !state.isHydratingAction} />;
  return <ActionBeforeFormLayout plannerOnly={plannerOnly} unifiedForm={unifiedForm} planner={planner}
    aiPrefill={aiPrefill} formView={formView} />;
}

export function ActionBeforeDeclarationForm(props: ActionBeforeDeclarationFormProps) {
  const [searchCountryCode, setSearchCountryCode] = useState<CountryCode>(props.countryCode ?? DEFAULT_COUNTRY_CODE);
  const [shareActionId, setShareActionId] = useState<string | null>(null);
  const controller = useBeforeFormController(props);
  const effectiveSearchCountry = resolveActionSearchCountry(controller.form.actionCountryCode, searchCountryCode);
  const planner = renderBeforePlanner(props, controller);
  const validationIssueFields = controller.validationIssueFields ?? [];
  useBeforeValidationIssueFocus(validationIssueFields);
  usePublishedActionRouteSync(controller.publishedAt, controller.createdId, props.initialActionId, props.preserveCurrentRoute ?? false);
  const onEditField = (field?: string) => focusBeforeDefinitionField(field, props.onEditDefinition);
  if (controller.isHydratingAction) return <ActionBeforeHydrationView />;
  if (controller.terminalActionStatus) return <ActionBeforeTerminalView status={controller.terminalActionStatus} createdId={controller.createdId} />;
  const unifiedForm = resolveUnifiedBeforeForm(props);
  const publicationComplete = isBeforePublicationComplete(controller, unifiedForm);
  if (publicationComplete) return <ActionBeforePublicationResult state={controller} planner={planner}
    guidedWorkflow={props.guidedWorkflow ?? false} guidedReadiness={props.guidedReadiness ?? "unknown"}
    shareActionId={shareActionId} onShare={setShareActionId} />;
  return <ActionBeforeRegularView props={props} state={controller} planner={planner}
    searchCountryCode={effectiveSearchCountry} onCountryCodeChange={(countryCode) => {
      setSearchCountryCode(countryCode);
      controller.updateField("actionCountryCode", countryCode);
    }}
    shareActionId={shareActionId} onShare={setShareActionId} onEditField={onEditField} />;
}
