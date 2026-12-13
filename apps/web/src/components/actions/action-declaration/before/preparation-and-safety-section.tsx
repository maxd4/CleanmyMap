"use client";

import { PencilLine } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { CmmField, CmmTextarea } from "@/components/ui/cmm-field";
import { SectionLabel } from "./ui";
import type { BaseSectionProps } from "./section-contract";
import { PreparationAccessibilityFields } from "./preparation-accessibility-fields";
import { PreparationEquipmentNeedsFields } from "./preparation-equipment-needs-fields";
import { PreparationChecklistFields } from "./preparation-checklist-fields";
import { PreparationSecurityFields } from "./preparation-security-fields";
import { PreparationPlanningFields } from "./preparation-planning-fields";
import { PreparationMaterialFields } from "./preparation-material-fields";
import {
  characterLimitError,
  characterLimitHint,
  PREPARATION_FIELD_LIMITS,
} from "./preparation-field-utils";

export function PreparationLogisticsNotesFields({ form, updateField }: BaseSectionProps) {
  const logisticsError = characterLimitError(
    form.logisticsNotes,
    "Les notes logistiques",
    PREPARATION_FIELD_LIMITS.logisticsNotes,
  );

  return (
    <CmmDisclosure
      summary={
        <span className="flex flex-wrap items-center gap-2">
          <span>Notes internes</span>
          {form.logisticsNotes.trim() ? <span className="text-xs font-normal text-emerald-800">renseignées</span> : null}
        </span>
      }
      open={logisticsError ? true : undefined}
      tone="emerald"
      size="sm"
    >
      <CmmField
        id="before-logistics-notes"
        label="Notes logistiques internes"
        hint={characterLimitHint(form.logisticsNotes, PREPARATION_FIELD_LIMITS.logisticsNotes)}
        error={logisticsError}
      >
        <CmmTextarea
          value={form.logisticsNotes}
          onChange={(event) => updateField("logisticsNotes", event.target.value)}
          rows={2}
          maxLength={PREPARATION_FIELD_LIMITS.logisticsNotes}
          placeholder="Ex. Transport, lieu de repli, consigne de reprise confirmée par le service..."
        />
      </CmmField>
    </CmmDisclosure>
  );
}

export function PreparationParticipantMessageField({ form, updateField }: BaseSectionProps) {
  return (
        <CmmField id="before-participant-message" label="Message aux participants">
          <CmmTextarea
            value={form.participantMessage}
            onChange={(event) => updateField("participantMessage", event.target.value)}
            rows={2}
            placeholder="Ex. Rendez-vous à l’entrée du parc."
          />
        </CmmField>
  );
}

export function PreparationPracticalInformationFields({ form, updateField }: BaseSectionProps) {
  return (
    <section aria-labelledby="before-practical-information" className="space-y-3" data-testid="preparation-practical-information">
      <h4 id="before-practical-information" className="text-base font-black text-emerald-950">Informations pratiques</h4>
      <div className="grid items-start gap-3 md:grid-cols-2">
        <PreparationParticipantMessageField form={form} updateField={updateField} />
        <PreparationLogisticsNotesFields form={form} updateField={updateField} />
      </div>
    </section>
  );
}

export function PreparationAndSafetySection({ form, updateField, updateFields, embedded = false }: BaseSectionProps & {
  updateFields: NonNullable<BaseSectionProps["updateFields"]>;
  embedded?: boolean;
}) {

  const content = (
    <div className="space-y-4">
        <SectionLabel icon={PencilLine} title="Préparer l’action" />

        <section aria-label="Terrain" className="space-y-3 border-b border-emerald-100 pb-4">
          <PreparationPlanningFields form={form} updateField={updateField} embedded />
        </section>

        <section aria-labelledby="before-security-group" className="space-y-3 border-b border-emerald-100 pb-4">
          <h4 id="before-security-group" className="text-sm font-bold text-emerald-950">Sécurité</h4>
          <PreparationSecurityFields form={form} updateField={updateField} />
        </section>

        <section aria-labelledby="before-equipment-group" className="space-y-3 border-b border-emerald-100 pb-4">
          <PreparationMaterialFields form={form} updateField={updateField} />
          <PreparationEquipmentNeedsFields form={form} updateField={updateField} />
        </section>

        <section aria-label="Accessibilité" className="space-y-3 border-b border-emerald-100 pb-4">
          <PreparationAccessibilityFields form={form} updateField={updateField} updateFields={updateFields} />
        </section>

        <div className="space-y-3">
          <PreparationPracticalInformationFields form={form} updateField={updateField} />
          <PreparationChecklistFields form={form} updateField={updateField} />
        </div>
    </div>
  );
  return embedded ? content : <CmmCard tone="emerald" variant="glass" size="lg">{content}</CmmCard>;
}
