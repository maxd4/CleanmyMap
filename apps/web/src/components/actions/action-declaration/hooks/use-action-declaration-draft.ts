import type { Dispatch, SetStateAction } from "react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  clearDraft,
  createActionCreationRequestId,
  loadDraftSnapshotResult,
  retryDraftLoad,
  saveDraft,
  subscribeToDraftChanges,
  type ActionDeclarationDraftGeometry,
} from "../draft-storage";
import { consumePlannerActionHandoff } from "@/lib/route/route-action-handoff";
import { applyPlannerActionHandoffToForm } from "../utils/action-declaration-draft.model";
import type {
  FormState,
} from "../model";
import type { ActionDrawing, ActionGeometrySource } from "@/lib/actions/types";

type UseActionDeclarationDraftParams = {
  initialActionId?: string | null;
  disableStorage?: boolean;
  createCleanForm: () => FormState;
  setForm: Dispatch<SetStateAction<FormState>>;
  setManualDrawingState: Dispatch<SetStateAction<ActionDrawing | null>>;
  setManualDrawingSource: Dispatch<SetStateAction<ActionGeometrySource | null>>;
  setHasAttemptedSubmit: Dispatch<SetStateAction<boolean>>;
  onBusinessDataChange?: () => void;
  onFormIdentityChange?: () => void;
};

const EMPTY_DRAFT_LOAD_RESULT = { snapshot: null, readError: false } as const;
const subscribeWithoutDraftStorage = () => () => undefined;

export function useActionDeclarationDraft({
  initialActionId,
  disableStorage = false,
  createCleanForm,
  setForm,
  setManualDrawingState,
  setManualDrawingSource,
  setHasAttemptedSubmit,
  onBusinessDataChange,
  onFormIdentityChange,
}: UseActionDeclarationDraftParams) {
  const draftLoadResult = useSyncExternalStore(
    disableStorage ? subscribeWithoutDraftStorage : subscribeToDraftChanges,
    () => {
      if (disableStorage) return EMPTY_DRAFT_LOAD_RESULT;
      if (initialActionId) {
        return EMPTY_DRAFT_LOAD_RESULT;
      }
      // /actions/new is an action-only entry point. Historical clean_place
      // records remain readable when explicitly hydrated by id, but a local
      // draft cannot turn this form back into an observation entry point.
      return loadDraftSnapshotResult(createCleanForm(), "action");
    },
    () => EMPTY_DRAFT_LOAD_RESULT,
  );
  useEffect(() => {
    if (!initialActionId) return;
    const controller = new AbortController();
    void fetch(`/api/actions/${encodeURIComponent(initialActionId)}/collection-price`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const price = await response.json() as { status?: string; amountCents?: number | null };
        if (price.status !== "unknown" && price.status !== "free" && price.status !== "paid") return;
        const status = price.status;
        setForm(current => current.collectionDeclaration ? { ...current, collectionDeclaration: {
          ...current.collectionDeclaration, privatePrice: { status, loaded: true, euros: typeof price.amountCents === "number" ? String(price.amountCents / 100) : "" },
        } } : current);
      }).catch(() => {
        if (!controller.signal.aborted) console.warn("Lecture du prix privé indisponible.");
      });
    return () => controller.abort();
  }, [initialActionId, setForm]);
  const pendingDraft = draftLoadResult.snapshot;
  const [creationRequestId, setCreationRequestId] = useState<string | null>(
    () => initialActionId ? null : pendingDraft?.creationRequestId ?? createActionCreationRequestId(),
  );
  const [isDraftResumed, setIsDraftResumed] = useState(false);
  const plannerHandoffConsumedRef = useRef<boolean>(false);

  useEffect(() => {
    if (disableStorage || initialActionId || pendingDraft || plannerHandoffConsumedRef.current) {
      return;
    }
    plannerHandoffConsumedRef.current = true;
    const handoff = consumePlannerActionHandoff();
    if (!handoff) return;
    // The planner handoff is an external session-storage snapshot, so hydrate the
    // form once after the client-only boundary has been established.
    onFormIdentityChange?.();
    setForm((current) => applyPlannerActionHandoffToForm(current, handoff));
    onBusinessDataChange?.();
  }, [disableStorage, initialActionId, onBusinessDataChange, onFormIdentityChange, pendingDraft, setForm]);

  const handleResumeDraft = useCallback(() => {
    if (!pendingDraft) return;
    setIsDraftResumed(true);
    if (pendingDraft.creationRequestId && pendingDraft.creationRequestId !== creationRequestId) {
      setCreationRequestId(pendingDraft.creationRequestId);
    }
    onFormIdentityChange?.();
    setForm(pendingDraft.form);
    onBusinessDataChange?.();
    setManualDrawingState(pendingDraft.manualDrawing ?? null);
    setManualDrawingSource(pendingDraft.manualDrawingSource ?? null);
    setHasAttemptedSubmit(false);
  }, [
    creationRequestId,
    pendingDraft,
    onBusinessDataChange,
    setForm,
    setHasAttemptedSubmit,
    setManualDrawingSource,
    setManualDrawingState,
    onFormIdentityChange,
  ]);

  const handleIgnoreDraft = useCallback(() => {
    if (!disableStorage) clearDraft();
    setIsDraftResumed(false);
    setCreationRequestId(createActionCreationRequestId());
    onFormIdentityChange?.();
    setForm(createCleanForm());
    onBusinessDataChange?.();
    setHasAttemptedSubmit(false);
  }, [createCleanForm, disableStorage, onBusinessDataChange, onFormIdentityChange, setForm, setHasAttemptedSubmit]);

  const saveDraftIfAllowed = useCallback(
    (
      form: FormState,
      draftGeometry?: ActionDeclarationDraftGeometry,
      shouldSave = true,
    ) => {
      if (!disableStorage && (!pendingDraft || isDraftResumed) && shouldSave) {
        saveDraft(form, undefined, draftGeometry, null, creationRequestId);
      }
    },
    [creationRequestId, disableStorage, isDraftResumed, pendingDraft],
  );

  return {
    pendingDraft,
    isDraftResumed,
    creationRequestId,
    draftStorageReadError: draftLoadResult.readError,
    retryDraftLoad,
    saveDraftIfAllowed,
    clearDraft,
    handleResumeDraft,
    handleIgnoreDraft,
  };
}
