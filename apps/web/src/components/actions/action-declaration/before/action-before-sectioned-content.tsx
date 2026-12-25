import type { ReactNode } from "react";
import { EssentialActionSection } from "./essential-action-section";
import { TerrainActionSection } from "./terrain-action-section";
import { TeamLogisticsSection } from "./team-logistics-section";
import type { ActionCreationSectionId } from "@/lib/actions/action-creation-sections";
import type { FormState } from "../model";
import type { ActiveRole } from "@/lib/domain-language";
import type { BeforeActionFieldUpdater } from "./model";
import type { ActionManualInvitationStatusRecord } from "@/lib/actions/participation/registration-records";
import type { CountryCode } from "@/lib/user-location-preference";
import { ActionBeforeFormalitiesSection } from "./action-before-formalities-section";
import { PreparationPlanningFields } from "./preparation-planning-fields";
import { PreparationAccessibilityFields } from "./preparation-accessibility-fields";
import { CmmCard } from "@/components/ui/cmm-card";
import { ActionBeforeCleanwalkLogisticsMap } from "./action-before-cleanwalk-logistics-map";

type SectionedContentProps = {
  /** Historical section identifiers continue resolving to the single form. */
  activeSection: ActionCreationSectionId;
  onEditDefinition?: (field?: string) => void;
  form: FormState;
  updateField: BeforeActionFieldUpdater;
  updateFields: (updates: Partial<FormState>) => void;
  countryCode?: CountryCode;
  onCountryCodeChange?: (countryCode: CountryCode) => void;
  userMetadata: { userId: string; activeRole?: ActiveRole; handle?: string; username?: string; displayName?: string };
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
  persistedMaterialActionId?: string | null;
  routePlanner?: ReactNode;
  initialRouteMode?: "generate";
};

export function ActionBeforeSectionedContent({
  onEditDefinition, form, updateField, updateFields, countryCode, onCountryCodeChange,
  userMetadata, showGroupJoinHelp, onToggleGroupJoinHelp, invitationStatuses,
  validationIssues, validationIssueFields, errorMessage, guidedReadiness, actionId,
  pendingRouteReferenceImage, onPendingRouteReferenceImageChange,
  isExistingAction = false, organizationScoped = false, organizationName,
  onFormalitiesReadiness, persistedMaterialActionId, routePlanner, initialRouteMode,
}: SectionedContentProps) {
  return <div className="space-y-5" data-testid="action-unified-form-content">
    <EssentialActionSection
      form={form} updateField={updateField} updateFields={updateFields}
      countryCode={countryCode} onCountryCodeChange={onCountryCodeChange}
      hasAttemptedSubmit={validationIssueFields.length > 0} validationIssueFields={validationIssueFields}
      userMetadata={userMetadata} showGroupJoinHelp={showGroupJoinHelp} onToggleGroupJoinHelp={onToggleGroupJoinHelp}
      isExistingAction={isExistingAction} actionId={actionId} invitationStatuses={invitationStatuses}
      organizationScoped={organizationScoped} organizationName={organizationName}
      unifiedPreparation
    />
    <section aria-labelledby="action-preparation-terrain-title" className="space-y-3">
      <h3 id="action-preparation-terrain-title" className="text-xl font-black text-emerald-950">Terrain et parcours</h3>
      <PreparationPlanningFields form={form} updateField={updateField} validationIssueFields={validationIssueFields} />
      <TerrainActionSection
        form={form} updateField={updateField} updateFields={updateFields} countryCode={countryCode}
        hasAttemptedSubmit={validationIssueFields.length > 0} validationIssueFields={validationIssueFields}
        onEditDefinition={onEditDefinition} actionId={actionId}
        pendingRouteReferenceImage={pendingRouteReferenceImage ?? null}
        onPendingRouteReferenceImageChange={onPendingRouteReferenceImageChange}
        generatorContent={routePlanner} initialRouteMode={initialRouteMode}
      />
      <CmmCard tone="emerald" variant="default" size="md">
        <section aria-label="Accessibilité du terrain" className="space-y-2">
          <h4 className="text-base font-black text-emerald-950">Accessibilité</h4>
          <PreparationAccessibilityFields form={form} updateField={updateField} updateFields={updateFields} validationIssueFields={validationIssueFields} />
        </section>
      </CmmCard>
    </section>
    <section aria-labelledby="action-preparation-team-title" className="space-y-3">
      <h3 id="action-preparation-team-title" className="text-xl font-black text-emerald-950">Matériel et préparation</h3>
      <TeamLogisticsSection form={form} updateField={updateField} updateFields={updateFields} validationIssueFields={validationIssueFields} unifiedPreparation persistedMaterialActionId={persistedMaterialActionId} />
      <ActionBeforeCleanwalkLogisticsMap />
    </section>
    <ActionBeforeFormalitiesSection form={form} actionId={actionId} updateField={updateField} onFormalitiesReadiness={onFormalitiesReadiness} />
    {(errorMessage || validationIssues.length > 0) ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-950" data-testid="action-form-save-errors">
      {errorMessage && !validationIssues.includes(errorMessage) ? <p>{errorMessage}</p> : null}
      {validationIssues.length ? <ul className="list-disc pl-5">{Array.from(new Set(validationIssues)).map((issue) => <li key={issue}>{issue}</li>)}</ul> : null}
    </div> : null}
    {guidedReadiness === "blocked" ? <p role="alert" className="text-sm font-semibold text-amber-900">Une formalité requise reste à déclarer envoyée.</p> : null}
  </div>;
}
