#!/usr/bin/env python3
"""Build a reviewable patch without modifying the checkout. Run after the planner bridge.
Fail on missing/ambiguous anchors or changed whole-file bases; reconcile manually then.
Usage: python documentation/specs/formulaire-action-unique/prepare-patch.py > /tmp/formulaire-action-unique.patch
"""
from pathlib import Path
import difflib
import hashlib
import sys

ROOT = Path.cwd()
SPEC = Path(__file__).resolve().parent
A = 'apps/web/src/components/actions/'
B = A + 'action-declaration/'
C = B + 'before/'
changes = {}

def blob_id(text):
    raw = text.encode('utf-8')
    return hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()

def read(path):
    p = ROOT / path
    if not p.is_file():
        raise ValueError(f'Missing source: {path}')
    return p.read_bytes().decode('utf-8')

def whole(path, base_hash=None):
    new = (SPEC / 'candidates' / path).read_text(encoding='utf-8')
    if base_hash is None:
        if (ROOT / path).exists():
            raise ValueError(f'New candidate already exists: {path}; reconcile manually')
        old = None
    else:
        old = read(path)
        if blob_id(old) != base_hash:
            raise ValueError(f'Changed base: {path}; reconcile candidate manually, never overwrite')
    changes[path] = (old, new)

def remove(path, base_hash):
    old = read(path)
    if blob_id(old) != base_hash:
        raise ValueError(f'Changed base: {path}; reconcile removal manually')
    changes[path] = (old, None)

def edit(path, replacements):
    base, old = changes[path] if path in changes else (read(path), read(path))
    new = old
    for before, after in replacements:
        if new.count(before) != 1:
            raise ValueError(f'{path}: expected exactly one anchor: {before[:120]!r}')
        new = new.replace(before, after, 1)
    changes[path] = (base, new)

# Whole-file candidates are guarded by exact Git blob identity.
whole(B+'action-route-entry-panel.tsx','e11fc3d21baa42511bb169de8659ff32868ed343')
whole(B+'action-route-entry-panel.test.tsx','fcce920e3a169f88897aba2fd6f3178be597df09')
whole(C+'action-before-sectioned-content.tsx','f5808999639caada121e5bfb5d8c90d290f72d4e')
whole(C+'action-before-sectioned-content.test.tsx','2a8cbd2afe54600d32ce95206afe7d5fde33bc56')
# The publication review and preview are explicitly removed; retain legal owner and privacy test.
whole(C+'action-before-formalities-section.tsx')
whole(C+'action-before-formalities-section.test.tsx')
remove(C+'action-before-verification-section.tsx','c8613cb999ab2ae5449c8844c6ae40e316ecbed3')
remove(C+'action-before-verification-section.test.tsx','83dd06aafc4a7941d795f3f8800ed746309b8eb8')
# Do not apply the shell-sections hunk of former 03-raccord-formulaire.patch before this candidate.
whole(A+'action-creation-shell-sections.tsx','fbf67f5c8e057d853c9007dd19a2663e4f88a13d')
for file in ['action-schedule-weather.model.ts','action-schedule-weather.tsx','action-schedule-weather.test.ts']:
    whole(C+file)

