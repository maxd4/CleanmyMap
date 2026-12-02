"use client";

import { ClipboardList, Users } from "lucide-react";
import { ORGANIZER_TYPE_OPTIONS, SPONTANEOUS_PENDING_ORGANIZER_LABEL } from "@/lib/actions/organizer-type";
import { OrganizerCombobox } from "@/components/actions/organizer-combobox";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { ActionFormDisclosureSummary } from "../action-form-disclosure-summary";
import type { FormState } from "../model";
import type { ActiveRole } from "@/lib/domain-language";
import { ActionParticipantPicker } from "../../action-participant-picker";
import type { InvitationStatus } from "../../action-participant-picker-model";
import {
  mergeOrganizerAccountSelection,
  normalizeParticipantAccounts,
  parseOrganizerAccounts,
  preserveSpontaneousOrganizerName,
} from "../payload";
import { FieldShell, GroupJoinPublishCard, SectionLabel } from "./ui";
import { hasValidationIssue, type BaseSectionProps } from "./section-contract";
import { PrivateActionAccessSection } from "./private-action-access-section";
import { ACTION_FIELD_ROLE_OPTIONS, normalizeActionFieldRoleCodes } from "@/lib/actions/field-roles";
import { getOrganizerFieldPresentation } from "../steps/action-organizer-type-choices";
import { ActionOrganizationalRelationsSection, shouldShowActionOrganizationalRelations } from "../steps/action-organizational-relations-section";
import { ActionOrganizingStructuresSection } from "../steps/action-organizing-structures-section";

type IdentityAndSharingSectionProps = BaseSectionProps & {
  userMetadata: {
    userId: string;
    activeRole?: ActiveRole;
    displayName?: string;
    handle?: string;
    username?: string;
  };
  showGroupJoinHelp: boolean;
  onToggleGroupJoinHelp: () => void;
  showVolunteerRegistration?: boolean;
  fieldMode?: "all" | "definition" | "coordination";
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
  showVolunteerRegistration = true,
  fieldMode = "all",
  invitationStatuses,
  embedded = false,
  actionId,
  organizationScoped = false,
  organizationName,
  isExistingAction = false,
  hasAttemptedSubmit,
  validationIssueFields,
}: IdentityAndSharingSectionProps) {
  const missingOrganizerType = Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "organizerType"));
  const missingAssociation = Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "associationName"));

  const content = (
    <div className="space-y-3">
        <SectionLabel
          icon={ClipboardList}
          title={fieldMode === "coordination" ? "Partenaires et comptes associés" : fieldMode === "definition" ? "Organisation" : "Organisation et comptes associés"}
        />

        {fieldMode !== "coordination" ? <IdentityFieldGrid
          form={form}
          updateField={updateField}
          updateFields={updateFields}
          userMetadata={userMetadata}
          missingOrganizerType={missingOrganizerType}
          missingAssociation={missingAssociation}
          isExistingAction={isExistingAction}
          organizationScoped={organizationScoped}
          organizationName={organizationName}
        /> : null}
        {fieldMode !== "definition" && shouldShowActionOrganizationalRelations(form) ? <ActionOrganizationalRelationsSection form={form} updateField={updateField} /> : null}

        {fieldMode !== "definition" ? <AssociatedAccountsFields
          form={form}
          updateField={updateField}
          currentUserId={userMetadata.userId}
        /> : null}

        {fieldMode !== "coordination" ? <PrivateActionAccessSection
          accessMode={form.accessMode}
          actionId={actionId}
          organizationScoped={organizationScoped}
          onChange={(next) => updateField("accessMode", next)}
        /> : null}

        {showVolunteerRegistration ? (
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
          />
        ) : null}
    </div>
  );
  return embedded ? content : <CmmCard tone="emerald" variant="glass" size="lg">{content}</CmmCard>;
}

