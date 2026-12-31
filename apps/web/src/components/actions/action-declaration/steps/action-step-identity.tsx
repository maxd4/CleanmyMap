"use client";

import type { ActionStepIdentityProps } from "./action-step-identity.types";
import { ActionCollectionSection } from "./action-step-identity.collection";
import { ActionOrganizerSection } from "./action-step-identity.organizer";
import { ActionParticipantSection } from "./action-step-identity.participants";
import { ActionTimeSection } from "./action-step-identity.time";
import { SectionTitle } from "./action-step-identity.ui";
import { ActionOrganizationalRelationsSection, shouldShowActionOrganizationalRelations } from "./action-organizational-relations-section";
import { CleanMyMapCollaborationDeclaration } from "../cleanmymap-collaboration-declaration";

type IdentityStepViewProps = ActionStepIdentityProps & { isActionMode: boolean };

function ActionStepIdentityFullView({ form, updateField, updateFields, userMetadata, isExistingAction, isActionMode, hasAttemptedSubmit, locale }: IdentityStepViewProps) {
  return <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
      <div className="space-y-6"><div>
        <ActionOrganizerSection form={form} updateField={updateField} updateFields={updateFields} userMetadata={userMetadata}
          isActionMode={isActionMode} hasAttemptedSubmit={hasAttemptedSubmit} isExistingAction={isExistingAction} variant="full" />
        {isActionMode ? <CleanMyMapCollaborationDeclaration form={form} updateField={updateField} locale={locale} /> : null}
        {isActionMode && shouldShowActionOrganizationalRelations(form) ? <ActionOrganizationalRelationsSection form={form} updateField={updateField} /> : null}
        {isActionMode ? <ActionParticipantSection form={form} updateField={updateField} userId={userMetadata.userId}
          variant="supporting" isActionMode={isActionMode} supportingFull /> : null}
        {isActionMode ? <div className="space-y-6 pt-2"><div>
          <SectionTitle color="bg-sky-500">Participants &amp; temps d’action</SectionTitle>
          <ActionParticipantSection form={form} updateField={updateField} userId={userMetadata.userId} variant="counts" isActionMode={isActionMode} />
          <ActionTimeSection form={form} updateField={updateField} variant="full" />
        </div></div> : null}
      </div></div>
      {isActionMode ? <aside className="space-y-6 self-start xl:sticky xl:top-6">
        <ActionCollectionSection form={form} updateField={updateField} variant="full" />
      </aside> : null}
    </div>
  </div>;
}

function ActionStepIdentityModeView({ form, updateField, updateFields, userMetadata, isExistingAction, hasAttemptedSubmit, isActionMode, mode, locale }: IdentityStepViewProps) {
  if (mode === "action") return <div className="space-y-4">
    <ActionOrganizerSection form={form} updateField={updateField} updateFields={updateFields} userMetadata={userMetadata}
      isActionMode={isActionMode} hasAttemptedSubmit={hasAttemptedSubmit} isExistingAction={isExistingAction} variant="compact" />
    {isActionMode ? <CleanMyMapCollaborationDeclaration form={form} updateField={updateField} locale={locale} /> : null}
    {isActionMode && shouldShowActionOrganizationalRelations(form) ? <ActionOrganizationalRelationsSection form={form} updateField={updateField} /> : null}
  </div>;
  if (mode === "participants") return <ActionParticipantSection form={form} updateField={updateField} userId={userMetadata.userId} variant="compact" isActionMode={isActionMode} />;
  if (mode === "duration" || mode === "time") return <ActionTimeSection form={form} updateField={updateField} variant={mode} />;
  return <div className="space-y-4">
    {mode !== "collection" && isActionMode ? <ActionParticipantSection form={form} updateField={updateField} userId={userMetadata.userId} variant="supporting" isActionMode={isActionMode} /> : null}
    {mode !== "organization" && isActionMode ? <ActionCollectionSection form={form} updateField={updateField} variant="compact" /> : null}
  </div>;
}

export function ActionStepIdentity(props: ActionStepIdentityProps) {
  const isActionMode = props.recordType === "action";
  const normalizedProps: IdentityStepViewProps = { ...props, isExistingAction: props.isExistingAction ?? false, mode: props.mode ?? "all", isActionMode };
  return normalizedProps.mode === "all"
    ? <ActionStepIdentityFullView {...normalizedProps} />
    : <ActionStepIdentityModeView {...normalizedProps} />;
}
