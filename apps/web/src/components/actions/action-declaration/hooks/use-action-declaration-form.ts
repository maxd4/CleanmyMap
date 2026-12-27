import type { ActionDeclarationUserMetadata } from "./use-action-declaration-submission";
import { buildActionDeclarationFormResult } from "./use-action-declaration-form-result";
import {
  useActionDeclarationBaseState,
  useActionDeclarationSubmissionState,
} from "./use-action-declaration-form-submission-state";

export type UseActionDeclarationFormProps = {
  actorNameOptions: string[];
  defaultActorName: string;
  isAuthenticated: boolean;
  userMetadata: ActionDeclarationUserMetadata;
  initialActionId?: string | null;
  linkedEventId?: string;
  initialRecordType?: "action";
  qaPreview?: boolean;
};

export function useActionDeclarationForm({
  actorNameOptions,
  defaultActorName,
  isAuthenticated,
  userMetadata,
  initialActionId = null,
  linkedEventId,
  initialRecordType = "action",
  qaPreview = false,
}: UseActionDeclarationFormProps) {
  const formState = useActionDeclarationBaseState({
    actorNameOptions,
    defaultActorName,
    userMetadata,
    initialActionId,
    initialRecordType,
    qaPreview,
  });
  const submissionState = useActionDeclarationSubmissionState({
    formState,
    isAuthenticated,
    linkedEventId,
    userMetadata,
    initialActionId,
    initialRecordType,
    qaPreview,
  });
  const result = buildActionDeclarationFormResult({
    lifecycle: formState.lifecycle,
    media: formState.media,
    geometry: formState.geometry,
    execution: submissionState.execution,
    isCleanPlaceMode: submissionState.isCleanPlaceMode,
    resetForm: submissionState.resetForm,
  });
  if (!qaPreview) return result;
  return {
    ...result,
    handleConfirmSubmit: async () => undefined,
    retryActionMediaUploads: async () => undefined,
  };
}