function IdentityFieldGrid({
  form,
  updateField,
  updateFields,
  userMetadata,
  missingOrganizerType,
  missingAssociation,
  isExistingAction,
  organizationScoped,
  organizationName,
}: Pick<IdentityAndSharingSectionProps, "form" | "updateField" | "updateFields" | "userMetadata"> & {
  missingOrganizerType: boolean;
  missingAssociation: boolean;
  isExistingAction: boolean;
  organizationScoped: boolean;
  organizationName?: string;
}) {
  const organizerName = form.organizerName;
  const creatorDisplayName = userMetadata.displayName?.trim()
    || userMetadata.handle?.trim()
    || userMetadata.username?.trim()
    || userMetadata.userId;
  const creatorHandle = userMetadata.handle?.trim() || userMetadata.username?.trim();
  const organizerPresentation = getOrganizerFieldPresentation(form.organizerType);

  function handleOrganizerChange(selection: {
    id: string | null;
    name: string;
    accountIds?: string[];
    referenceStatus?: FormState["organizerReferenceStatus"];
  }) {
    const spontaneousAccountIds =
      form.organizerType === "spontaneous"
        ? mergeOrganizerAccountSelection(form.organizerAccounts, selection.accountIds, {
            persistedPrimaryId: isExistingAction ? parseOrganizerAccounts(form.organizerAccounts)[0] : undefined,
          })
        : null;
    const selectedAccountId = parseOrganizerAccounts((selection.accountIds ?? []).join(", "))[0];
    const selectedAccountWasAccepted =
      !selectedAccountId || spontaneousAccountIds?.includes(selectedAccountId);
    const persistedPrimaryId = isExistingAction ? parseOrganizerAccounts(form.organizerAccounts)[0] : undefined;
    let organizerName = selection.name;
    if (form.organizerType === "spontaneous" && spontaneousAccountIds) {
      organizerName = persistedPrimaryId && selectedAccountId !== persistedPrimaryId
        ? form.organizerName.trim() && form.organizerName !== SPONTANEOUS_PENDING_ORGANIZER_LABEL
          ? form.organizerName.trim()
          : SPONTANEOUS_PENDING_ORGANIZER_LABEL
        : preserveSpontaneousOrganizerName(form.organizerName, selectedAccountWasAccepted ? selection.name : SPONTANEOUS_PENDING_ORGANIZER_LABEL, spontaneousAccountIds);
    }
    updateFields?.({
      organizerId: selection.id,
      organizerName,
      organizerReferenceStatus: selection.referenceStatus ?? null,
      ...(spontaneousAccountIds ? { organizerAccounts: spontaneousAccountIds.join(", ") } : {}),
    });
  }

  return (
    <>
    <div className="grid gap-3 md:grid-cols-2">
      <div className="min-w-0 md:col-span-2">
        <p className="cmm-field-label">Référent</p>
        <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-slate-200 py-1.5">
          <span className="text-sm font-semibold text-slate-900" data-clerk-user-id={userMetadata.userId}>{creatorDisplayName}</span>
          {creatorHandle ? <span className="text-xs text-slate-600">@{creatorHandle}</span> : null}
        </div>
      </div>

      <div className="min-w-0">
        {organizationScoped ? <div className="h-11 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-950" aria-label="Type d’organisation vérifiée">Entreprise vérifiée</div> : <label className="block text-sm font-semibold text-slate-800" htmlFor="before-organizer-type">Type de structure
          <select id="before-organizer-type" value={form.organizerType} onChange={(event) => updateField("organizerType", event.target.value as FormState["organizerType"])} required aria-invalid={missingOrganizerType} aria-describedby={missingOrganizerType ? "before-organizer-type-error" : undefined} className="mt-1 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-950">
            {ORGANIZER_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>}
        {missingOrganizerType ? <span id="before-organizer-type-error" className="block text-xs font-medium text-rose-700">Sélectionnez un type de structure.</span> : null}
      </div>

      <div className="min-w-0">
        {form.organizerType === "spontaneous" ? <FieldShell label="Compte personnel"><div id="before-organizer-structure" className="flex h-11 items-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-950" data-testid="personal-primary-organizer">{creatorDisplayName}{creatorHandle ? <span className="ml-2 text-xs font-normal text-slate-600">@{creatorHandle}</span> : null}</div></FieldShell> : organizationScoped ? <FieldShell label={organizerPresentation.label}><input id="before-organizer-structure" value={organizationName ?? organizerName} readOnly aria-readonly="true" className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950" /></FieldShell> : <OrganizerCombobox
          id="before-organizer-structure"
          organizerType={form.organizerType}
          organizerId={form.organizerId}
          value={organizerName}
          organizerAccountIds={parseOrganizerAccounts(form.organizerAccounts)}
          currentUserId={userMetadata.userId}
          activeRole={userMetadata.activeRole}
          label={organizerPresentation.label}
          description={organizerPresentation.description}
          appearance="neutral"
          onChange={handleOrganizerChange}
          isExistingAction={isExistingAction}
          required
          invalid={missingAssociation}
          describedBy={missingAssociation ? "before-organizer-structure-error" : undefined}
        />}
        {missingAssociation && form.organizerType !== "spontaneous" ? <span id="before-organizer-structure-error" className="block text-xs font-medium text-rose-700">Renseignez un organisateur.</span> : null}
      </div>

    </div>
    {form.recordType === "action" ? <ActionOrganizingStructuresSection form={form} updateFields={updateFields} userMetadata={userMetadata} isExistingAction={isExistingAction} /> : null}
    </>
  );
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

export function VolunteerRegistrationPanel({
  form,
  updateField,
  userMetadata,
  showGroupJoinHelp,
  onToggleGroupJoinHelp,
  invitationStatuses,
  embedded = false,
}: Pick<IdentityAndSharingSectionProps, "form" | "updateField" | "userMetadata" | "showGroupJoinHelp" | "onToggleGroupJoinHelp" | "invitationStatuses" | "embedded">) {
  const content = (
    <div className="space-y-5">
        <SectionLabel icon={Users} title="Inscriptions des bénévoles" />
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
        />
    </div>
  );
  return embedded ? content : <CmmCard tone="emerald" variant="glass" size="lg">{content}</CmmCard>;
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
}) {
  return (
    <section aria-labelledby="before-volunteer-registration-title" className="border-t border-emerald-100/80 pt-5">
      <div className="space-y-1">
        <h3 id="before-volunteer-registration-title" className="text-base font-black tracking-tight text-emerald-950">
          Inscriptions des bénévoles
        </h3>
        <p className="cmm-text-body cmm-text-primary max-w-3xl">
          {accessMode === "invite_link" ? "Demandes via lien privé." : "Demandes publiques ou membres invités."}
        </p>
      </div>

      <div className="mt-3 space-y-2">
        {accessMode === "public" ? <GroupJoinPublishCard
          checked={groupJoinEnabled}
          onChange={onToggleGroupJoin}
          showHelp={showGroupJoinHelp}
          onToggleHelp={onToggleGroupJoinHelp}
        /> : <p className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-5 text-amber-950">Les demandes publiques sont désactivées pour cette pré-action privée.</p>}

        <CmmDisclosure
          summary={<ActionFormDisclosureSummary label="Inviter des membres" detail={participantAccountIds.length ? `${participantAccountIds.length} membre${participantAccountIds.length > 1 ? "s" : ""}` : "Facultatif"} />}
          tone="emerald"
          size="sm"
        >
          <p className="mb-3 text-xs leading-5 text-emerald-950">
            Invitation après publication · présence non confirmée.
          </p>
          <ActionParticipantPicker
            currentUserId={currentUserId}
            value={participantAccountIds}
            onChange={onParticipantsChange}
            endpoint="/api/actions/account-options"
            title="Ajouter des membres"
            description="Sélection facultative de comptes CleanMyMap existants."
            compact
            invitationStatuses={invitationStatuses}
          />
        </CmmDisclosure>
      </div>
    </section>
  );
}