edit(C+'essential-action-section.tsx', [
    ('import { RouteTopologyFieldset } from "../action-location-inputs";', 'import { ActionScheduleWeather } from "./action-schedule-weather";\nimport { RouteTopologyFieldset } from "../action-location-inputs";'),
    ('  organizationName?: string;\n};', '  organizationName?: string;\n  unifiedPreparation?: boolean;\n};'),
    ('  organizationName,\n}: EssentialActionSectionProps)', '  organizationName,\n  unifiedPreparation = false,\n}: EssentialActionSectionProps)'),
    ('          {form.interventionMode?.mode !== "multi_zone" ? <RouteTopologyFieldset', '          {!unifiedPreparation && form.interventionMode?.mode !== "multi_zone" ? <RouteTopologyFieldset'),
    ('            validationIssueFields={validationIssueFields}\n          />\n        </section>\n\n        <section aria-labelledby="before-essential-location"', '            validationIssueFields={validationIssueFields}\n          />\n          {unifiedPreparation ? <ActionScheduleWeather form={form} onChangeDate={(date) => updateField("actionDate", date)} /> : null}\n        </section>\n\n        <section aria-labelledby="before-essential-location"'),
    ('            isExistingAction={isExistingAction}\n          />', '            isExistingAction={isExistingAction}\n            unifiedPreparation={unifiedPreparation}\n          />'),
])
# The location is entered before the date; the forecast is placed just below the hours.
path = C+'essential-action-section.tsx'
current = changes[path][1]
start = current.index('        <section className="py-4">\n          <ScheduleFields')
mid = current.index('        <section aria-labelledby="before-essential-location"', start)
end = current.index('        <section className="space-y-2 py-4">', mid)
edit(path, [(current[start:end], current[mid:end] + current[start:mid])])
edit(C+'identity-and-sharing-section.tsx', [
    ('import { ClipboardList } from "lucide-react";', 'import { ClipboardList } from "lucide-react";\nimport { CmmButton } from "@/components/ui/cmm-button";\nimport { InterventionModeFields } from "./intervention-mode-fields";'),
    ('  isExistingAction?: boolean;\n};', '  isExistingAction?: boolean;\n  unifiedPreparation?: boolean;\n};'),
    ('  isExistingAction = false,\n  hasAttemptedSubmit,', '  isExistingAction = false,\n  unifiedPreparation = false,\n  hasAttemptedSubmit,'),
    ('        <AssociatedAccountsFields form={form}', '        {unifiedPreparation ? <div className="space-y-2">\n          <InterventionModeFields form={form} updateFields={applyUpdates} />\n          {!actionId ? <CmmButton type="submit" tone="secondary" size="sm">Enregistrer pour gérer les équipes</CmmButton> : null}\n        </div> : null}\n        <AssociatedAccountsFields form={form}'),
])
# Split existing practical fields at their natural owner, without duplicating FormState.
path = C+'preparation-and-safety-section.tsx'
old = read(path)
start = old.index('        <CmmField id="before-participant-message"')
end = old.index('        <PreparationLogisticsNotesFields', start)
message = old[start:end]
edit(path, [
    ('function PreparationLogisticsNotesFields(', 'export function PreparationLogisticsNotesFields('),
    ('export function PreparationPracticalInformationFields(', 'export function PreparationParticipantMessageField({ form, updateField }: BaseSectionProps) {\n  return (\n'+message+'  );\n}\n\nexport function PreparationPracticalInformationFields('),
    # Replace the original occurrence only after adding the extracted field (both exist at this point).
])
current = changes[path][1]
start = current.index('export function PreparationPracticalInformationFields(')
end = current.index('export function PreparationAndSafetySection(', start)
practical = current[start:end]
edit(path, [(practical, practical.replace(message, '        <PreparationParticipantMessageField form={form} updateField={updateField} />\n'))])
edit(C+'identity-and-sharing-section.tsx', [
    ('import { InterventionModeFields } from "./intervention-mode-fields";', 'import { InterventionModeFields } from "./intervention-mode-fields";\nimport { PreparationParticipantMessageField } from "./preparation-and-safety-section";'),
    ('          />\n        </section>\n    </div>', '          />\n          {unifiedPreparation ? <PreparationParticipantMessageField form={form} updateField={updateField} /> : null}\n        </section>\n    </div>'),
])
edit(C+'team-logistics-section.tsx', [
    ('import { PreparationPracticalInformationFields } from "./preparation-and-safety-section";', 'import { PreparationPracticalInformationFields, PreparationLogisticsNotesFields } from "./preparation-and-safety-section";\nimport { ActionEquipmentNeedsPanel } from "@/components/actions/action-equipment-needs-panel";'),
    ('  validationIssueFields: readonly string[];\n};', '  validationIssueFields: readonly string[];\n  unifiedPreparation?: boolean;\n  persistedMaterialActionId?: string | null;\n};'),
    ('  validationIssueFields,\n}: TeamLogisticsSectionProps)', '  validationIssueFields,\n  unifiedPreparation = false,\n  persistedMaterialActionId,\n}: TeamLogisticsSectionProps)'),
    ('        <PreparationPracticalInformationFields form={form} updateField={updateField} />', '        {unifiedPreparation ? <PreparationLogisticsNotesFields form={form} updateField={updateField} /> : <PreparationPracticalInformationFields form={form} updateField={updateField} />}'),
    ('      <PreparationEquipmentNeedsFields form={form} updateField={updateField} />', '      <PreparationEquipmentNeedsFields form={form} updateField={updateField} />\n      {persistedMaterialActionId ? <ActionEquipmentNeedsPanel actionId={persistedMaterialActionId} authenticated /> : null}'),
    ('        summary="Sécurité et accessibilité"', '        summary={unifiedPreparation ? "Sécurité" : "Sécurité et accessibilité"}'),
    ('            <PreparationPlanningFields form={form} updateField={updateField} validationIssueFields={validationIssueFields} embedded />', '            {!unifiedPreparation ? <PreparationPlanningFields form={form} updateField={updateField} validationIssueFields={validationIssueFields} embedded /> : null}'),
    ('          <section aria-labelledby="before-accessibility-group"', '          {!unifiedPreparation ? <section aria-labelledby="before-accessibility-group"'),
    ('<PreparationAccessibilityFields form={form} updateField={updateField} updateFields={updateFields} validationIssueFields={validationIssueFields} />\n          </section>', '<PreparationAccessibilityFields form={form} updateField={updateField} updateFields={updateFields} validationIssueFields={validationIssueFields} />\n          </section> : null}'),
])
# The checklist is operational: keep its suggestions, not the general publication advice.
edit(C+'terrain-action-section.tsx', [
    ('import { useRef, useState } from "react";', 'import { useRef, useState, type ReactNode } from "react";'),
    ('  onPendingRouteReferenceImageChange,\n}: BaseSectionProps & {', '  onPendingRouteReferenceImageChange,\n  generatorContent,\n  initialRouteMode,\n}: BaseSectionProps & { generatorContent?: ReactNode; initialRouteMode?: "generate";'),
    ('    intent="planned"\n    description=', '    intent="planned"\n    generatorContent={generatorContent}\n    initialMode={initialRouteMode}\n    description='),
    ('        <SectionLabel icon={MapPinned} title="Terrain" />', '        {routeEntryPanel}\n        <SectionLabel icon={MapPinned} title="Terrain" />'),
    ('        {isRouteInterventionMode(mode) ? routeEntryPanel : null}\n', ''),
])
edit(C+'action-before-form-view.tsx', [
    ('type FormEvent } from "react";', 'type FormEvent, type ReactNode } from "react";'),
    ('  actionBar,\n}: {', '  actionBar,\n  routePlanner,\n  initialRouteMode,\n  publicationControls,\n  publicationPending = false,\n}: {'),
    ('  actionBar: ActionCreationActionBarConfig;\n})', '  actionBar: ActionCreationActionBarConfig;\n  routePlanner?: ReactNode;\n  initialRouteMode?: "generate";\n  publicationControls?: ReactNode;\n  publicationPending?: boolean;\n})'),
    ('          {sectioned ? (', '          <fieldset disabled={publicationPending} className="min-w-0 space-y-3 border-0 p-0">\n          {sectioned ? ('),
    ('              onFormalitiesReadiness={onFormalitiesReadiness}\n            />', '              onFormalitiesReadiness={onFormalitiesReadiness}\n              routePlanner={routePlanner}\n              initialRouteMode={initialRouteMode}\n              persistedMaterialActionId={actionBar.isAuthenticated ? actionId : null}\n            />'),
    ('          <ActionCreationActionBar config={actionBar} submissionPending={submissionState === "pending"} />\n        </form>', '          <ActionCreationActionBar config={actionBar} submissionPending={submissionState === "pending" || publicationPending} />\n          </fieldset>\n        </form>\n        {publicationControls}'),
])
# The original planner attachment archive must already provide the direct form bridge.
edit(C+'model.ts', [
    ('  plannerOnly?: boolean;\n', '  plannerOnly?: boolean;\n  initialRouteMode?: "generate";\n'),
])
path = C+'form.tsx'
old = read(path)
view_lines = [l for l in old.splitlines() if l.startswith('  const formView = <ActionBeforeFormView ')]
if len(view_lines) != 1:
    raise ValueError('Expected the direct planner bridge from previous lot 03')
