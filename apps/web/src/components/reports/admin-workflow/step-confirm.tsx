"use client";

import type {
  ModerationActionStatus,
  ModerationCleanPlaceStatus,
  ModerationEntityType,
  ModerationVisibility,
} from "@/lib/admin/moderation/moderation-client";
import type {
  ActionModerationEditDraft,
  AdminWorkflowController,
  CleanPlaceModerationEditDraft,
} from "./types";
import { SignalementMediaProofs } from "@/components/actions/signalement-media/signalement-media-proofs";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmField, CmmInput, CmmSelect, CmmTextarea } from "@/components/ui/cmm-field";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { ActionPollutionReferenceRecordsPanel } from "./action-pollution-reference-records-panel";

type StepConfirmProps = { workflow: AdminWorkflowController };

function updateActionDraft<K extends keyof ActionModerationEditDraft>(
  workflow: AdminWorkflowController,
  key: K,
  value: ActionModerationEditDraft[K],
) {
  workflow.setActionEditDraft((draft) => (draft ? { ...draft, [key]: value } : draft));
}

function updateCleanPlaceDraft<K extends keyof CleanPlaceModerationEditDraft>(
  workflow: AdminWorkflowController,
  key: K,
  value: CleanPlaceModerationEditDraft[K],
) {
  workflow.setCleanPlaceEditDraft((draft) => (draft ? { ...draft, [key]: value } : draft));
}

function ImportConfirmationPanel({ workflow, fr }: StepConfirmProps & { fr: boolean }) {
  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
      <p className="cmm-text-caption font-semibold uppercase tracking-wide cmm-text-muted">
        {fr ? "Import : dry-run obligatoire" : "Import: dry-run required"}
      </p>
      <p className="mt-1 cmm-text-small cmm-text-secondary">
        {fr
          ? "1) Prévisualiser (dry-run) 2) Vérifier le résumé 3) Confirmer l'import."
          : "1) Preview (dry-run) 2) Verify summary 3) Confirm import."}
      </p>
      <CmmField className="mt-3" label={fr ? "Données à importer" : "Import data"}>
        <CmmTextarea
          value={workflow.importPayload}
          onChange={(event) => workflow.setImportPayload(event.target.value)}
          rows={8}
          className="font-mono cmm-text-caption cmm-text-secondary"
          spellCheck={false}
        />
      </CmmField>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <CmmButton
          onClick={() => { void workflow.onImportDryRun().catch(() => undefined); }}
          tone="secondary"
          loading={workflow.importDryRunState === "pending"}
        >
          {workflow.importDryRunState === "pending" ? "Dry-run..." : "Previsualiser (dry-run)"}
        </CmmButton>
        <CmmButton
          onClick={() => { void workflow.onImportPastActions().catch(() => undefined); }}
          disabled={!workflow.canConfirmImport}
          loading={workflow.importState === "pending"}
          tone="primary"
        >
          {workflow.importState === "pending" ? "Import..." : "Confirmer import"}
        </CmmButton>
      </div>
      <CmmField className="mt-3" label="Confirmation explicite">
        <CmmInput
          value={workflow.importConfirmationText}
          onChange={(event) => workflow.setImportConfirmationText(event.target.value)}
          placeholder="Taper: CONFIRMER IMPORT"
          className="cmm-text-small font-normal normal-case cmm-text-primary"
        />
      </CmmField>
      {workflow.importPreview ? <ImportPreview summary={workflow.importPreview} /> : null}
    </div>
  );
}

function ImportPreview({ summary }: { summary: NonNullable<AdminWorkflowController["importPreview"]> }) {
  return (
    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 cmm-text-caption text-emerald-900">
      <p className="font-semibold">Dry-run valide</p>
      <p>
        {summary.count} ligne(s) | Geo ok: {summary.stats.withCoordinates} | Geo manquante:{" "}
        {summary.stats.missingCoordinates}
      </p>
      <p>
        Volume: {summary.stats.totalWasteKg.toFixed(1)} kg | Megots: {summary.stats.totalButts} |
        Benevoles: {summary.stats.totalVolunteers}
      </p>
      <p>
        Periode: {summary.stats.dateMin ?? "n/a"} -&gt; {summary.stats.dateMax ?? "n/a"}
      </p>
      {summary.dryRunProof ? (
        <p>
          Jeton dry-run valable jusqu&apos;a {new Date(summary.dryRunProof.expiresAt).toLocaleString("fr-FR")}
        </p>
      ) : null}
    </div>
  );
}

