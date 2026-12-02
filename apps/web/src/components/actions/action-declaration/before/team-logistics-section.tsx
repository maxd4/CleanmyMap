"use client";

import { useEffect, useState } from "react";
import type { ActiveRole } from "@/lib/domain-language";
import type { ActionManualInvitationStatusRecord } from "@/lib/actions/participation/registration-records";
import { ActionSafetyGuide } from "@/components/actions/action-safety-guide";
import type { FormState } from "../model";
import type { BeforeActionFieldUpdater } from "./model";
import { IdentityAndSharingSection, VolunteerRegistrationPanel } from "./identity-and-sharing-section";
import { PreparationPlanningFields } from "./preparation-planning-fields";
import { PreparationEquipmentFields } from "./preparation-equipment-fields";
import { PreparationSecurityFields } from "./preparation-security-fields";
import { PreparationAccessibilityFields } from "./preparation-accessibility-fields";
import { PreparationChecklistFields } from "./preparation-checklist-fields";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { CmmField, CmmTextarea } from "@/components/ui/cmm-field";
import { PreparationLogisticsNotesFields } from "./preparation-and-safety-section";
import { PreparationMaterialFields } from "./preparation-material-fields";
import {
  characterLimitError,
  PREPARATION_FIELD_LIMITS,
} from "./preparation-field-utils";

type TeamDisclosureId = "coordination" | "invitations" | "equipment" | "safety" | "logistics";

function hasAnyFieldIssue(
  validationIssueFields: readonly string[],
  fields: readonly string[],
): boolean {
  return fields.some((field) => validationIssueFields.includes(field));
}

type TeamLogisticsSectionProps = {
  form: FormState;
  updateField: BeforeActionFieldUpdater;
  updateFields: (updates: Partial<FormState>) => void;
  userMetadata: {
    userId: string;
    activeRole?: ActiveRole;
    handle?: string;
    username?: string;
    displayName?: string;
  };
  showGroupJoinHelp: boolean;
  onToggleGroupJoinHelp: () => void;
  invitationStatuses: ActionManualInvitationStatusRecord[];
  validationIssueFields: readonly string[];
  actionId?: string | null;
  isExistingAction?: boolean;
};