view = view_lines[0]
new_view = view.replace('actionBar={resolvedActionBar}', 'actionBar={resolvedActionBar} routePlanner={planner} initialRouteMode={initialRouteMode} publicationControls={retainedPublication} publicationPending={publicationState === "pending"}')
edit(path, [
    ('  plannerOnly = false,\n', '  plannerOnly = false,\n  initialRouteMode,\n'),
    ('    if (!field) return;\n    const id = BEFORE_VALIDATION_FIELD_IDS[field];', '    const id = BEFORE_VALIDATION_FIELD_IDS[field ?? "departureLocationLabel"];'),
    ('  if (submissionState === "success") {', '  const unifiedForm = activeSection !== "all" && !plannerOnly;\n  if ((submissionState === "success" && (!unifiedForm || publishedAt || publishedAction?.reviewState === "pending_review")) || (unifiedForm && publicationState === "success")) {'),
    (view+'\n',''),
    ('  return plannerOnly ? <>{planner ?? <p role="status">Le planificateur n’est pas disponible pour cette action.</p>}</> : <>{formView}{planner}</>;', '''  const publishDisabled = persistenceStatus !== "account" || submissionState === "pending";
  const retainedPublication = unifiedForm && isAuthenticated && createdId ? <ActionBeforePublicationView
    form={form} publishedAction={publishedAction} createdId={createdId} publishedAt={publishedAt}
    publicationState={publicationState} publicationError={publicationError}
    publicationConfirmationOpen={publicationConfirmationOpen} guidedWorkflow={guidedWorkflow}
    guidedReadiness={guidedReadiness} shareActionId={shareActionId} publishDisabled={publishDisabled} materialTrackingInline
    onRequestPublish={() => { if (!publishDisabled) requestPublish(); }} onCancelPublication={cancelPublication}
    onConfirmPublish={() => { if (!publishDisabled) void confirmPublish(); }}
    onContinueComplete={onContinueComplete} onShare={setShareActionId}
  /> : null;
'''+new_view+'''
  return plannerOnly ? <>{planner ?? <p role="status">Le planificateur n’est pas disponible pour cette action.</p>}</> : unifiedForm ? formView : <>{formView}{planner}</>;'''),
])
edit(A+'action-creation-action-bar.tsx', [
    ('  isFinalStep: boolean;\n', '  isFinalStep: boolean;\n  singlePage?: boolean;\n'),
    ('          <CmmButton\n            type="button"\n            tone="tertiary"', '          {!config.singlePage ? <CmmButton\n            type="button"\n            tone="tertiary"'),
    ('            {fr ? "Précédent" : "Previous"}\n          </CmmButton>', '            {fr ? "Précédent" : "Previous"}\n          </CmmButton> : null}'),
])
path = A+'action-creation-shell.tsx'
old = read(path)
start = old.index('  const workflowStepIndex = ACTION_WORKFLOW_STEPS.indexOf(activeStep);')
end = old.index('  const sharedViewProps = {', start)
bar = old[start:end]
newbar = '''  const actionBar: ActionCreationActionBarConfig = {
    actionId: actionIdForRender,
    onConfirmDiscard: handleDiscardLocalDraft,
    onPrevious: handlePreviousSection,
    previousDisabled: true,
    singlePage: true,
    isFinalStep: true,
    isAuthenticated: formProps.isAuthenticated,
    signInHref: formProps.signInHref,
    signUpHref: formProps.signUpHref,
  };
'''
legacy = old[old.index('  if (sectionsEnabled) {\n    return <ActionCreationSectionsView'):]
# Keep historic route/state inputs for compatibility, but no second visible form.
newlegacy = legacy.split('\n')[1].replace('    return','  return',1)+'\n}\n'
edit(path, [
    ('import { ActionWorkflowStepContent, GuidedActionWorkflowView } from "./action-creation-shell-workflow";\n',''),
    ('import { ACTION_WORKFLOW_STEPS } from "@/lib/actions/action-workflow";\n',''),
    ('import { ACTION_CREATION_SECTIONS } from "@/lib/actions/action-creation-sections";\n',''),
    (' localDevAuth={localDevAuth} sectionsEnabled={sectionsEnabled} territoryPreference=', ' localDevAuth={localDevAuth} territoryPreference='),
    ('  localDevAuth,\n  sectionsEnabled,\n  territoryPreference,\n}: {','  localDevAuth,\n  territoryPreference,\n}: {'),
    ('  sectionsEnabled: boolean;\n',''),
    ('    activeStep,\n',''),
    ('    handleNextSection,\n',''),
    ('    handleNextStep,\n',''),
    ('    handleBeforeFormChange,\n',''),
    ('    navigateToStep,\n',''),
    ('    renderedWorkflow,\n',''),
    (bar,newbar),
    (legacy,newlegacy),
])
# Retain publication state/actions, remove every redundant recap including confirmation dialog.
path = C+'form-status-views.tsx'
old = read(path)
summary_start = old.index('    <div className="mt-6 border-t border-emerald-200/70 pt-5" data-testid="action-publication-summary">')
summary_end = old.index('\n  </CmmCard>', summary_start)
confirm_start = old.index('<dl className="grid gap-3 sm:grid-cols-2">', old.index('function PublicationConfirmationDialog'))
confirm_end = old.index('</dl>', confirm_start) + len('</dl>')
edit(path, [
    ('import { buildPublicationSummary } from "./model";\n', ''),
    ('function publicationReviewTitle(isPublished: boolean): string { return isPublished ? "Action prête et publiée" : "Vérifier avant publication"; }\n', ''),
    ('  publicationError: string | null;\n', '  publicationError: string | null;\n  publishDisabled?: boolean;\n  materialTrackingInline?: boolean;\n'),
    ('onClick={onRequestPublish} disabled={publicationState === "pending"}', 'onClick={onRequestPublish} disabled={Boolean(props.publishDisabled) || publicationState === "pending"}'),
    ('function PublicationSummaryCard(props: ActionBeforePublicationProps & { summary: ReturnType<typeof buildPublicationSummary>; isPublished: boolean; reviewPending: boolean; readinessLabel: string; readinessTone: "emerald" | "amber" }) {', 'function PublicationStatusCard(props: ActionBeforePublicationProps & { isPublished: boolean; reviewPending: boolean }) {'),
    ('const { createdId, publicationError, guidedWorkflow, summary, isPublished, reviewPending, readinessLabel, readinessTone } = props;', 'const { createdId, publicationError, isPublished, reviewPending } = props;'),
    ('{!isPublished && !reviewPending && guidedWorkflow ? <CmmPill tone={readinessTone} size="sm">{readinessLabel}</CmmPill> : null}', ''),
    ('publicationReviewTitle(isPublished)', 'isPublished ? "Action publiée" : "Publication"'),
    ('{publicationError ? <p className="text-sm font-semibold text-rose-700">', '{props.publishDisabled && !isPublished && !reviewPending ? <p className="text-sm text-slate-600">Enregistrez les modifications avant de publier.</p> : null}{publicationError ? <p role="alert" className="text-sm font-semibold text-rose-700">'),
    (old[summary_start:summary_end], ''),
    ('{ open, summary, onClose, onConfirmPublish }: { open: boolean; summary: ReturnType<typeof buildPublicationSummary>;', '{ open, onClose, onConfirmPublish }: { open: boolean;'),
    (old[confirm_start:confirm_end], ''),
    ('const { form, publishedAction, publishedAt, guidedReadiness, publicationConfirmationOpen, shareActionId, onCancelPublication, onConfirmPublish, onShare } = props;', 'const { publishedAction, publishedAt, publicationConfirmationOpen, shareActionId, onCancelPublication, onConfirmPublish, onShare } = props;'),
    ('  const publicationSummary = buildPublicationSummary(publishedAction ?? form);\n', ''),
    ('  const readinessLabel = guidedReadiness === "ready" ? "Prêt à publier" : guidedReadiness === "blocked" ? "À vérifier" : "À compléter";\n', ''),
    ('  const readinessTone = guidedReadiness === "ready" ? "emerald" : "amber";\n', ''),
    ('<PublicationSummaryCard {...props} summary={publicationSummary} isPublished={isPublished} reviewPending={reviewPending} readinessLabel={readinessLabel} readinessTone={readinessTone} />', '<PublicationStatusCard {...props} isPublished={isPublished} reviewPending={reviewPending} />'),
    ('<ActionAttendanceRegistryPanel actionId={props.createdId} mode="preparation" />', '<ActionAttendanceRegistryPanel actionId={props.createdId} mode="preparation" showEquipmentNeeds={!props.materialTrackingInline} />'),
    ('<PublicationConfirmationDialog open={publicationConfirmationOpen} summary={publicationSummary}', '<PublicationConfirmationDialog open={publicationConfirmationOpen && !props.publishDisabled}'),
])
# Keep the equipment panel canonical, with an opt-out only where it has been relocated.
edit(A+'action-attendance-registry-panel.tsx', [
    ('export function ActionAttendanceRegistryPanel({ actionId, mode }: { actionId: string; mode: AttendanceRegistryMode })', 'export function ActionAttendanceRegistryPanel({ actionId, mode, showEquipmentNeeds = true }: { actionId: string; mode: AttendanceRegistryMode; showEquipmentNeeds?: boolean })'),
    ('<ActionEquipmentNeedsPanel actionId={actionId} authenticated />', '{showEquipmentNeeds ? <ActionEquipmentNeedsPanel actionId={actionId} authenticated /> : null}'),
])