function ActionDraftFields({ workflow }: StepConfirmProps) {
  const draft = workflow.actionEditDraft;
  if (workflow.moderationEntityType !== "action" || !draft) return null;
  const numericFields: Array<[keyof ActionModerationEditDraft, string]> = [
    ["latitude", "Latitude"],
    ["longitude", "Longitude"],
    ["wasteKg", "Poids total hors mégots kg"],
    ["cigaretteButts", "Mégots"],
    ["cigaretteButtsKg", "Mégots kg"],
    ["volunteersCount", "Bénévoles"],
    ["durationMinutes", "Durée min"],
    ["wasteRecyclablesKg", "Recyclables kg"],
    ["wasteGlassKg", "Verre kg"],
    ["wasteHouseholdKg", "Déchets ménagers kg"],
    ["wasteOtherKg", "Autres déchets kg"],
  ];
  return (
    <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
      <p className="cmm-text-caption font-semibold uppercase tracking-wide text-emerald-800">
        Correction des champs du formulaire
      </p>
      <p className="mt-1 cmm-text-caption text-emerald-900/75">
        Les valeurs ci-dessous viennent de la déclaration sélectionnée. Elles sont enregistrées avec le statut lors de la confirmation.
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <CmmField label="Auteur"><CmmInput value={draft.actorName} onChange={(event) => updateActionDraft(workflow, "actorName", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Association"><CmmInput value={draft.associationName} onChange={(event) => updateActionDraft(workflow, "associationName", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Date"><CmmInput type="date" value={draft.actionDate} onChange={(event) => updateActionDraft(workflow, "actionDate", event.target.value)} className="font-normal" /></CmmField>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <CmmField className="md:col-span-3" label="Lieu affiché"><CmmInput value={draft.locationLabel} onChange={(event) => updateActionDraft(workflow, "locationLabel", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Départ"><CmmInput value={draft.departureLocationLabel} onChange={(event) => updateActionDraft(workflow, "departureLocationLabel", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Arrivée"><CmmInput value={draft.arrivalLocationLabel} onChange={(event) => updateActionDraft(workflow, "arrivalLocationLabel", event.target.value)} className="font-normal" /></CmmField>
        <div className="flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 cmm-text-caption font-semibold text-emerald-950">
          Réglage appliqué
          <span className="inline-flex w-fit rounded-full bg-white px-2.5 py-1 cmm-text-caption font-black uppercase tracking-[0.14em] text-emerald-700">Souple</span>
        </div>
      </div>
      <CmmField className="mt-3" label="Précisions de localisation"><CmmInput value={draft.routeAdjustmentMessage} onChange={(event) => updateActionDraft(workflow, "routeAdjustmentMessage", event.target.value)} className="font-normal" /></CmmField>
      <div className="mt-3 grid gap-3 md:grid-cols-4">
        {numericFields.map(([key, label]) => (
          <CmmField key={key} label={label}>
            <CmmInput inputMode="decimal" value={draft[key] as string} onChange={(event) => updateActionDraft(workflow, key, event.target.value as never)} className="font-normal" />
          </CmmField>
        ))}
        <CmmField label="Méthode de mesure">
          <CmmSelect value={draft.wasteMeasurementMethod} onChange={(event) => updateActionDraft(workflow, "wasteMeasurementMethod", event.target.value as ActionModerationEditDraft["wasteMeasurementMethod"])}>
            <option value="">Non renseignée</option><option value="balance_suspendue">Balance suspendue</option><option value="balance_au_sol">Balance au sol</option><option value="estimation_visuelle">Estimation visuelle</option><option value="autre">Autre</option><option value="inconnue">Inconnue</option>
          </CmmSelect>
        </CmmField>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <CmmField label="Objets insolites"><CmmInput value={draft.wasteUnusualObjects} onChange={(event) => updateActionDraft(workflow, "wasteUnusualObjects", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Filière ou point spécialisé"><CmmInput value={draft.wasteSpecialHandlingWaste} onChange={(event) => updateActionDraft(workflow, "wasteSpecialHandlingWaste", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Type de lieu"><CmmInput value={draft.placeType} onChange={(event) => updateActionDraft(workflow, "placeType", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Mode"><CmmSelect value={draft.submissionMode} onChange={(event) => updateActionDraft(workflow, "submissionMode", event.target.value as ActionModerationEditDraft["submissionMode"])}><option value="quick">Rapide</option><option value="complete">Complet</option></CmmSelect></CmmField>
      </div>
      <CmmField className="mt-3" label="Notes"><CmmTextarea rows={3} value={draft.notes} onChange={(event) => updateActionDraft(workflow, "notes", event.target.value)} className="font-normal" /></CmmField>
      <CmmField className="mt-3" label="Localisation JSON"><CmmTextarea rows={4} value={draft.manualDrawingJson} onChange={(event) => updateActionDraft(workflow, "manualDrawingJson", event.target.value)} className="font-mono font-normal" /></CmmField>
    </div>
  );
}

function CleanPlaceDraftFields({ workflow }: StepConfirmProps) {
  const draft = workflow.cleanPlaceEditDraft;
  if (workflow.moderationEntityType !== "clean_place" || !draft) return null;
  return (
    <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
      <p className="cmm-text-caption font-semibold uppercase tracking-wide text-emerald-800">Correction du signalement</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <CmmField label="Lieu"><CmmInput value={draft.label} onChange={(event) => updateCleanPlaceDraft(workflow, "label", event.target.value)} className="font-normal" /></CmmField>
        <CmmField label="Type"><CmmSelect value={draft.spotType} onChange={(event) => updateCleanPlaceDraft(workflow, "spotType", event.target.value as "spot" | "clean_place")}><option value="spot">Spot</option><option value="clean_place">Lieu propre</option></CmmSelect></CmmField>
        <CmmField label="Latitude"><CmmInput inputMode="decimal" value={draft.latitude} onChange={(event) => updateCleanPlaceDraft(workflow, "latitude", event.target.value)} /></CmmField>
        <CmmField label="Longitude"><CmmInput inputMode="decimal" value={draft.longitude} onChange={(event) => updateCleanPlaceDraft(workflow, "longitude", event.target.value)} /></CmmField>
      </div>
      <CmmField className="mt-3" label="Notes"><CmmTextarea rows={3} value={draft.notes} onChange={(event) => updateCleanPlaceDraft(workflow, "notes", event.target.value)} className="font-normal" /></CmmField>
    </div>
  );
}

function ModerationConfirmationPanel({ workflow, fr }: StepConfirmProps & { fr: boolean }) {
  const canConfirm = workflow.moderationConfirmed && workflow.moderationConfirmationText.trim().toUpperCase() === "CONFIRMER MODERATION";
  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
      <p className="cmm-text-caption font-semibold uppercase tracking-wide cmm-text-muted">Moderation: confirmation</p>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <CmmField label="Type de record"><CmmSelect value={workflow.moderationEntityType} onChange={(event) => workflow.setModerationEntityType(event.target.value as ModerationEntityType)}><option value="action">Action</option><option value="clean_place">Signalement Trash Spotter</option></CmmSelect></CmmField>
        <CmmField className="md:col-span-2" label="ID du record"><CmmInput value={workflow.moderationId} onChange={(event) => workflow.setModerationId(event.target.value)} placeholder="UUID/ID" className="font-mono cmm-text-caption" /></CmmField>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {workflow.moderationEntityType === "action" ? <CmmField label="Statut action"><CmmSelect value={workflow.actionStatus} onChange={(event) => workflow.setActionStatus(event.target.value as ModerationActionStatus)}><option value="pending">pending</option><option value="approved">approved</option><option value="rejected">rejected</option></CmmSelect></CmmField> : <CmmField label="Statut du signalement"><CmmSelect value={workflow.cleanPlaceStatus} onChange={(event) => workflow.setCleanPlaceStatus(event.target.value as ModerationCleanPlaceStatus)}><option value="new">new</option><option value="validated">validated</option><option value="cleaned">cleaned</option></CmmSelect></CmmField>}
        <div className="flex items-end"><CmmButton onClick={() => { void workflow.onModerateEntity().catch(() => undefined); }} disabled={!canConfirm} loading={workflow.moderationState === "pending"} tone="destructive">{workflow.moderationState === "pending" ? "Application..." : "Confirmer moderation"}</CmmButton></div>
      </div>
      {workflow.selectedRecordType === "spot" || workflow.selectedRecordType === "clean_place" ? <div className="mt-4"><SignalementMediaProofs signalementId={workflow.moderationId} variant="panel" /></div> : null}
      {workflow.moderationEntityType === "action" ? <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"><p className="cmm-text-caption font-semibold uppercase tracking-wide cmm-text-muted">Compte auteur</p><p className="mt-1 break-all font-mono cmm-text-small cmm-text-secondary">{workflow.selectedActionCreatorId?.trim() || "Non renseigné depuis la sélection"}</p></div> : null}
      <ActionDraftFields workflow={workflow} />
      <CleanPlaceDraftFields workflow={workflow} />
      <label className="mt-3 flex items-center gap-2 cmm-text-caption cmm-text-secondary"><input type="checkbox" checked={workflow.moderationConfirmed} onChange={(event) => workflow.setModerationConfirmed(event.target.checked)} className="h-4 w-4 rounded border-slate-300" />Je confirme la moderation de cette entite.</label>
      <CmmField className="mt-3" label="Phrase de confirmation"><CmmInput value={workflow.moderationConfirmationText} onChange={(event) => workflow.setModerationConfirmationText(event.target.value)} placeholder="Taper: CONFIRMER MODERATION" className="cmm-text-small font-normal normal-case cmm-text-primary" /></CmmField>
      <CmmField className="mt-3" label="Visibilité modération" hint="Le masquage retire l'action de la carte, des listes publiques et des formulaires de groupe."><CmmSelect value={workflow.moderationVisibility} onChange={(event) => workflow.setModerationVisibility(event.target.value as ModerationVisibility)} className="cmm-text-small font-normal normal-case cmm-text-primary"><option value="unchanged">Ne pas changer</option><option value="visible">Restaurer la visibilité publique</option><option value="hidden">Masquer des surfaces publiques</option></CmmSelect></CmmField>
      <CmmField className="mt-3" label="Motif de modération" hint="Obligatoire pour un rejet ou une correction d'impact."><CmmTextarea rows={3} value={workflow.moderationReason} onChange={(event) => workflow.setModerationReason(event.target.value)} placeholder="Exemple: correction des données terrain après vérification" className="cmm-text-small font-normal normal-case cmm-text-primary" /></CmmField>
      {workflow.moderationResult ? <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-300 bg-white p-3 cmm-text-caption cmm-text-secondary">{workflow.moderationResult}</pre> : null}
      <ActionPollutionReferenceRecordsPanel fr={fr} />
    </div>
  );
}

export function StepConfirm({ workflow }: StepConfirmProps) {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <p className="cmm-text-caption font-semibold uppercase tracking-wide cmm-text-muted">{fr ? "Étape 3 - Confirmer" : "Step 3 - Confirm"}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <CmmButton onClick={() => { void workflow.onDownloadCsv().catch(() => undefined); }} tone="primary" loading={workflow.csvState === "pending"}>{workflow.csvState === "pending" ? fr ? "Préparation CSV..." : "Preparing CSV..." : fr ? "Confirmer export CSV" : "Confirm CSV export"}</CmmButton>
        <CmmButton onClick={() => { void workflow.onDownloadJson().catch(() => undefined); }} tone="secondary" loading={workflow.jsonState === "pending"}>{workflow.jsonState === "pending" ? fr ? "Préparation JSON..." : "Preparing JSON..." : fr ? "Confirmer export JSON" : "Confirm JSON export"}</CmmButton>
      </div>
      <ImportConfirmationPanel workflow={workflow} fr={fr} />
      <ModerationConfirmationPanel workflow={workflow} fr={fr} />
    </div>
  );
}
