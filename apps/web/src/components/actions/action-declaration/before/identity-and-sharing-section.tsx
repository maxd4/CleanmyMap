"use client";

import { ClipboardList } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { ActionFormDisclosureSummary } from "../action-form-disclosure-summary";
import type { FormState } from "../model";
import type { ActiveRole } from "@/lib/domain-language";
import { ActionParticipantPicker } from "../../action-participant-picker";
import type { InvitationStatus } from "../../action-participant-picker-model";
import { normalizeParticipantAccounts, parseOrganizerAccounts } from "../payload";
import { GroupJoinPublishCard, SectionLabel } from "./ui";
import { hasValidationIssue, type BaseSectionProps } from "./section-contract";
import { PrivateActionAccessSection } from "./private-action-access-section";
import { ACTION_FIELD_ROLE_OPTIONS, normalizeActionFieldRoleCodes } from "@/lib/actions/field-roles";
import { ActionOrganizationalRelationsSection } from "../steps/action-organizational-relations-section";
import { ActionOrganizingStructuresSection } from "../steps/action-organizing-structures-section";
import { ActionAttendanceRegistryEntryPoint } from "@/components/actions/action-attendance-registry-panel";

type IdentityAndSharingSectionProps = BaseSectionProps & {
  updateFields: NonNullable<BaseSectionProps["updateFields"]>;
  userMetadata: {
    userId: string;
    activeRole?: ActiveRole;
    displayName?: string;
    handle?: string;
    username?: string;
  };
  showGroupJoinHelp: boolean;
  onToggleGroupJoinHelp: () => void;
  invitationStatuses?: readonly InvitationStatus[];
  embedded?: boolean;
  actionId?: string | null;
  organizationScoped?: boolean;
  organizationName?: string;
  isExistingAction?: boolean;
};

export function IdentityAndSharingSection({
  form,
  updateField,
  updateFields,
  userMetadata,
  showGroupJoinHelp,
  onToggleGroupJoinHelp,
  invitationStatuses,
  embedded = false,
  actionId,
  organizationScoped = false,
  organizationName,
  isExistingAction = false,
  hasAttemptedSubmit,
  validationIssueFields,
}: IdentityAndSharingSectionProps) {
  const applyUpdates = updateFields ?? ((updates: Partial<FormState>) => {
    for (const [field, value] of Object.entries(updates)) updateField(field as keyof FormState, value as never);
  });
  const missingOrganizerType = Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "organizerType"));
  const missingAssociation = Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "associationName"));

  const content = (
    <div className="space-y-3">
        <SectionLabel
          icon={ClipboardList}
          title="Organisation et participants"
        />

        <ActionOrganizingStructuresSection
          form={form}
          updateField={updateField}
          updateFields={applyUpdates}
          userMetadata={userMetadata}
          isExistingAction={isExistingAction}
          organizationScoped={organizationScoped}
          organizationName={organizationName}
          missingOrganizerType={missingOrganizerType}
          missingOrganizer={missingAssociation}
          missingVolunteersCount={Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "volunteersCount"))}
          validationIssueFields={validationIssueFields}
        />

        {form.recordType === "action" ? <CmmDisclosure
          summary={<ActionFormDisclosureSummary label="Initiative et partenaires" detail="Facultatif" />}
          tone="emerald"
          size="sm"
        ><ActionOrganizationalRelationsSection form={form} updateField={updateField} /></CmmDisclosure> : null}

        <section aria-labelledby="participants-and-teams-title" className="space-y-2 border-t border-slate-200 pt-3">
          <h3 id="participants-and-teams-title" className="text-sm font-bold text-emerald-950">Participants et équipes</h3>
          {actionId ? <ActionAttendanceRegistryEntryPoint actionId={actionId} mode="preparation" /> : null}
          <AssociatedAccountsFields form={form} updateField={updateField} currentUserId={userMetadata.userId} />
          <VolunteerRegistrationSection
            groupJoinEnabled={form.groupJoinEnabled}
            accessMode={form.accessMode}
            participantAccountIds={normalizeParticipantAccounts(form.participantAccounts)}
            currentUserId={userMetadata.userId}
            onToggleGroupJoin={(next) => updateField("groupJoinEnabled", next)}
            showGroupJoinHelp={showGroupJoinHelp}
            onToggleGroupJoinHelp={onToggleGroupJoinHelp}
            onParticipantsChange={(next) => updateField("participantAccounts", next)}
            invitationStatuses={invitationStatuses}
            actionId={actionId}
            organizationScoped={organizationScoped}
            onAccessModeChange={(next) => updateField("accessMode", next)}
          />
        </section>
    </div>
  );
  return embedded ? content : <CmmCard tone="emerald" variant="glass" size="lg">{content}</CmmCard>;
}

