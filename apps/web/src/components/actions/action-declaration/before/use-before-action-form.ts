import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { ActionEditorRecord } from "@/lib/actions/http";
import type { ActionManualInvitationStatusRecord } from "@/lib/actions/participation/registration-records";
import type { FormState } from "../model";
import {
  createActionCreationRequestId,
  loadDraftSnapshot,
  loadDraftSnapshotResult,
  saveDraft,
} from "../draft-storage";
import {
  buildPreActionSummaryNote,
  sanitizePreActionForm,
  type ActionBeforeDeclarationFormProps,
  type TerminalPreActionStatus,
} from "./model";
import {
  useBeforeActionFieldUpdates,
  useBeforeActionHydration,
  useBeforeActionPublication,
  useBeforeActionSubmission,
  mergeBeforeActionHydrationWithLocalChanges,
  resolveBeforeActionMutationId,
} from "./use-before-action-workflow";
import { buildBeforeActionFallbackForm } from "./before-action-form-conversions";
import { useBeforeActionPersistence } from "./use-before-action-persistence";
import { fetchActionDuplicatePrefill } from "@/lib/actions/http-action-editor";
import { applyDuplicatePrefillPreservingLocalChanges } from "./duplicate-prefill";

export { persistBeforeAction } from "./use-before-action-workflow";

function useBeforeActionDraftHydration({
  initialActionId,
  initialRecordType,
  duplicateFromActionId,
  fallbackForm,
  form,
  setForm,
  onFormChange,
  retryGeneration,
  setCreationRequestId,
  creationRequestId,
}: {
  initialActionId?: string | null;
  initialRecordType: "action";
  duplicateFromActionId?: string | null;
  fallbackForm: FormState;
  form: FormState;
  setForm: Dispatch<SetStateAction<FormState>>;
  onFormChange?: (form: FormState) => void;
  retryGeneration: number;
  setCreationRequestId: Dispatch<SetStateAction<string | null>>;
  creationRequestId: string | null;
}) {
  const fallbackFormRef = useRef(fallbackForm);
  const currentFormRef = useRef(form);
  const onFormChangeRef = useRef(onFormChange);
  const lastHydrationAttemptRef = useRef<number | null>(null);
  useEffect(() => {
    currentFormRef.current = form;
    onFormChangeRef.current = onFormChange;
  }, [form, onFormChange]);

  useEffect(() => {
    if (initialActionId || duplicateFromActionId) {
      return;
    }
    if (lastHydrationAttemptRef.current === retryGeneration) return;
    lastHydrationAttemptRef.current = retryGeneration;
    const draftResult = loadDraftSnapshotResult(fallbackFormRef.current, initialRecordType, null);
    if (draftResult.readError || !draftResult.snapshot) return;
    const snapshot = draftResult.snapshot;
    if (snapshot.creationRequestId) {
      setCreationRequestId((current) => snapshot.creationRequestId ?? current);
    }
    const nextForm = mergeBeforeActionHydrationWithLocalChanges(
      fallbackFormRef.current,
      currentFormRef.current,
      snapshot.form,
    );
    setForm(nextForm);
    onFormChangeRef.current?.(nextForm);
    saveDraft(
      sanitizePreActionForm(nextForm),
      undefined,
      null,
      null,
      snapshot.creationRequestId ?? creationRequestId,
    );
  }, [creationRequestId, duplicateFromActionId, initialActionId, initialRecordType, retryGeneration, setCreationRequestId, setForm]);

  // A new form has no remote record to await; server hydration has its own
  // state, and a local draft is restored without hiding the form.
  return true;
}

function continueToComplete(
  form: FormState,
  createdId: string | null,
  actionId: string | null | undefined,
  creationRequestId: string | null,
  onPassToComplete: (actionId: string) => void | Promise<void>,
): void | Promise<void> {
  if (!createdId) return;
  saveDraft(sanitizePreActionForm(form), undefined, null, actionId ?? createdId, creationRequestId);
  return onPassToComplete(createdId);
}

