import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { IdentityAndSharingSection } from "./identity-and-sharing-section";
import { PlannedActionSection } from "./planned-action-section";
import { PreparationAndSafetySection } from "./preparation-and-safety-section";
import { ActionBeforeSectionedContent } from "./action-before-sectioned-content";
import type { ActionCreationSectionId } from "@/lib/actions/action-creation-sections";
import type { FormState } from "../model";
import type { BeforeActionFieldUpdater } from "./model";
import type { ActiveRole } from "@/lib/domain-language";
import type { CountryCode } from "@/lib/user-location-preference";
import type { ActionManualInvitationStatusRecord } from "@/lib/actions/participation/registration-records";
import { ActionBeforePersistenceStatus, type BeforeActionPersistenceStatus } from "./persistence-status";
import { ActionCreationActionBar, type ActionCreationActionBarConfig } from "../../action-creation-action-bar";
import { uploadActionRouteReference } from "@/lib/actions/action-media/action-route-reference-client";

export function ActionBeforeFormView({
  activeSection,
  onEditDefinition,
  form,
  submissionState,
  validationIssues,
  validationIssueFields,
  errorMessage,
  countryCode,
  onCountryCodeChange,
  userMetadata,
  updateField,
  updateFields,
  showGroupJoinHelp,
  onToggleGroupJoinHelp,
  invitationStatuses,
  handleSubmit,
  guidedReadiness,
  persistenceStatus,
  actionId,
  organizationScoped = false,
  organizationName,
  isExistingAction = false,
  onFormalitiesReadiness,
  onRetryDraftLoad,
  actionBar,
  routePlanner,
  initialRouteMode,
  publicationControls,
  publicationPending = false,
}: {
  activeSection: "all" | ActionCreationSectionId;
  onEditDefinition?: (field?: string) => void;
  form: FormState;
  submissionState: "idle" | "pending" | "success" | "error";
  validationIssues: string[];
  validationIssueFields: readonly string[];
  errorMessage: string | null;
  countryCode?: CountryCode;
  onCountryCodeChange: (countryCode: CountryCode) => void;
  userMetadata: {
    userId: string;
    activeRole?: ActiveRole;
    handle?: string;
    username?: string;
    displayName?: string;
  };
  updateField: BeforeActionFieldUpdater;
  updateFields: (updates: Partial<FormState>) => void;
  showGroupJoinHelp: boolean;
  onToggleGroupJoinHelp: () => void;
  invitationStatuses: ActionManualInvitationStatusRecord[];
  handleSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  guidedReadiness: "unknown" | "ready" | "blocked";
  persistenceStatus: BeforeActionPersistenceStatus;
  actionId: string | null;
  organizationScoped?: boolean;
  organizationName?: string;
  isExistingAction?: boolean;
  onFormalitiesReadiness?: (readiness: { known: boolean; blocked: boolean }) => void;
  onRetryDraftLoad?: () => void;
  actionBar: ActionCreationActionBarConfig;
  routePlanner?: ReactNode;
  initialRouteMode?: "generate";
  publicationControls?: ReactNode;
  publicationPending?: boolean;
}) {
  const sectioned = activeSection !== "all";
  const [pendingRouteReferenceImage, setPendingRouteReferenceImage] = useState<File | null>(null);
  const [routeReferenceUploadError, setRouteReferenceUploadError] = useState<string | null>(null);
  const [routeReferenceUploadRetry, setRouteReferenceUploadRetry] = useState(0);
  const pendingUploadAttemptRef = useRef<File | null>(null);

  useEffect(() => {
    if (!actionId || !pendingRouteReferenceImage || pendingUploadAttemptRef.current === pendingRouteReferenceImage) return;
    pendingUploadAttemptRef.current = pendingRouteReferenceImage;
    void uploadActionRouteReference(actionId, pendingRouteReferenceImage).then((media) => {
      updateField("routeReferenceImageMediaId", media.id);
      setPendingRouteReferenceImage(null);
      setRouteReferenceUploadError(null);
      pendingUploadAttemptRef.current = null;
    }).catch((error: unknown) => {
      pendingUploadAttemptRef.current = null;
      setRouteReferenceUploadError(error instanceof Error ? error.message : "L’image de référence n’a pas pu être envoyée.");
    });
  }, [actionId, pendingRouteReferenceImage, routeReferenceUploadRetry, updateField]);

  return (
    <div className="relative overflow-hidden bg-slate-50 px-3 py-4 sm:px-4 md:py-5">
      <div className="cmm-page-width relative space-y-3">
        <ActionBeforePersistenceStatus status={persistenceStatus} onRetry={onRetryDraftLoad} />
        {sectioned ? null : <CmmCard tone="emerald" variant="default" size="md"><h2 className="text-xl font-black tracking-tight text-emerald-950">Préparer une action future</h2></CmmCard>}
        <form onSubmit={(event) => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ handleSubmit(event); }} className="space-y-3">
          <fieldset disabled={publicationPending} className="min-w-0 space-y-3 border-0 p-0">
          {sectioned ? (
            <ActionBeforeSectionedContent
              activeSection={activeSection}
              onEditDefinition={onEditDefinition}
              form={form}
              updateField={updateField}
              updateFields={updateFields}
              countryCode={countryCode}
              onCountryCodeChange={onCountryCodeChange}
              userMetadata={userMetadata}
              showGroupJoinHelp={showGroupJoinHelp}
              onToggleGroupJoinHelp={onToggleGroupJoinHelp}
              invitationStatuses={invitationStatuses}
              validationIssues={validationIssues}
              validationIssueFields={validationIssueFields}
              errorMessage={errorMessage}
              guidedReadiness={guidedReadiness}
              actionId={actionId}
              pendingRouteReferenceImage={pendingRouteReferenceImage}
              onPendingRouteReferenceImageChange={setPendingRouteReferenceImage}
              isExistingAction={isExistingAction}
              organizationScoped={organizationScoped}
              organizationName={organizationName}
              onFormalitiesReadiness={onFormalitiesReadiness}
              routePlanner={routePlanner}
              initialRouteMode={initialRouteMode}
              persistedMaterialActionId={actionBar.isAuthenticated ? actionId : null}
            />
          ) : (
            <>
              <div className="space-y-3">
                <IdentityAndSharingSection form={form} updateField={updateField} updateFields={updateFields} userMetadata={userMetadata} showGroupJoinHelp={showGroupJoinHelp} onToggleGroupJoinHelp={onToggleGroupJoinHelp} hasAttemptedSubmit={validationIssueFields.length > 0} validationIssueFields={validationIssueFields} actionId={actionId} organizationScoped={organizationScoped} organizationName={organizationName} isExistingAction={isExistingAction} />
                <PlannedActionSection form={form} updateField={updateField} updateFields={updateFields} countryCode={countryCode} onCountryCodeChange={onCountryCodeChange} hasAttemptedSubmit={validationIssueFields.length > 0} validationIssueFields={validationIssueFields} />
                <PreparationAndSafetySection form={form} updateField={updateField} updateFields={updateFields} />
              </div>
              {validationIssues.length > 0 || errorMessage ? <div className="rounded-[1.5rem] border border-rose-200/70 bg-[#FFF7F8] px-4 py-3 text-sm leading-6 text-rose-950"><div className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} className="text-rose-500" />La préparation n&apos;a pas encore pu être enregistrée</div>{validationIssues.length > 0 ? <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-800/80">{validationIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : null}{errorMessage && validationIssues.length === 0 ? <p className="mt-2 text-xs text-rose-800/80">{errorMessage}</p> : null}</div> : null}
            </>
          )}
          {pendingRouteReferenceImage && routeReferenceUploadError ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{routeReferenceUploadError}{actionId ? <button type="button" className="ml-2 font-bold underline" onClick={() => { pendingUploadAttemptRef.current = null; setRouteReferenceUploadError(null); setRouteReferenceUploadRetry((count) => count + 1); }}>Réessayer</button> : null}</p> : null}
          <ActionCreationActionBar config={actionBar} submissionPending={submissionState === "pending" || publicationPending} />
          </fieldset>
        </form>
        {publicationControls}
      </div>
    </div>
  );
}