function AssociatedAccountsFields({
  form,
  updateField,
  currentUserId,
}: {
  form: FormState;
  updateField: BaseSectionProps["updateField"];
  currentUserId: string;
}) {
  const organizerAccountIds = parseOrganizerAccounts(form.organizerAccounts);

  return (
    <>
      <CmmDisclosure
        summary={<ActionFormDisclosureSummary label="Organisateurs associés" detail={organizerAccountIds.length ? `${organizerAccountIds.length} organisateur${organizerAccountIds.length > 1 ? "s" : ""}` : undefined} />}
        tone="emerald"
        size="md"
      >
        <ActionParticipantPicker
          currentUserId={currentUserId}
          value={organizerAccountIds}
          onChange={(next) => updateField("organizerAccounts", next.join(", "))}
          endpoint="/api/actions/account-options"
          title="Organisateurs associés"
          description="20 comptes max · relation organisateur."
          maxSelected={20}
          roleOptions={ACTION_FIELD_ROLE_OPTIONS.filter(({ code }) => code !== "organizer_primary" && code !== "coorganizer")}
          roleSelections={form.fieldRoleSelections}
          onRoleSelectionsChange={(next) => updateField("fieldRoleSelections", Object.fromEntries(Object.entries(next).map(([userId, roleCodes]) => [userId, normalizeActionFieldRoleCodes(roleCodes)])))}
        />
      </CmmDisclosure>
    </>
  );
}

function VolunteerRegistrationSection({
  groupJoinEnabled,
  participantAccountIds,
  currentUserId,
  onToggleGroupJoin,
  showGroupJoinHelp,
  onToggleGroupJoinHelp,
  onParticipantsChange,
  invitationStatuses,
  accessMode,
  actionId,
  organizationScoped,
  onAccessModeChange,
}: {
  groupJoinEnabled: boolean;
  participantAccountIds: string[];
  currentUserId: string;
  onToggleGroupJoin: (next: boolean) => void;
  showGroupJoinHelp: boolean;
  onToggleGroupJoinHelp: () => void;
  onParticipantsChange: (next: string[]) => void;
  invitationStatuses?: readonly InvitationStatus[];
  accessMode: FormState["accessMode"];
  actionId?: string | null;
  organizationScoped: boolean;
  onAccessModeChange: (mode: FormState["accessMode"]) => void;
}) {
  return (
    <section aria-labelledby="before-volunteer-registration-title" className="mt-3 space-y-2 border-t border-slate-200 pt-3">
      <h4 id="before-volunteer-registration-title" className="text-sm font-bold text-emerald-950">Visibilité et inscriptions</h4>
      <PrivateActionAccessSection
        accessMode={accessMode}
        actionId={actionId}
        organizationScoped={organizationScoped}
        showLegend={false}
        showInvitationManagement={Boolean(actionId)}
        onChange={onAccessModeChange}
      />
      {accessMode === "public" ? <GroupJoinPublishCard
          checked={groupJoinEnabled}
          onChange={onToggleGroupJoin}
          showHelp={showGroupJoinHelp}
          onToggleHelp={onToggleGroupJoinHelp}
      /> : null}
      <CmmDisclosure
          summary={<ActionFormDisclosureSummary label="Inviter des membres" detail={participantAccountIds.length ? `${participantAccountIds.length} membre${participantAccountIds.length > 1 ? "s" : ""}` : "Facultatif"} />}
          tone="emerald"
          size="sm"
        >
          <ActionParticipantPicker
            currentUserId={currentUserId}
            value={participantAccountIds}
            onChange={onParticipantsChange}
            endpoint="/api/actions/account-options"
            title="Ajouter des membres"
            description=""
            compact
            invitationStatuses={invitationStatuses}
          />
      </CmmDisclosure>
    </section>
  );
}
