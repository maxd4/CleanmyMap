import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { CmmField, CmmInput, CmmSelect, CmmTextarea } from "@/components/ui/cmm-field";
import { getPlaceTypeFormOptions } from "@/lib/actions/place-type-options";
import { getVolunteerParticipationDisclosureDetail } from "@/lib/actions/volunteer-participation";
import type { FormState } from "../model";
import { ActionFormDisclosureSummary } from "../action-form-disclosure-summary";
import { DIFFICULTY_OPTIONS } from "./model";
import { hasValidationIssue, type BaseSectionProps } from "./section-contract";
import { SectionHeading } from "./ui";
import { ExpectedWasteSection } from "./planned-action-waste-section";
import { ActionTypeChoices } from "./action-type-choices";

export function PlannedActionVolunteerSection({
  form,
  updateField,
  updateFields,
  validationIssueFields,
}: BaseSectionProps) {
  const splitDetail = getVolunteerParticipationDisclosureDetail(form);

  return (
    <section aria-labelledby="before-action-practical" className="space-y-3">
      <SectionHeading id="before-action-practical" title="Bénévoles et informations pratiques" />
      <VolunteerForecast form={form} updateField={updateField} splitDetail={splitDetail} validationIssueFields={validationIssueFields} />
      <ActionTypeChoices
        plannedObjective={form.plannedObjective}
        plogging={form.plogging}
        onChange={(choice) => {
          if (updateFields) updateFields({ plannedObjective: "nettoyage", plogging: choice === "plogging" });
          else {
            updateField("plannedObjective", "nettoyage");
            updateField("plogging", choice === "plogging");
          }
        }}
      />
      <CmmField id="before-participant-message" label="Message complémentaire aux participants" hint="Accueil et consignes.">
        <CmmTextarea
          value={form.participantMessage}
          onChange={(event) => updateField("participantMessage", event.target.value)}
          rows={2}
          placeholder="Ex. Merci d’arriver 10 minutes avant."
        />
      </CmmField>
      <div className="grid gap-3 md:grid-cols-2">
        <SelectField label="Type de zone" value={form.placeType} onChange={(value) => updateField("placeType", value)} options={getPlaceTypeFormOptions(form.placeType)} placeholder="Sélectionnez un type de zone" />
        <SelectField label="Niveau de difficulté estimé" value={form.estimatedDifficulty} onChange={(value) => updateField("estimatedDifficulty", value as FormState["estimatedDifficulty"])} options={DIFFICULTY_OPTIONS} placeholder="Sélectionnez un niveau" />
      </div>
      <ExpectedWasteSection form={form} updateField={updateField} />
    </section>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  placeholder: string;
}) {
  return (
    <CmmField label={label}>
      <CmmSelect value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="" disabled>{placeholder}</option>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </CmmSelect>
    </CmmField>
  );
}

export function VolunteerForecast({
  form,
  updateField,
  splitDetail,
  validationIssueFields,
}: BaseSectionProps & {
  splitDetail: string;
}) {
  return (
    <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
      <CmmField
        className="min-w-0"
        id="before-volunteers-count"
        label="Bénévoles attendus (facultatif)"
        error={hasValidationIssue(validationIssueFields, "volunteersCount") ? "Indiquez un entier d’au moins 1." : undefined}
      >
        <CmmInput
          type="number"
          min="1"
          step="1"
          value={form.volunteersCount}
          onChange={(event) => updateField("volunteersCount", event.target.value)}
          placeholder="Ex. 12"
        />
      </CmmField>
      <CmmDisclosure
        id="before-volunteer-participation"
        summary={<ActionFormDisclosureSummary label="Répartition facultative" detail={splitDetail} />}
        tone="emerald"
        size="sm"
        className={hasValidationIssue(validationIssueFields, "volunteerParticipation") ? "ring-2 ring-rose-400/20" : "min-w-0"}
      >
        <div className="space-y-3">
          <p className="text-sm text-emerald-950">La somme doit égaler le total.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {([["Enfants", "childrenCount"], ["Adultes", "adultCount"], ["Retraités", "retiredCount"]] as const).map(([label, field]) => (
              <CmmField key={field} id={`before-${field}`} label={label}>
                <CmmInput type="number" min="0" step="1" value={form[field]} onChange={(event) => updateField(field, event.target.value)} placeholder="0" />
              </CmmField>
            ))}
          </div>
          {hasValidationIssue(validationIssueFields, "volunteerParticipation") ? <p className="text-sm font-medium text-rose-700" role="alert">La répartition doit contenir trois catégories cohérentes avec le total.</p> : null}
        </div>
      </CmmDisclosure>
    </div>
  );
}
