import type { FormState } from "../model";
import { SPONTANEOUS_PENDING_ORGANIZER_LABEL } from "@/lib/actions/organizer-type";

function captureActiveOrganizerDraft(previousForm: FormState) {
  if (!previousForm.organizerType) return previousForm.organizerTypeDrafts;
  return {
    ...previousForm.organizerTypeDrafts,
    [previousForm.organizerType]: {
      organizerId: previousForm.organizerId,
      organizerName: previousForm.organizerName,
      associationName: previousForm.associationName,
      ...(previousForm.organizerReferenceStatus
        ? { organizerReferenceStatus: previousForm.organizerReferenceStatus }
        : {}),
    },
  };
}

function restoreOrganizerDraft(
  nextForm: FormState,
  previousForm: FormState,
  nextOrganizerType: keyof FormState["organizerTypeDrafts"] | "",
) {
  const organizerTypeDrafts = captureActiveOrganizerDraft(previousForm);
  const restored = nextOrganizerType ? organizerTypeDrafts[nextOrganizerType] : undefined;
  nextForm.organizerTypeDrafts = organizerTypeDrafts;
  nextForm.organizerId = restored?.organizerId ?? null;
  nextForm.organizerName = restored?.organizerName ?? (nextOrganizerType === "spontaneous"
    ? nextForm.organizerAccounts.trim()
      ? SPONTANEOUS_PENDING_ORGANIZER_LABEL
      : nextForm.actorName
    : "");
  nextForm.associationName = restored?.associationName ?? (nextOrganizerType === "spontaneous" ? "Action spontanée" : "");
  nextForm.organizerReferenceStatus = restored?.organizerReferenceStatus ?? null;
}

function applyOrganizerNameUpdate(nextForm: FormState, updates: Partial<FormState>) {
  nextForm.organizerId = null;
  nextForm.associationName = nextForm.organizerType === "spontaneous"
    ? "Action spontanée"
    : String(updates.organizerName ?? "").trim();
}

function persistActiveOrganizerDraft(nextForm: FormState) {
  if (!nextForm.organizerType) return;
  nextForm.organizerTypeDrafts = {
    ...nextForm.organizerTypeDrafts,
    [nextForm.organizerType]: {
      organizerId: nextForm.organizerId,
      organizerName: nextForm.organizerName,
      associationName: nextForm.associationName,
      ...(nextForm.organizerReferenceStatus
        ? { organizerReferenceStatus: nextForm.organizerReferenceStatus }
        : {}),
    },
  };
}

export function applyOrganizerFormUpdates(
  nextForm: FormState,
  previousForm: FormState,
  updates: Partial<FormState>,
): void {
  if ("organizerType" in updates && updates.organizerType !== previousForm.organizerType) {
    const nextOrganizerType = updates.organizerType ?? "";
    nextForm.organizerType = nextOrganizerType;
    restoreOrganizerDraft(nextForm, previousForm, nextOrganizerType);
  }
  if ("organizerName" in updates && !("organizerId" in updates)) {
    applyOrganizerNameUpdate(nextForm, updates);
  }
  if ("organizerId" in updates && updates.organizerId) {
    nextForm.associationName = nextForm.organizerName;
  }
  if (nextForm.organizerType && ("organizerName" in updates || "organizerId" in updates)) {
    persistActiveOrganizerDraft(nextForm);
  }
}
