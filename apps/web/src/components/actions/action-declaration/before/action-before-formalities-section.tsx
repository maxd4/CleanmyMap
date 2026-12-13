import { ActionCreationLegalPanel } from "../../action-creation-legal-panel";
import { deriveActionFormalitiesFacts } from "@/lib/actions/formalities/facts";
import { buildFormalitiesEmailActionDataFromForm } from "@/lib/actions/formalities/email-draft";
import type { FormState } from "../model";
import type { BeforeActionFieldUpdater } from "./model";

/** Retains actionable local formalities independently of publication review. */
export function ActionBeforeFormalitiesSection({ form, actionId, updateField, onFormalitiesReadiness }: {
  form: FormState;
  actionId?: string | null;
  updateField: BeforeActionFieldUpdater;
  onFormalitiesReadiness?: (readiness: { known: boolean; blocked: boolean }) => void;
}) {
  const draftFacts = form.formalitiesContext ?? deriveActionFormalitiesFacts({
    plannedObjective: form.plannedObjective,
    placeType: form.placeType,
  });
  return <ActionCreationLegalPanel actionId={actionId} draftFacts={draftFacts}
    onDraftFactsChange={(facts) => updateField("formalitiesContext", facts)}
    onReadinessChange={onFormalitiesReadiness} actionEmailData={buildFormalitiesEmailActionDataFromForm(form)}
    supportNeeds={form.formalitiesSupportNeeds ?? []}
    onSupportNeedsChange={(needs) => updateField("formalitiesSupportNeeds", needs)} />;
}
