"use client";

import { Sparkles } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { SectionLabel } from "./ui";
import type { BaseSectionProps } from "./section-contract";
import { PlannedActionLocationSection } from "./planned-action-location-section";
import { PlannedActionPresentationSection } from "./planned-action-presentation-section";
import { ScheduleFields } from "./planned-action-schedule-fields";
import { ActionTypeChoices } from "./action-type-choices";

export function PlannedActionSection({
  form,
  updateField,
  hasAttemptedSubmit,
  validationIssueFields,
  updateFields,
  countryCode,
  onCountryCodeChange,
}: BaseSectionProps) {
  return (
    <CmmCard tone="emerald" variant="glass" size="lg">
      <div className="space-y-7">
        <SectionLabel icon={Sparkles} title="Action prévue" />
        <PlannedActionPresentationSection form={form} updateField={updateField} hasAttemptedSubmit={hasAttemptedSubmit} validationIssueFields={validationIssueFields} />
        <ScheduleFields form={form} updateField={updateField} hasAttemptedSubmit={hasAttemptedSubmit} validationIssueFields={validationIssueFields} />
        <PlannedActionLocationSection
          form={form}
          updateField={updateField}
          updateFields={updateFields}
          hasAttemptedSubmit={hasAttemptedSubmit}
          validationIssueFields={validationIssueFields}
          countryCode={countryCode}
          onCountryCodeChange={onCountryCodeChange}
        />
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
      </div>
    </CmmCard>
  );
}