export function TeamLogisticsSection({
  form,
  updateField,
  updateFields,
  userMetadata,
  showGroupJoinHelp,
  onToggleGroupJoinHelp,
  invitationStatuses,
  validationIssueFields,
  actionId,
  isExistingAction = false,
}: TeamLogisticsSectionProps) {
  const [openDisclosures, setOpenDisclosures] = useState<Record<TeamDisclosureId, boolean>>({
    coordination: false,
    invitations: false,
    equipment: false,
    safety: false,
    logistics: false,
  });

  const coordinationHasError = hasAnyFieldIssue(validationIssueFields, [
    "organizerAccounts", "organizationalRelations", "fieldRoleSelections",
  ]);
  const invitationsHaveError = hasAnyFieldIssue(validationIssueFields, ["participantAccounts", "groupJoinEnabled"]);
  const equipmentHasError = hasAnyFieldIssue(validationIssueFields, [
    "materialsProvided", "equipmentInventory", "refreshmentsProvided",
  ]) || Boolean(
    characterLimitError(form.materialsProvided, "Le matériel fourni", PREPARATION_FIELD_LIMITS.materialsProvided),
  );
  const safetyHasError = hasAnyFieldIssue(validationIssueFields, [
    "safetyInstructions", "accessibility", "accessibilityStatus", "accessibilityAlternativeRouteVersionId",
    "accessibilityConditionsSource", "accessibilityConditionsVerifiedAt", "accessibilityPausePlan",
    "accessibilityEarlyDeparturePlan", "accessibilityAlternativeMissions", "accessibilityAlternativeMissionsText",
  ]) || Boolean(
    characterLimitError(form.safetyInstructions, "Les consignes particulières", PREPARATION_FIELD_LIMITS.safetyInstructions)
    || characterLimitError(form.accessibility, "La précision d'accessibilité", PREPARATION_FIELD_LIMITS.accessibility),
  );
  const logisticsHasError = hasAnyFieldIssue(validationIssueFields, [
    "placeType", "estimatedDifficulty", "preparationChecklist", "checklistBeforeDeparture", "logisticsNotes",
  ]) || Boolean(
    characterLimitError(form.logisticsNotes, "Les notes logistiques", PREPARATION_FIELD_LIMITS.logisticsNotes)
    || form.preparationChecklist.some((item) => item.key.startsWith("custom_")
      && item.label.length > PREPARATION_FIELD_LIMITS.customChecklistLabel),
  );

  useEffect(() => {
    const errorDisclosures: TeamDisclosureId[] = [];
    if (coordinationHasError) errorDisclosures.push("coordination");
    if (invitationsHaveError) errorDisclosures.push("invitations");
    if (equipmentHasError) errorDisclosures.push("equipment");
    if (safetyHasError) errorDisclosures.push("safety");
    if (logisticsHasError) errorDisclosures.push("logistics");
    if (errorDisclosures.length === 0) return;

    // Validation issues arrive from the parent after submission; sync affected controlled panels once.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenDisclosures((current) => {
      const next = { ...current };
      let changed = false;
      for (const id of errorDisclosures) {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [coordinationHasError, invitationsHaveError, equipmentHasError, logisticsHasError, safetyHasError]);

  const toggleDisclosure = (id: TeamDisclosureId, open: boolean) => {
    setOpenDisclosures((current) => current[id] === open ? current : { ...current, [id]: open });
  };

  return (
    <div className="space-y-4" data-testid="team-logistics-section">
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(16rem,0.8fr)]">
        <PreparationMaterialFields form={form} updateField={updateField} />
        <CmmField id="before-participant-message" label="Message aux participants (facultatif)">
          <CmmTextarea value={form.participantMessage} onChange={(event) => updateField("participantMessage", event.target.value)} rows={2} placeholder="Ex. Rendez-vous à l’entrée du parc." />
        </CmmField>
      </div>

      <CmmDisclosure
        id="team-logistics-coordination"
        open={openDisclosures.coordination}
        onToggle={(open) => toggleDisclosure("coordination", open)}
        summary="Coordination et partenaires"
        tone="emerald"
        size="md"
      >
        <div className="space-y-4">
          <IdentityAndSharingSection
            form={form}
            updateField={updateField}
            updateFields={updateFields}
            userMetadata={userMetadata}
            showGroupJoinHelp={showGroupJoinHelp}
            onToggleGroupJoinHelp={onToggleGroupJoinHelp}
            showVolunteerRegistration={false}
            fieldMode="coordination"
            embedded
            hasAttemptedSubmit={validationIssueFields.length > 0}
            validationIssueFields={validationIssueFields}
            actionId={actionId}
            isExistingAction={isExistingAction}
          />

        </div>
      </CmmDisclosure>

      <CmmDisclosure id="team-logistics-invitations" open={openDisclosures.invitations} onToggle={(open) => toggleDisclosure("invitations", open)} summary="Invitations" tone="emerald" size="md">
        <VolunteerRegistrationPanel form={form} updateField={updateField} userMetadata={userMetadata} showGroupJoinHelp={showGroupJoinHelp} onToggleGroupJoinHelp={onToggleGroupJoinHelp} invitationStatuses={invitationStatuses} embedded />
      </CmmDisclosure>

      <CmmDisclosure
        id="team-logistics-equipment"
        open={openDisclosures.equipment}
        onToggle={(open) => toggleDisclosure("equipment", open)}
        summary="Matériel avancé"
        tone="emerald"
        size="md"
      >
        <PreparationEquipmentFields form={form} updateField={updateField} includeBringSection={false} />
      </CmmDisclosure>

      <CmmDisclosure
        id="team-logistics-safety"
        open={openDisclosures.safety}
        onToggle={(open) => toggleDisclosure("safety", open)}
        summary="Sécurité et accessibilité"
        tone="emerald"
        size="md"
      >
        <div className="space-y-5">
          <section aria-labelledby="before-collection-risk-group" className="space-y-3">
            <h3 id="before-collection-risk-group" className="text-base font-black text-emerald-950">Déchets et risques de collecte</h3>
            <ActionSafetyGuide
              categories={form.wasteCategories}
              schoolContextConfirmed={form.schoolContextConfirmed}
              headingLevel={4}
              displayMode="details"
            />
            <PreparationSecurityFields form={form} updateField={updateField} showGuide={false} />
          </section>
          <section aria-labelledby="before-terrain-group" className="space-y-3 border-t border-emerald-100 pt-4">
            <h3 id="before-terrain-group" className="text-base font-black text-emerald-950">Terrain</h3>
          </section>
          <section aria-labelledby="before-supervision-group" className="space-y-3 border-t border-emerald-100 pt-4">
            <h3 id="before-supervision-group" className="text-base font-black text-emerald-950">Encadrement</h3>
          </section>
          <section aria-labelledby="before-accessibility-group" className="space-y-3 border-t border-emerald-100 pt-4">
            <h3 id="before-accessibility-group" className="text-base font-black text-emerald-950">Accessibilité</h3>
            <PreparationAccessibilityFields form={form} updateField={updateField} updateFields={updateFields} validationIssueFields={validationIssueFields} />
          </section>
        </div>
      </CmmDisclosure>

      <CmmDisclosure
        id="team-logistics-flow"
        open={openDisclosures.logistics}
        onToggle={(open) => toggleDisclosure("logistics", open)}
        summary="Logistique et checklist"
        tone="emerald"
        size="md"
      >
        <div className="space-y-5">
          <PreparationPlanningFields
            form={form}
            updateField={updateField}
            validationIssueFields={validationIssueFields}
            embedded
            includeParticipantMessage={false}
          />
          <section aria-labelledby="before-logistics-group" className="space-y-3 border-t border-emerald-100 pt-4">
            <h3 id="before-logistics-group" className="text-base font-black text-emerald-950">Checklist et notes logistiques</h3>
            <PreparationChecklistFields form={form} updateField={updateField} />
            <PreparationLogisticsNotesFields form={form} updateField={updateField} />
          </section>
        </div>
      </CmmDisclosure>
    </div>
  );
}
