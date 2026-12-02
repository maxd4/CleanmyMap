"use client";

import { CmmCard } from "@/components/ui/cmm-card";
import { CmmField, CmmInput } from "@/components/ui/cmm-field";
import { MeetingLocationFields } from "./planned-action-location-section";
import { ScheduleFields } from "./planned-action-schedule-fields";
import { hasValidationIssue, type BaseSectionProps } from "./section-contract";
import { VolunteerForecast } from "./planned-action-volunteer-section";
import { getVolunteerParticipationDisclosureDetail } from "@/lib/actions/volunteer-participation";
import { IdentityAndSharingSection } from "./identity-and-sharing-section";
import { RouteTopologyFieldset } from "../action-location-inputs";
import type { ActiveRole } from "@/lib/domain-language";
import { ActionTypeChoices, getActionTypeFormUpdates } from "./action-type-choices";
import type { ActionManualInvitationStatusRecord } from "@/lib/actions/participation/registration-records";
import { ActionAttendanceRegistryEntryPoint } from "@/components/actions/action-attendance-registry-panel";

type EssentialActionSectionProps = Pick<
  BaseSectionProps,
  "form" | "updateField" | "updateFields" | "countryCode" | "hasAttemptedSubmit" | "validationIssueFields"
  | "onCountryCodeChange"
> & {
  userMetadata: { userId: string; activeRole?: ActiveRole; handle?: string; username?: string; displayName?: string };
  showGroupJoinHelp: boolean;
  onToggleGroupJoinHelp: () => void;
  isExistingAction?: boolean;
  actionId?: string | null;
  invitationStatuses?: ActionManualInvitationStatusRecord[];
  organizationScoped?: boolean;
  organizationName?: string;
};

export function EssentialActionSection({
  form,
  updateField,
  updateFields,
  countryCode,
  onCountryCodeChange,
  hasAttemptedSubmit = false,
  validationIssueFields = [],
  userMetadata,
  showGroupJoinHelp,
  onToggleGroupJoinHelp,
  isExistingAction = false,
  actionId,
  invitationStatuses = [],
  organizationScoped = false,
  organizationName,
}: EssentialActionSectionProps) {
  const missingTitle = Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "actionTitle"));
  const splitDetail = getVolunteerParticipationDisclosureDetail(form);
  return (
    <CmmCard tone="slate" variant="default" size="md">
      <div className="divide-y divide-slate-200/80">
        <div className="space-y-3 pb-4">
          <ActionTypeChoices
            plannedObjective={form.plannedObjective}
            plogging={form.plogging}
            onChange={(choice) => {
              const updates = getActionTypeFormUpdates(choice);
              if (updateFields) updateFields(updates);
              else for (const [field, value] of Object.entries(updates)) updateField(field as keyof typeof form, value as never);
            }}
          />

          <section className="space-y-3">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(18rem,1fr)]">
            <CmmField
              className="w-full"
              id="before-action-title"
              label="Titre de l’action"
              required
              error={missingTitle ? "Indiquez un titre avant d’enregistrer." : undefined}
            >
              <CmmInput
                type="text"
                value={form.actionTitle}
                onChange={(event) => updateField("actionTitle", event.target.value)}
                placeholder="Ex. Nettoyage des berges"
              />
              </CmmField>
              <CmmField id="before-action-short-description" label="Description courte" className="w-full">
                <CmmInput
                  type="text"
                  value={form.shortDescription}
                  onChange={(event) => updateField("shortDescription", event.target.value)}
                  placeholder="Ex. Ramassage des déchets sur le secteur nord."
                />
              </CmmField>
            </div>
          </section>
        </div>

        <section className="py-4">
          <ScheduleFields
            form={form}
            updateField={updateField}
            hasAttemptedSubmit={hasAttemptedSubmit}
            validationIssueFields={validationIssueFields}
          />
        </section>

        <section aria-labelledby="before-essential-location" className="space-y-2 py-4">
          <h4 id="before-essential-location" className="text-base font-black text-emerald-950">Lieu et rendez-vous</h4>
          {form.interventionMode?.mode !== "multi_zone" ? <RouteTopologyFieldset form={form} updateField={updateField} compact minimal /> : null}
          <MeetingLocationFields
            form={form}
            updateField={updateField}
            updateFields={updateFields}
            hasAttemptedSubmit={hasAttemptedSubmit}
            validationIssueFields={validationIssueFields}
            countryCode={countryCode}
            onCountryCodeChange={onCountryCodeChange}
          />
        </section>

        <section className="space-y-2 py-4">
          <IdentityAndSharingSection
            form={form}
            updateField={updateField}
            updateFields={updateFields}
            userMetadata={userMetadata}
            showGroupJoinHelp={showGroupJoinHelp}
            onToggleGroupJoinHelp={onToggleGroupJoinHelp}
            invitationStatuses={invitationStatuses}
            fieldMode="all"
            embedded
            actionId={actionId}
            organizationScoped={organizationScoped}
            organizationName={organizationName}
            hasAttemptedSubmit={hasAttemptedSubmit}
            validationIssueFields={validationIssueFields}
            isExistingAction={isExistingAction}
          />
        </section>

        {actionId ? <section className="space-y-2 py-4" aria-label="Participants et équipes">
          <ActionAttendanceRegistryEntryPoint actionId={actionId} mode="preparation" />
        </section> : null}

        <section aria-labelledby="before-essential-participants" className="space-y-2 py-4">
          <h4 id="before-essential-participants" className="text-base font-black text-emerald-950">Participants</h4>
          <VolunteerForecast form={form} updateField={updateField} splitDetail={splitDetail} validationIssueFields={validationIssueFields} />
        </section>

      </div>
    </CmmCard>
  );
}
