import { parseOrganizerAccounts, preservePersistedOrganizerPrimary } from "../payload";
import { loadDraftSnapshot } from "../draft-storage";
import { consumePlannerActionHandoff } from "@/lib/route/route-action-handoff";
import { fetchActionById } from "@/lib/actions/http";
import type { FormState } from "../model";
import { isResumablePreAction } from "./model";
import type { ActionPreparationContext } from "@/lib/actions/action-preparation-context";
import { applyPreparationContextToForm, mergePlannerHandoffIntoForm } from "./preparation-hydration";
import { buildBeforeActionFormFromAction, createInitialBeforeActionForm } from "./before-action-form-conversions";
import type { BeforeActionRecordSetters } from "./use-before-action-workflow";

type StateSetter<T> = Dispatch<SetStateAction<T>>;

function sameFormValue(current: unknown, next: unknown): boolean {
  return JSON.stringify(current ?? null) === JSON.stringify(next ?? null);
}

export function mergeBeforeActionHydrationWithLocalChanges(
  initialForm: FormState,
  currentForm: FormState,
  hydratedForm: FormState,
): FormState {
  const merged = { ...hydratedForm };
  for (const key of Object.keys(currentForm) as Array<keyof FormState>) {
    if (!sameFormValue(initialForm[key], currentForm[key])) {
      merged[key] = currentForm[key] as never;
    }
  }
  return merged;
}

export function preservePersistedPrimaryOrganizerHydration(
  preservedForm: FormState,
  hydratedForm: Pick<FormState, "organizerAccounts" | "organizerName">,
): FormState {
  const persistedPrimaryId = parseOrganizerAccounts(hydratedForm.organizerAccounts)[0];
  if (!persistedPrimaryId) return preservedForm;
  return {
    ...preservedForm,
    organizerAccounts: preservePersistedOrganizerPrimary(
      preservedForm.organizerAccounts,
      persistedPrimaryId,
    ).join(", "),
    ...(preservedForm.organizerType === "spontaneous"
      ? { organizerName: hydratedForm.organizerName }
      : {}),
  };
}

export function applyFetchedBeforeAction({
  action,
  resolvedDefaultActorName,
  initialRecordType,
  setForm,
  onFormChange,
  setCreatedId,
  setPublishedAction,
  setInvitationStatuses,
  setPublishedAt,
  setTerminalActionStatus,
  setSubmissionState,
  setPersistenceStatus,
  setIsHydratingAction,
  preparationContext,
  initialForm,
  currentForm,
}: {
  action: Awaited<ReturnType<typeof fetchActionById>>;
  resolvedDefaultActorName: string;
  initialRecordType: "action";
  setIsHydratingAction: StateSetter<boolean>;
  preparationContext?: ActionPreparationContext;
  initialForm: FormState;
  currentForm: FormState;
} & BeforeActionRecordSetters) {
  if (action.actionPhase !== "pre_action") throw new Error("Cette action n'est plus une pré-action publiable.");
  if (!isResumablePreAction(action)) {
    if (action.status !== "rejected" && action.status !== "cancelled") throw new Error("Cette pré-action ne peut pas être reprise dans ce parcours.");
    setCreatedId(action.id); setPublishedAction(action); setInvitationStatuses(action.manualInvitationStatuses ?? []); setPublishedAt(null); setTerminalActionStatus(action.status); setSubmissionState("success"); setIsHydratingAction(false); return;
  }
  const nextForm = buildBeforeActionFormFromAction({
    action,
    resolvedDefaultActorName,
    initialRecordType,
  });
  const handoff = consumePlannerActionHandoff();
  const matchingHandoff = handoff?.actionId === action.id ? handoff : null;
  const hydratedForm = applyPreparationContextToForm(
    mergePlannerHandoffIntoForm(nextForm, matchingHandoff),
    preparationContext,
  );
  const localDraft = loadDraftSnapshot(
    createInitialBeforeActionForm(resolvedDefaultActorName, initialRecordType),
    initialRecordType,
    action.id,
  )?.form;
  const hydratedWithLocalDraft = localDraft
    ? mergeBeforeActionHydrationWithLocalChanges(initialForm, localDraft, hydratedForm)
    : hydratedForm;
  const preservedForm = mergeBeforeActionHydrationWithLocalChanges(initialForm, currentForm, hydratedWithLocalDraft);
  const formWithPersistedPrimary = preservePersistedPrimaryOrganizerHydration(preservedForm, hydratedForm);
  setForm(formWithPersistedPrimary); onFormChange?.(formWithPersistedPrimary); setCreatedId(action.id); setPublishedAction(action); setInvitationStatuses(action.manualInvitationStatuses ?? []); setPublishedAt(action.publishedAt ?? null); setTerminalActionStatus(null); setSubmissionState("idle"); setPersistenceStatus(localDraft || matchingHandoff ? "unsaved" : "account"); setIsHydratingAction(false);
}
import type { Dispatch, SetStateAction } from "react";
