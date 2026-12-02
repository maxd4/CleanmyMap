import { ActionBeforeVerificationSection } from "./action-before-verification-section";
import { EssentialActionSection } from "./essential-action-section";
import { TerrainActionSection } from "./terrain-action-section";
import { TeamLogisticsSection } from "./team-logistics-section";
import type { ActionCreationSectionId } from "@/lib/actions/action-creation-sections";
import type { FormState } from "../model";
import type { ActiveRole } from "@/lib/domain-language";
import type { BeforeActionFieldUpdater } from "./model";
import type { ActionManualInvitationStatusRecord } from "@/lib/actions/participation/registration-records";
import type { CountryCode } from "@/lib/user-location-preference";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { ActionFormDisclosureSummary } from "../action-form-disclosure-summary";
import { InterventionModeFields } from "./intervention-mode-fields";

type SectionedContentProps = {
  activeSection: ActionCreationSectionId;
  onEditDefinition?: (field?: string) => void;
  form: FormState;
  updateField: BeforeActionFieldUpdater;
  updateFields: (updates: Partial<FormState>) => void;
  countryCode?: CountryCode;
  onCountryCodeChange?: (countryCode: CountryCode) => void;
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
  validationIssues: string[];
  validationIssueFields: readonly string[];
  errorMessage: string | null;
  guidedReadiness: "unknown" | "ready" | "blocked";
  actionId?: string | null;
  pendingRouteReferenceImage?: File | null;
  onPendingRouteReferenceImageChange?: (file: File | null) => void;
  isExistingAction?: boolean;
  organizationScoped?: boolean;
  organizationName?: string;
  onFormalitiesReadiness?: (readiness: { known: boolean; blocked: boolean }) => void;
};

export function ActionBeforeSectionedContent({
  activeSection,
  onEditDefinition,
  form,
  updateField,
  updateFields,
  countryCode,
  onCountryCodeChange,
  userMetadata,
  showGroupJoinHelp,
  onToggleGroupJoinHelp,
  invitationStatuses,
  validationIssues,
  validationIssueFields,
  errorMessage,
  guidedReadiness,
  actionId,
  pendingRouteReferenceImage,
  onPendingRouteReferenceImageChange,
  isExistingAction = false,
  organizationScoped = false,
  organizationName,
  onFormalitiesReadiness,
}: SectionedContentProps) {
  if (activeSection === "definir") {
    return (
      <EssentialActionSection
        form={form}
        updateField={updateField}
        updateFields={updateFields}
        countryCode={countryCode}
        onCountryCodeChange={onCountryCodeChange}
        hasAttemptedSubmit={validationIssueFields.length > 0}
        validationIssueFields={validationIssueFields}
        userMetadata={userMetadata}
        showGroupJoinHelp={showGroupJoinHelp}
        onToggleGroupJoinHelp={onToggleGroupJoinHelp}
        isExistingAction={isExistingAction}
        actionId={actionId}
        invitationStatuses={invitationStatuses}
        organizationScoped={organizationScoped}
        organizationName={organizationName}
      />
    );
  }

  return (
    <div className="space-y-5">
      <section aria-labelledby="action-preparation-terrain-title" className="space-y-3">
        <h3 id="action-preparation-terrain-title" className="text-xl font-black text-emerald-950">{form.interventionMode?.mode === "multi_zone" ? "Terrain" : "Itinéraire facultatif"}</h3>
        <TerrainActionSection
          form={form}
          updateField={updateField}
          updateFields={updateFields}
          countryCode={countryCode}
          hasAttemptedSubmit={validationIssueFields.length > 0}
          validationIssueFields={validationIssueFields}
          onEditDefinition={onEditDefinition}
          actionId={actionId}
          pendingRouteReferenceImage={pendingRouteReferenceImage ?? null}
          onPendingRouteReferenceImageChange={onPendingRouteReferenceImageChange}
        />
      </section>
      <CmmDisclosure summary={<ActionFormDisclosureSummary label="Coordination avancée" detail={form.interventionMode?.mode === "multi_zone" ? "plusieurs groupes" : undefined} />} tone="emerald" size="sm">
        <p className="mb-3 text-sm text-slate-700">Réglage réservé aux actions coordonnées en plusieurs groupes.</p>
        <InterventionModeFields form={form} updateFields={updateFields} />
      </CmmDisclosure>
      <section aria-labelledby="action-preparation-team-title" className="space-y-3">
        <h3 id="action-preparation-team-title" className="text-xl font-black text-emerald-950">Équipe et logistique</h3>
        <TeamLogisticsSection form={form} updateField={updateField} updateFields={updateFields} validationIssueFields={validationIssueFields} />
      </section>
      <section aria-labelledby="action-preparation-formalities-title" className="space-y-3">
        <h3 id="action-preparation-formalities-title" className="text-xl font-black text-emerald-950">Vérification et publication</h3>
        <ActionBeforeVerificationSection
          form={form}
          validationIssues={validationIssues}
          validationIssueFields={validationIssueFields}
          errorMessage={errorMessage}
          guidedReadiness={guidedReadiness}
          actionId={actionId}
          updateField={updateField}
          onEditDefinition={onEditDefinition}
          onFormalitiesReadiness={onFormalitiesReadiness}
        />
      </section>
    </div>
  );
}