# Group-count prefill uses the existing forecast structure contract, never a new team model.
edit(C+'planner-form-attachment.ts', [
    ('  const groupCount = form.operationalRoute?.plannerGroupCount;', '  const groupCount = form.organizationalRelations?.expectedTeamCount ?? form.operationalRoute?.plannerGroupCount;'),
    ('groupCount && groupCount <= volunteers', 'groupCount && groupCount <= 12 && groupCount <= volunteers'),
    ('  const prepared = handoff.preparationData;', '  const expectedTeams = form.organizationalRelations?.expectedTeamCount;\n  if (expectedTeams && route.plannerGroupCount !== expectedTeams) return null;\n  const prepared = handoff.preparationData;'),
])
edit(C+'action-before-route-planner.tsx', [
    ('  const initialOptions = buildFormPlannerOptions(form);', '  const initialOptions = buildFormPlannerOptions(form);\n  const expectedTeams = form.organizationalRelations?.expectedTeamCount ?? 0;\n  const expectedParticipants = Number(form.volunteersCount);'),
    ('    form.volunteersCount, form.plannedObjective,', '    form.volunteersCount, expectedTeams, form.plannedObjective,'),
    ('  return <section aria-label="Parcours calculé"', '  if (expectedParticipants > 100 || expectedTeams > 12 || (expectedTeams > 0 && expectedTeams > expectedParticipants)) return <p role="alert" className="text-sm font-semibold text-amber-900">Le générateur accepte au maximum 100 bénévoles et 12 groupes, sans dépasser l’effectif. Ajustez la répartition ou utilisez un parcours prévu distinct.</p>;\n  return <section aria-label="Parcours calculé"'),
])

