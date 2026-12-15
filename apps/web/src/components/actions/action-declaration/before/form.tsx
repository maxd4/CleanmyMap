"use client";

import { useEffect, useState } from "react";
import { useBeforeActionForm } from "./use-before-action-form";
import { CollectiveEnvironmentalSelector } from "./collective-environmental-selector";
import { PersonalAiCleanwalkPrefill } from "./personal-ai-cleanwalk-prefill";
import type { ActionBeforeDeclarationFormProps } from "./model";
import {
  ActionBeforeHydrationView,
  ActionBeforePublicationView,
  ActionBeforeTerminalView,
} from "./form-status-views";
import { ActionBeforeFormView } from "./action-before-form-view";
import { ActionBeforePersistenceStatus } from "./persistence-status";
import { DEFAULT_COUNTRY_CODE, type CountryCode } from "@/lib/user-location-preference";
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

export function ActionBeforeDeclarationForm({
  actorNameOptions,
  defaultActorName,
  isAuthenticated,
  countryCode,
  userMetadata,
  linkedEventId,
  initialActionId,
  duplicateFromActionId,
  organizationLink,
  preserveCurrentRoute = false,
  initialRecordType = "action",
  onPassToComplete,
  onFormChange,
  onActionPersisted,
  onFormalitiesReadiness,
  signInHref,
  signUpHref,
  guidedWorkflow = false,
  guidedReadiness = "unknown",
  preparationContext,
  renderRoutePlanner,
  plannerOnly = false,
  initialRouteMode,
  activeSection = "all",
  onEditDefinition,
  actionBar,
}: ActionBeforeDeclarationFormProps) {
  const [searchCountryCode, setSearchCountryCode] = useState<CountryCode>(countryCode ?? DEFAULT_COUNTRY_CODE);
  const [collectiveEnvironmentalLink, setCollectiveEnvironmentalLink] = useState<{ reportId: string; publishAggregate: boolean } | null>(null);
  const [shareActionId, setShareActionId] = useState<string | null>(null);
  const focusValidationField = (field?: string) => {
    onEditDefinition?.(field);
    const id = BEFORE_VALIDATION_FIELD_IDS[field ?? "departureLocationLabel"];
    if (!id) return;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (target instanceof HTMLElement) target.focus();
    }));
  };
  const {
    form,
    submissionState,
    errorMessage,
    createdId,
    publishedAction,
    invitationStatuses,
    terminalActionStatus,
    publishedAt,
    publicationState,
    publicationError,
    publicationConfirmationOpen,
    isHydratingAction,
    validationIssues,
    validationIssueFields = [],
    showGroupJoinHelp,
    setShowGroupJoinHelp,
    updateField,
    updateFields,
    handleSubmit,
    requestPublish,
    cancelPublication,
    confirmPublish,
    onContinueComplete,
    persistenceStatus = "clean",
    retryDraftPersistence,
  } = useBeforeActionForm({ actorNameOptions, defaultActorName, isAuthenticated, userMetadata, linkedEventId, initialActionId, duplicateFromActionId, organizationLink, collectiveEnvironmentalLink, initialRecordType, onPassToComplete, onFormChange, onActionPersisted, preparationContext });
  const planner = renderRoutePlanner && !publishedAt && submissionState !== "pending" ? renderRoutePlanner({
    form,
    actionId: createdId ?? initialActionId ?? null,
    onAttachRecommendation: (handoff) => attachPlannerRecommendation(
      form, handoff, createdId ?? initialActionId ?? null, updateFields,
    ),
    onRemoveRecommendation: () => updateFields({ operationalRoute: null, routeCalibrationContext: null, plannerProof: null, ...(form.geometryMethod === "generator" ? { geometryMethod: undefined } : {}) }),
    onPlannerStateChange: (routePlannerOptions, routePlanningMode) => updateFields({ routePlannerOptions, routePlanningMode }),
  }) : null;

  useEffect(() => {
    if (validationIssueFields.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(BEFORE_VALIDATION_FIELD_IDS[validationIssueFields[0]] ?? "");
      if (target instanceof HTMLElement) target.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [validationIssueFields]);

  useEffect(() => {
    if (!publishedAt || !createdId || initialActionId || preserveCurrentRoute) return;
    window.history.replaceState(null, "", `/actions/new?from=before&actionId=${encodeURIComponent(createdId)}`);
  }, [createdId, initialActionId, preserveCurrentRoute, publishedAt]);

  if (isHydratingAction) return <ActionBeforeHydrationView />;
  if (terminalActionStatus) return <ActionBeforeTerminalView status={terminalActionStatus} createdId={createdId} />;
  const unifiedForm = activeSection !== "all" && !plannerOnly;
  if ((submissionState === "success" && (!unifiedForm || publishedAt || publishedAction?.reviewState === "pending_review")) || (unifiedForm && publicationState === "success")) {
    return <><ActionBeforePersistenceStatus status={persistenceStatus} onRetry={() => { void /* fire-and-forget -- the UI status control delegates rejection handling to the workflow. */ retryDraftPersistence(); }} /><ActionBeforePublicationView form={form} publishedAction={publishedAction} createdId={createdId} publishedAt={publishedAt} publicationState={publicationState} publicationError={publicationError} publicationConfirmationOpen={publicationConfirmationOpen} guidedWorkflow={guidedWorkflow} guidedReadiness={guidedReadiness} shareActionId={shareActionId} onRequestPublish={requestPublish} onCancelPublication={cancelPublication} onConfirmPublish={() => { void /* fire-and-forget -- the UI confirmation control delegates rejection handling to the workflow. */ confirmPublish().catch(() => undefined); }} onContinueComplete={onContinueComplete} onShare={setShareActionId} />{planner}</>;
  }

  const resolvedActionBar = actionBar ?? {
    actionId: initialActionId ?? null,
    onPrevious: () => undefined,
    previousDisabled: true,
    isFinalStep: true,
    isAuthenticated,
    signInHref,
    signUpHref,
  };

  const publishDisabled = persistenceStatus !== "account" || submissionState === "pending";
  const retainedPublication = unifiedForm && isAuthenticated && createdId ? <ActionBeforePublicationView
    form={form} publishedAction={publishedAction} createdId={createdId} publishedAt={publishedAt}
    publicationState={publicationState} publicationError={publicationError}
    publicationConfirmationOpen={publicationConfirmationOpen} guidedWorkflow={guidedWorkflow}
    guidedReadiness={guidedReadiness} shareActionId={shareActionId} publishDisabled={publishDisabled} materialTrackingInline
    onRequestPublish={() => { if (!publishDisabled) requestPublish(); }} onCancelPublication={cancelPublication}
    onConfirmPublish={() => { if (!publishDisabled) void confirmPublish(); }}
    onContinueComplete={onContinueComplete} onShare={setShareActionId}
  /> : null;
  const formView = <ActionBeforeFormView activeSection={activeSection} onEditDefinition={focusValidationField} form={form} submissionState={submissionState} validationIssues={validationIssues} validationIssueFields={validationIssueFields} errorMessage={errorMessage} countryCode={searchCountryCode} onCountryCodeChange={setSearchCountryCode} userMetadata={userMetadata} updateField={updateField} updateFields={updateFields} showGroupJoinHelp={showGroupJoinHelp} onToggleGroupJoinHelp={() => setShowGroupJoinHelp((current) => !current)} invitationStatuses={invitationStatuses} handleSubmit={handleSubmit} guidedReadiness={guidedReadiness} persistenceStatus={persistenceStatus} actionId={createdId} organizationScoped={Boolean(organizationLink)} organizationName={organizationLink?.organizationName} isExistingAction={Boolean(initialActionId)} onFormalitiesReadiness={onFormalitiesReadiness} onRetryDraftLoad={retryDraftPersistence} actionBar={resolvedActionBar} routePlanner={planner} initialRouteMode={initialRouteMode} publicationControls={retainedPublication} publicationPending={publicationState === "pending"} />;
  const aiPrefill = <PersonalAiCleanwalkPrefill form={form} updateFields={updateFields} enabled={isAuthenticated && !initialActionId && !isHydratingAction} />;
  const collectiveSelector = isAuthenticated && !initialActionId && !createdId && !isHydratingAction
    ? <CollectiveEnvironmentalSelector value={collectiveEnvironmentalLink} onChange={setCollectiveEnvironmentalLink} /> : null;
  return plannerOnly ? <>{planner ?? <p role="status">Le planificateur n’est pas disponible pour cette action.</p>}</> : unifiedForm ? <>{aiPrefill}{collectiveSelector}{formView}</> : <>{aiPrefill}{collectiveSelector}{formView}{planner}</>;
}