type UseBeforeActionFormProps = ActionBeforeDeclarationFormProps;

export function useBeforeActionForm(props: UseBeforeActionFormProps) {
  return useBeforeActionFormRuntime(props);
}

function useBeforeActionFormRuntime({
  actorNameOptions,
  defaultActorName,
  isAuthenticated,
  userMetadata,
  linkedEventId,
  initialActionId,
  duplicateFromActionId,
  organizationLink,
  initialRecordType = "action",
  onPassToComplete,
  onFormChange,
  onActionPersisted,
  preparationContext,
}: UseBeforeActionFormProps) {
  const resolvedDefaultActorName = actorNameOptions.includes(defaultActorName) ? defaultActorName : actorNameOptions[0] ?? userMetadata.userId;
  const fallbackForm = buildBeforeActionFallbackForm(actorNameOptions, resolvedDefaultActorName, initialRecordType);
  const initialDraft = loadDraftSnapshot(fallbackForm, initialRecordType, initialActionId ?? null);
  const [creationRequestId, setCreationRequestId] = useState<string | null>(
    () => initialDraft?.creationRequestId ?? createActionCreationRequestId(),
  );
  const [storedForm, setForm] = useState<FormState>(() => fallbackForm);
  const linkedOrganizationName = organizationLink?.organizationName?.trim();
  const form = useMemo(() => linkedOrganizationName && !initialActionId
    ? { ...storedForm, organizerType: "company" as const, associationName: linkedOrganizationName, organizerName: linkedOrganizationName }
    : storedForm, [initialActionId, linkedOrganizationName, storedForm]);
  const { persistenceStatus, setPersistenceStatus, retryGeneration, retryDraftPersistence } = useBeforeActionPersistence({ fallbackForm, initialActionId });
  const [submissionState, setSubmissionState] = useState<"idle" | "pending" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [publishedAction, setPublishedAction] = useState<ActionEditorRecord | null>(null);
  const [invitationStatuses, setInvitationStatuses] = useState<ActionManualInvitationStatusRecord[]>([]);
  const [terminalActionStatus, setTerminalActionStatus] = useState<TerminalPreActionStatus | null>(null);
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [publicationState, setPublicationState] = useState<"idle" | "pending" | "success" | "error">("idle");
  const [publicationError, setPublicationError] = useState<string | null>(null);
  const [publicationConfirmationOpen, setPublicationConfirmationOpen] = useState(false);
  const [duplicateLoadedFor, setDuplicateLoadedFor] = useState<string | null>(null);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [validationIssueFields, setValidationIssueFields] = useState<Array<"actionTitle" | "actionDate" | "associationName" | "organizerType" | "departureLocationLabel" | "arrivalLocationLabel" | "meetingTime" | "departureTime" | "durationMinutes" | "eventStartTime" | "eventEndTime" | "volunteersCount" | "volunteerParticipation">>([]);
  const [showGroupJoinHelp, setShowGroupJoinHelp] = useState(false);
  const persistedActionId = resolveBeforeActionMutationId(initialActionId, createdId);
  const currentFormRef = useRef(form);
  const onFormChangeRef = useRef(onFormChange);
  const duplicateRequestRef = useRef<{
    sourceId: string;
    requestForm: FormState;
    promise: ReturnType<typeof fetchActionDuplicatePrefill>;
  } | null>(null);
  const duplicateSyncSourceRef = useRef<string | null>(null);

  useEffect(() => {
    currentFormRef.current = form;
    onFormChangeRef.current = onFormChange;
  }, [form, onFormChange]);

  const draftHydrationReady = useBeforeActionDraftHydration({ initialActionId, initialRecordType, duplicateFromActionId, fallbackForm, form, setForm, onFormChange, retryGeneration, setCreationRequestId, creationRequestId });
  const isHydratingAction = useBeforeActionHydration({ resolvedDefaultActorName, initialActionId, initialRecordType, form, setForm, onFormChange, setCreatedId, createdId, setPublishedAction, setInvitationStatuses, setPublishedAt, setTerminalActionStatus, setSubmissionState, errorMessage, setErrorMessage, setPersistenceStatus, preparationContext });
  useEffect(() => {
    if (!duplicateFromActionId || initialActionId) {
      duplicateRequestRef.current = null;
      duplicateSyncSourceRef.current = null;
      return;
    }

    const existingRequest = duplicateRequestRef.current;
    if (existingRequest?.sourceId === duplicateFromActionId) return;

    const request = {
      sourceId: duplicateFromActionId,
      requestForm: currentFormRef.current,
      promise: fetchActionDuplicatePrefill(duplicateFromActionId),
    };
    duplicateRequestRef.current = request;

    void request.promise.then((prefill) => {
      if (duplicateRequestRef.current !== request) return;
      setForm((current) => applyDuplicatePrefillPreservingLocalChanges(request.requestForm, current, prefill));
      setDuplicateLoadedFor(request.sourceId);
    }).catch((error: unknown) => {
      if (duplicateRequestRef.current !== request) return;
      setErrorMessage(error instanceof Error ? error.message : "Impossible de réutiliser cette action.");
      setDuplicateLoadedFor(request.sourceId);
    });
  }, [duplicateFromActionId, initialActionId, setErrorMessage, setForm]);

  useEffect(() => {
    if (!duplicateFromActionId || initialActionId || duplicateLoadedFor !== duplicateFromActionId) return;
    if (duplicateSyncSourceRef.current === duplicateFromActionId) return;
    duplicateSyncSourceRef.current = duplicateFromActionId;
    onFormChangeRef.current?.(form);
  }, [duplicateFromActionId, duplicateLoadedFor, form, initialActionId]);
  const { updateField, updateFields } = useBeforeActionFieldUpdates({ form, draftActionId: persistedActionId, creationRequestId, linkedEventId, submissionState, persistenceStatus, isAuthenticated, setForm, onFormChange, setPersistenceStatus, setSubmissionState, setErrorMessage, setValidationIssues, setValidationIssueFields });
  const handleSubmit = useBeforeActionSubmission({ form, submissionState, actionId: persistedActionId, creationRequestId, linkedEventId, organizationLink, userMetadata, isAuthenticated, persistenceStatus, setSubmissionState, setPersistenceStatus, setErrorMessage, setValidationIssues, setValidationIssueFields, setCreatedId, setPublishedAction, setPublishedAt, onActionPersisted });
  const { requestPublish, cancelPublication, confirmPublish } = useBeforeActionPublication({ createdId, publishedAt, publicationState, setForm, setPublishedAction, setCreatedId, setPublishedAt, setPublicationState, setPublicationError, setPublicationConfirmationOpen });
  const shareLink = createdId ? `/sections/rejoindre-une-action?actionId=${encodeURIComponent(createdId)}` : null;
  const summaryNote = useMemo(() => buildPreActionSummaryNote(form), [form]);
  const onContinueComplete = () => {
    const continuation = continueToComplete(form, createdId, persistedActionId, creationRequestId, onPassToComplete);
    if (continuation instanceof Promise) {
      void continuation.catch(() => undefined);
    }
  };

  return { form, submissionState, errorMessage, createdId, publishedAction, invitationStatuses, terminalActionStatus, publishedAt, publicationState, publicationError, publicationConfirmationOpen, isHydratingAction: !draftHydrationReady || isHydratingAction || Boolean(duplicateFromActionId && duplicateLoadedFor !== duplicateFromActionId), validationIssues, validationIssueFields, showGroupJoinHelp, setShowGroupJoinHelp, shareLink, summaryNote, updateField, updateFields, handleSubmit, requestPublish, cancelPublication, confirmPublish, onContinueComplete, persistenceStatus, retryDraftPersistence };
}