# Extract the existing weather advice projection without changing its thresholds or labels.
path = 'apps/web/src/lib/actions/action-preparation-checklist.ts'
old = read(path)
if blob_id(old) != '4e1b8b44152e1068c2b4ebdac4f8df7d025ad3c6':
    raise ValueError(f'Weather advice owner changed: {path}; reconcile extraction manually')
start = old.index('function buildAvailableWeatherRecommendations(')
end = old.index('\nfunction buildWeatherRecommendations(', start)
section = old[start:end]
body = section[section.index('  const recommendations:'):section.index('  return { weatherRecommendations:')]
body = body.replace('context.hourly', 'hourly').replace('  const operational = plannerWeatherOperationalAssessment(context);\n','').replace('operational?.operationalLimitMinutes !== null && operational?.operationalLimitMinutes !== undefined','operationalLimitMinutes !== null').replace('${operational.operationalLimitMinutes}', '${operationalLimitMinutes}')
newsection = """export function buildWeatherPointRecommendations(
  hourly: readonly PlannerWeatherContext["hourly"][number][],
  operationalLimitMinutes: number | null,
): ActionVolunteerChecklist["weatherRecommendations"] {
"""+body+"""  return recommendations;
}

function buildAvailableWeatherRecommendations(
  context: PlannerWeatherContext,
): Pick<ActionVolunteerChecklist, "weatherRecommendations" | "weatherStatus" | "weatherMessage"> {
  const recommendations = buildWeatherPointRecommendations(context.hourly, plannerWeatherOperationalAssessment(context)?.operationalLimitMinutes ?? null);
  return { weatherRecommendations: recommendations, weatherStatus: "available", weatherMessage: "Prévisions météo disponibles pour le créneau sélectionné" };
}
"""
edit(path, [(section,newsection)])

