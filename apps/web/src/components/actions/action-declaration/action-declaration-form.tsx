"use client";

import { ActionDeclarationFormBody } from "./action-declaration-form-body";
import type { ActionDeclarationFormProps } from "./action-declaration-form.types";
import { ActionPollutionScoreReferencesProvider } from "../map/scores/action-pollution-score-references-context";
import { QaPreviewProvider } from "./qa-preview-context";

export function ActionDeclarationForm(props: ActionDeclarationFormProps) {
  return (
    <QaPreviewProvider value={Boolean(props.qaPreview)}>
      <ActionPollutionScoreReferencesProvider enabled={!props.qaPreview}>
        <ActionDeclarationFormBody {...props} />
      </ActionPollutionScoreReferencesProvider>
    </QaPreviewProvider>
  );
}