# Update the canonical page fiche only when its existing wording still matches.
path = 'documentation/pages_site/routes/02-agir/actions-new/actions-new-README.md'
old = read(path)
# Preserve the following detailed schedule, address, data and persistence contracts.
start = old.index('- **Répartition des champs Web** : ')
end = old.index('Les champs temporels restent vides', start)
edit(path, [(old[start:end], "- **Répartition des champs Web** : un seul formulaire de préparation réunit le type d’action, le titre, la description, le lieu, les horaires et la météo, l’organisation et les effectifs par structure, la composition des équipes, le terrain et le parcours, le matériel, la checklist, la sécurité, l’accessibilité et les formalités nécessaires. Les paramètres du parcours prévu sont saisis une seule fois ; l’action conserve un seul `FormState`. Les anciennes entrées `definir`, `preparer` et le workflow historique résolvent vers ce même formulaire. ")])
for heading, replacement in [
    ('Composition de la préparation', "Le lieu précède les dates et horaires. La météo contextuelle est adjacente au créneau ; les équipes sont rattachées aux effectifs prévisionnels par structure. Les quatre méthodes de parcours prévu sont description, GPX, image et générateur. Le générateur est monté à la demande et rattache le parcours au formulaire courant. Les besoins matériels, les informations pratiques, la checklist et les champs de sécurité/accessibilité suivent les équipes. Le type de terrain, la difficulté et les déchets attendus précèdent le parcours ; l’accessibilité suit le parcours. Le message aux participants rejoint l’organisation et les notes internes la logistique. La revue générale, les récapitulatifs et suggestions génériques ainsi que l’aperçu public redondant sont supprimés du formulaire ; les formalités nécessaires restent en fin de page. Les erreurs utiles, la qualification et les contrôles serveur restent applicables. Enregistrer conserve le formulaire et active les contrôles privés existants en bas de page ; publier reste une action explicite après sauvegarde. Jour J et Bilan restent des espaces distincts."),
    ('Composition de l’étape Préparation', "La météo du formulaire utilise le lieu confirmé, la date et l’intégralité du créneau prévu. La prévision du jour est affichée avant précision du créneau ; les alertes horaires ne sont calculées que sur des données complètes et à venir. Une seule prévision multi-jours est demandée par lieu et fuseau ; les dates et heures sont évaluées localement. Les conseils ciblés utilisent la projection météo existante. En cas de pluie ou de seuil opérationnel dépassé, la première date ultérieure favorable au même horaire et pour la même durée peut être proposée si elle est réellement couverte. Le choix reste explicite. Une chaleur prévue ne constitue pas une alerte canicule officielle. Aucun report automatique, aucune garantie de météo future, aucun créneau recommandé à partir de données manquantes."),
]:
    current = changes[path][1]
    prefix = f'- **{heading}** : '
    begin = current.index(prefix)
    finish = current.index('\n', begin)
    edit(path, [(current[begin:finish], prefix+replacement)])

# Emit only once every exact anchor has passed. No writes or Git operations.
for path, (old, new) in changes.items():
    if old == new:
        continue
    print(f'diff --git a/{path} b/{path}')
    if old is None:
        print('new file mode 100644')
    elif new is None:
        print('deleted file mode 100644')
    sys.stdout.writelines(difflib.unified_diff((old or '').splitlines(keepends=True), (new or '').splitlines(keepends=True), fromfile=f'a/{path}' if old is not None else '/dev/null', tofile=f'b/{path}' if new is not None else '/dev/null'))
