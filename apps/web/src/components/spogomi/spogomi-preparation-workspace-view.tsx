"use client";

import type { ComponentType, Dispatch, SetStateAction } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { PageHeader } from "@/components/ui/page-header";
import { spogomiDivisionTypesForMode, type SpogomiRosterPreview } from "@/lib/spogomi/types";
import type { SpogomiTeamCompositionPreview } from "@/lib/spogomi/preparation-service";
import type { DivisionRegulationInput } from "@/lib/spogomi/division-regulation-service";
import { SpogomiTeamAccessLinks } from "./spogomi-team-access-links";
import { SpogomiResultReviewPanel } from "./spogomi-result-review-panel";
import { SpogomiReviewerManagement } from "./spogomi-reviewer-management";
import { SpogomiConsolidationPanel } from "./spogomi-consolidation-panel";
import { SpogomiVolunteerAttestationPanel } from "./spogomi-volunteer-attestation-panel";
import { SpogomiIdentityAssistancePanel } from "./spogomi-identity-assistance-panel";
import { SpogomiTeamJoinRequestsPanel } from "./spogomi-team-join-requests-panel";
import { SpogomiAdmissionRequestsPanel } from "./spogomi-admission-requests-panel";
import { SpogomiAttendancePanel } from "./spogomi-attendance-panel";
import { SpogomiDayReadinessChecklist } from "./spogomi-day-readiness-checklist";
import { SpogomiDivisionRegulationSettings } from "./spogomi-division-regulation-settings";
import {
  ROSTER_MAPPING_FIELDS,
  type SpogomiPreparationWorkspaceSection,
  type WorkspaceData,
} from "./spogomi-preparation-workspace-contract";
import { isSpogomiCachanDemoEvent } from "@/lib/spogomi/demo-scenario";
import { SpogomiSyntheticDemoNotice } from "./spogomi-synthetic-demo-notice";
import { SpogomiRegistrationReadinessCard } from "./spogomi-registration-readiness-card";
import type { SpogomiRegistrationReadiness } from "@/lib/spogomi/registration-readiness";
import { SpogomiManualTeamEditor } from "./spogomi-manual-team-editor";
import type { SpogomiCompositionDraft } from "./spogomi-composition-draft";
import { SpogomiRouteEditor } from "./spogomi-route-editor";

type ImportSummary = { created: number; unchanged: number; changed: number; conflicts: number; excluded: number };
type Props = {
  eventId: string;
  section: SpogomiPreparationWorkspaceSection;
  showHeader: boolean;
  showAdminTeamJoinRequests: boolean;
  data: WorkspaceData;
  activeDivisionId: string | null;
  activeDivisionType: "casual" | "world_cup";
  activeDivision: WorkspaceData["divisions"][number] | null;
  divisionLabel: string;
  busy: boolean;
  message: string | null;
  error: string | null;
  canRetryRefresh: boolean;
  retryWorkspaceRefresh: () => Promise<boolean>;
  compositionEditable: boolean;
  compositionLocked: boolean;
  publicTeamNameTemplate: string;
  compositionArbitrationMessage: string;
  compositionEligibilityWarning: string;
  compositionRevision: () => { expectedRevision: number };
  teamEditorLabels: { edit: string; save: string; cancel: string };
  teamNameInput: ComponentType<{ value: string; disabled: boolean; onChange: (value: string) => void; label: string }>;
  assignedCount: number;
  preview: SpogomiRosterPreview | null;
  rosterFile: File | null;
  acceptedRowNumbers: number[];
  mappingSelection: Record<string, string>;
  sheetSelection: string;
  headerRowSelection: number | undefined;
  rosterPage: number;
  validRosterRows: SpogomiRosterPreview["rows"];
  visibleRosterRows: SpogomiRosterPreview["rows"];
  rosterPageCount: number;
  selectedImportSummary: ImportSummary;
  teamPreview: SpogomiTeamCompositionPreview | null;
  teamPreviewError: string | null;
  identityCodes: Record<string, string>;
  action: (url: string, init?: RequestInit, expectedDivisionId?: string | null) => Promise<Record<string, unknown> | null>;
  saveDivisionRegulation: (input: DivisionRegulationInput) => Promise<WorkspaceData | null>;
  onDivisionChange: (value: string) => void;
  navigateChecklist: (href: string, divisionId?: string) => void;
  clearTeamPreview: () => void;
  setAcceptedRowNumbers: Dispatch<SetStateAction<number[]>>;
  setMappingSelection: Dispatch<SetStateAction<Record<string, string>>>;
  setSheetSelection: (value: string) => void;
  setRosterPage: Dispatch<SetStateAction<number>>;
  previewRoster: (file: File, options?: { mapping?: Record<string, string>; sheetName?: string; headerRow?: number; allowIncompatibleMapping?: boolean }) => Promise<void>;
  confirmRoster: () => Promise<void>;
  toggleAcceptedRow: (rowNumber: number) => void;
  previewTeams: () => Promise<void>;
  movePreviewParticipant: (participantId: string, teamNumber: number | null) => void;
  confirmTeams: () => Promise<void>;
  issueIdentityCode: (participantId: string) => Promise<void>;
  draft: SpogomiCompositionDraft;
  draftStatus: "unchanged" | "modified" | "saving" | "saved" | "error" | "conflict";
  saveCompositionDraft: () => Promise<boolean>;
  cancelCompositionDraft: () => void;
  createTeamDraft: (publicName: string) => void;
  createPlaceDraft: (privateLabel: string) => void;
  renameTeamDraft: (teamId: string, publicName: string) => void;
  changePrivateLabelDraft: (participantId: string, privateLabel: string) => void;
  assignParticipantDraft: (participantId: string, teamId: string | null) => void;
};

function WorkspaceHeader({ data, activeDivision, divisionLabel, showHeader, onDivisionChange, clearTeamPreview }: Pick<Props, "data" | "activeDivision" | "divisionLabel" | "showHeader" | "onDivisionChange" | "clearTeamPreview">) {
  return <>{showHeader ? <PageHeader tone="stone" title={data.event.name} subtitle={`${data.event.location_label} · ${divisionLabel} · ${data.event.public_visibility === "published" ? "publication publique" : "brouillon privé"}`} /> : null}{data.event.mode === "mixed" && data.divisions.length === spogomiDivisionTypesForMode(data.event.mode).length ? <div className="flex flex-wrap gap-2" role="tablist" aria-label="Formats SPOGOMI">{data.divisions.map((division) => <button key={division.id} type="button" role="tab" aria-selected={division.id === activeDivision?.id} className={`min-h-11 rounded-xl px-4 py-2 text-sm font-black transition ${division.id === activeDivision?.id ? "bg-emerald-700 text-white" : "border border-slate-300 bg-white text-slate-800"}`} onClick={() => { clearTeamPreview(); onDivisionChange(division.id); }}>{division.division_type === "world_cup" ? "World Cup" : "Casual"}</button>)}</div> : null}</>;
}

function DemoScenarioStatusCard({ data, activeDivision, divisionLabel }: Pick<Props, "data" | "activeDivision" | "divisionLabel">) {
  if (!isSpogomiCachanDemoEvent(data.event)) return null;
  const divisionId = activeDivision?.id ?? null;
  const divisionCategories = data.categoryRules.filter((rule) => !divisionId || rule.division_id === divisionId);
  const divisionTeams = data.teams.filter((team) => !divisionId || team.division_id === divisionId);
  const divisionParticipants = data.participants.filter((participant) => !divisionId || participant.division_id === divisionId);
  const unassignedParticipants = divisionParticipants.filter((participant) => !participant.team_id).length;
  const ineligibleParticipants = divisionParticipants.filter((participant) => participant.composition_eligible === false).length;
  const compositionLocked = divisionTeams.length > 0
    && divisionTeams.every((team) => ["locked", "verified"].includes(team.composition_state))
    && divisionParticipants.length > 0
    && unassignedParticipants === 0
    && ineligibleParticipants === 0;
  const preparationStatus = compositionLocked
    ? "composition verrouillée — préparation constatée"
    : divisionTeams.length || divisionParticipants.length
      ? `composition partielle — préparation non établie${unassignedParticipants ? ` (${unassignedParticipants} place(s) non affectée(s))` : ""}`
      : "aucune composition persistée — préparation non établie";
  const regulationStatus = activeDivision?.regulation_status === "complete"
    ? "configuration persistée complète — certification à vérifier par la clôture"
    : "configuration incomplète — certification non établie";
  const resultStatus = data.event.public_results_visibility === "certified"
    ? "politique : certifiés uniquement — aucune certification constatée ici"
    : data.event.public_results_visibility === "provisional"
      ? "politique : provisoires autorisés — certification non établie"
      : "politique : résultats masqués — certification non établie";
  const publicationStatus = data.event.public_visibility === "published"
    ? "configuration : édition publiée"
    : "configuration : édition privée — aucun blocage métier déduit";
  return <SpogomiSyntheticDemoNotice><div className="space-y-3"><p className="font-bold">Format sélectionné : {divisionLabel}. Les deux formats sont traités indépendamment par le cockpit.</p><dl className="grid gap-2 sm:grid-cols-2"><div><dt className="font-bold">Catégories</dt><dd>{divisionCategories.length ? `${divisionCategories.length} catégorie(s) persistée(s)` : "configuration non renseignée"}</dd></div><div><dt className="font-bold">Équipes et saisies</dt><dd>{divisionTeams.length ? `${divisionTeams.length} équipe(s), ${divisionParticipants.length} place(s)` : "aucune équipe persistée"}</dd></div><div><dt className="font-bold">Préparation constatée</dt><dd>{preparationStatus}</dd></div><div><dt className="font-bold">Règlement configuré</dt><dd>{regulationStatus}</dd></div><div><dt className="font-bold">Politique de résultats</dt><dd>{resultStatus}</dd></div><div><dt className="font-bold">Visibilité</dt><dd>{publicationStatus}</dd></div></dl><p>Les décisions de clôture, soumissions certifiées, classements et blocages métier sont établis par les contrats serveur correspondants ; cette carte n’en déduit aucun depuis une simple politique de visibilité.</p></div></SpogomiSyntheticDemoNotice>;
}

function SettingsSection({ data, eventId, section, busy, showAdminTeamJoinRequests, action, activeDivision, saveDivisionRegulation, compositionRevision, navigateChecklist }: Pick<Props, "data" | "eventId" | "section" | "busy" | "showAdminTeamJoinRequests" | "action" | "activeDivision" | "saveDivisionRegulation" | "compositionRevision" | "navigateChecklist">) {
  const registrationReadiness: SpogomiRegistrationReadiness = data.registrationReadiness ?? {
    eventId,
    ready: false,
    policy: {},
    editionItems: [{ id: "registration_readiness", label: "Checklist de préparation", status: "incomplete", required: true, href: "#spogomi-registration-readiness" }],
    divisions: data.divisions.map((division) => ({ divisionId: division.id, divisionType: division.division_type, ready: false, items: [{ id: "division_readiness", label: "Préparation du format", status: "incomplete", required: true, href: "#spogomi-regulation-" + division.id }] })),
  };
  return <>
    <div hidden={section !== "settings"}><SpogomiRegistrationReadinessCard key={data.event.composition_revision ?? "initial"} eventId={eventId} state={data.event.state} publicVisibility={data.event.public_visibility} readiness={registrationReadiness} busy={busy} action={action} navigateChecklist={navigateChecklist} /></div>
    <div hidden={section !== "settings"}><CmmCard tone="slate" variant="glass" className="space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-black text-slate-900">Publication publique</h2><p className="text-sm text-slate-600">URL stable : {data.event.event_slug ? `/spogomi/${data.event.event_slug}` : "en attente"}. La publication n’expose jamais le roster.</p></div><CmmButton type="button" tone={data.event.public_visibility === "published" ? "secondary" : "primary"} disabled={busy || !data.event.event_slug} onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ action(`/api/spogomi/events/${eventId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ publicVisibility: data.event.public_visibility === "published" ? "private" : "published" }) }).catch(() => undefined); }}>{data.event.public_visibility === "published" ? "Rendre privé" : "Publier l’événement"}</CmmButton></div></CmmCard></div>
    <div hidden={section !== "settings"}><CmmCard tone="slate" variant="glass" className="space-y-4 p-5"><SpogomiIdentityAssistancePanel eventId={eventId} participants={data.participants} /></CmmCard></div>
    {showAdminTeamJoinRequests ? <div hidden={section !== "settings"}><CmmCard tone="slate" variant="glass" className="space-y-4 p-5"><SpogomiTeamJoinRequestsPanel eventId={eventId} participants={data.participants} teams={data.teams} /></CmmCard></div> : null}
    {showAdminTeamJoinRequests ? <div hidden={section !== "settings"}><CmmCard tone="slate" variant="glass" className="space-y-4 p-5"><SpogomiAdmissionRequestsPanel eventId={eventId} /></CmmCard></div> : null}
    <div id={"spogomi-regulation-" + (activeDivision?.id ?? "none")} hidden={section !== "settings"}><SpogomiDivisionRegulationSettings key={activeDivision?.id ?? "no-division"} activeDivision={activeDivision} categories={data.categoryRules} mappings={data.environmentMappings ?? []} expectedRevision={compositionRevision().expectedRevision} busy={busy} onSave={saveDivisionRegulation} /></div>
    <div hidden={section !== "settings"}><CmmCard tone="slate" variant="muted" className="space-y-3 p-5"><div><h2 className="font-black text-slate-900">Règlement</h2><p className="text-sm text-slate-600">Versions et sources actuellement enregistrées pour les divisions de cette édition.</p></div>{data.divisions.length ? <div className="grid gap-3 sm:grid-cols-2">{data.divisions.map((division) => <div key={division.id} className="rounded-xl border border-black/10 bg-white/75 p-3 text-sm"><p className="font-bold">{division.division_type === "world_cup" ? "World Cup" : "Casual"}</p><p className="mt-1 text-slate-700">Statut : {division.regulation_status ?? "non renseigné"}</p><p className="text-slate-700">Version : {division.regulation_version ?? "non renseignée"}</p>{division.regulation_source_reference ? <p className="text-slate-700">Source : {division.regulation_source_reference}</p> : null}</div>)}</div> : <p className="text-sm text-slate-700">Aucun format réglementaire distinct n’est exposé par cette édition historique.</p>}</CmmCard></div>
  </>;
}

function OperationsSection({ data, eventId, section, activeDivisionId, busy, action }: Pick<Props, "data" | "eventId" | "section" | "activeDivisionId" | "busy" | "action">) {
  return <><div hidden={section !== "attendance"} className="space-y-4"><SpogomiDayReadinessChecklist data={{ event: data.event, divisions: data.divisions, participants: data.participants, teams: data.teams, route: data.route, categoryRules: data.categoryRules, eventAccess: data.eventAccess }} /><SpogomiAttendancePanel eventId={eventId} divisionId={activeDivisionId} /></div><div hidden={section !== "results"}><CmmCard tone="slate" variant="glass" className="space-y-3 p-5"><div><h2 className="font-black text-slate-900">Publication des résultats</h2><p className="text-sm text-slate-600">Les résultats non certifiés restent masqués sauf choix explicite « provisoire ». Le classement certifié exige les règles complètes et les décisions officielles.</p></div><div className="flex flex-wrap items-center gap-3"><select aria-label="Visibilité publique des résultats" className="min-h-11 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm font-bold text-slate-900 sm:max-w-md" value={data.event.public_results_visibility} disabled={busy || data.event.public_visibility !== "published"} onChange={(event) => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ action(`/api/spogomi/events/${eventId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ publicResultsVisibility: event.target.value }) }).catch(() => undefined); }}><option value="hidden">Masqués</option><option value="provisional">Provisoires autorisés</option><option value="certified">Certifiés uniquement</option></select><CmmButton type="button" tone="important" disabled={busy || data.event.state !== "certified"} onClick={() => void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ action(`/api/spogomi/events/${eventId}/rankings`, { method: "POST" }).catch(() => undefined)}>Publier les classements officiels</CmmButton></div></CmmCard><CmmCard tone="slate" variant="glass" className="flex flex-wrap items-center justify-between gap-3 p-5"><div><h2 className="font-black text-slate-900">Export organisateur</h2><p className="text-sm text-slate-600">Classeur XLSX réel avec synthèse, équipes, catégories et traçabilité. Les mesures brutes non certifiées sont exclues du contenu exporté.</p></div><a href={`/api/spogomi/events/${eventId}/export.xlsx`} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-black/10 bg-white px-4 py-2 text-sm font-black text-slate-900 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">Télécharger le XLSX</a></CmmCard></div></>;
}

function RosterImportSection({ section, activeDivisionId, busy, preview, rosterFile, acceptedRowNumbers, mappingSelection, sheetSelection, headerRowSelection, rosterPage, validRosterRows, visibleRosterRows, rosterPageCount, selectedImportSummary, setAcceptedRowNumbers, setMappingSelection, setSheetSelection, setRosterPage, previewRoster, confirmRoster, toggleAcceptedRow }: Pick<Props, "section" | "activeDivisionId" | "busy" | "preview" | "rosterFile" | "acceptedRowNumbers" | "mappingSelection" | "sheetSelection" | "headerRowSelection" | "rosterPage" | "validRosterRows" | "visibleRosterRows" | "rosterPageCount" | "selectedImportSummary" | "setAcceptedRowNumbers" | "setMappingSelection" | "setSheetSelection" | "setRosterPage" | "previewRoster" | "confirmRoster" | "toggleAcceptedRow">) {
  if (section !== "teams") return null;
  return <CmmCard tone="amber" variant="glass" className="space-y-4 p-5"><h2 className="cmm-text-h3">Roster privé</h2><p className="cmm-text-small">CSV, TSV, XLSX, XLS ou ODS. Le fichier brut n’est pas conservé par défaut ; la confirmation reparcourt le fichier original côté serveur.</p><input key={activeDivisionId ?? "none"} type="file" accept=".csv,.tsv,.xlsx,.xls,.ods" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ previewRoster(file).catch(() => undefined); }} />{preview ? <div className="space-y-3 rounded-xl bg-white/75 p-4"><p className="cmm-text-small">{preview.rows.length} lignes lues ({preview.rowsRead} données) · format {preview.format.toUpperCase()} · encodage {preview.encoding} · feuille {preview.sheetName ?? "—"} · en-tête ligne {preview.headerRow || "—"}</p><p className="cmm-text-small">{preview.unknownHeaders.length} colonnes inconnues · {preview.errors.length} anomalies · {acceptedRowNumbers.length}/{validRosterRows.length} ligne(s) admissible(s) sélectionnée(s)</p><p className="text-sm text-slate-700">Effet sélectionné : {selectedImportSummary.created} création(s), {selectedImportSummary.unchanged} inchangée(s), {selectedImportSummary.changed} changement(s), {selectedImportSummary.conflicts} conflit(s), {selectedImportSummary.excluded} exclusion(s).</p>{preview.sourceSystem === "cachan_ticketing" ? <p className="text-sm text-slate-700">Billetterie : {preview.cancelledRowNumbers.length} annulation(s) signalée(s) sans révocation automatique · {(preview.changedRowNumbers ?? []).length} changement(s) détecté(s) depuis l’import précédent · {(preview.conflictRowNumbers ?? []).length} conflit(s) nécessitant une résolution explicite.</p> : null}{preview.sheetCandidates.length > 1 ? <label className="block text-sm font-bold">Feuille<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={sheetSelection} onChange={(event) => { setSheetSelection(event.target.value); if (rosterFile) void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ previewRoster(rosterFile, { mapping: mappingSelection, sheetName: event.target.value, allowIncompatibleMapping: true }).catch(() => undefined); }}><option value="">Choisir une feuille</option>{preview.sheetCandidates.map((candidate) => <option key={candidate.name} value={candidate.name}>{candidate.name} · {candidate.recognizedFieldCount} colonne(s) reconnue(s)</option>)}</select></label> : null}<div className="space-y-2">{ROSTER_MAPPING_FIELDS.map(([field, label]) => { const diagnostic = preview.columnDiagnostics.find((item) => item.field === field); return <label key={field} className="block text-sm font-bold">{label} · {diagnostic?.status === "ambiguous" ? "ambiguë" : diagnostic?.status === "recognized" ? "reconnue" : "à associer"}<select className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2" value={mappingSelection[field] ?? ""} onChange={(event) => { const next = { ...mappingSelection }; if (event.target.value) next[field] = event.target.value; else delete next[field]; setMappingSelection(next); if (rosterFile) void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ previewRoster(rosterFile, { mapping: next, sheetName: sheetSelection || undefined, headerRow: headerRowSelection }).catch(() => undefined); }}><option value="">Aucune</option>{preview.headers.map((header) => <option key={header} value={header}>{header}</option>)}</select></label>; })}</div>{preview.errors.length ? <div className="max-h-32 overflow-auto rounded-lg bg-amber-50 p-2 text-xs">{preview.errors.slice(0, 12).map((item, index) => <p key={`${item.rowNumber}-${item.code}-${index}`}>Ligne {item.rowNumber} · {item.code} · {item.message}</p>)}</div> : null}<div className="space-y-2 text-sm"><div className="flex flex-wrap gap-2"><CmmButton type="button" size="sm" tone="secondary" disabled={busy || !validRosterRows.length} onClick={() => setAcceptedRowNumbers(validRosterRows.map((row) => row.rowNumber))}>Sélectionner toutes les lignes admissibles</CmmButton><CmmButton type="button" size="sm" tone="secondary" disabled={busy || !acceptedRowNumbers.length} onClick={() => setAcceptedRowNumbers([])}>Tout désélectionner</CmmButton></div><div className="max-h-64 space-y-1 overflow-auto">{visibleRosterRows.map((row) => <label key={row.rowNumber} className="flex items-center gap-2"><input type="checkbox" checked={acceptedRowNumbers.includes(row.rowNumber)} onChange={() => toggleAcceptedRow(row.rowNumber)} /><span>{row.rowNumber} — {row.name ?? "Place à identifier"}{row.externalReference ? ` · ${row.externalReference}` : ""}{row.groupPreference ? ` · ${row.groupPreference}` : ""}</span></label>)}</div><div className="flex items-center justify-between gap-2"><CmmButton type="button" size="sm" tone="secondary" disabled={busy || rosterPage === 0} onClick={() => setRosterPage((page) => Math.max(0, page - 1))}>Page précédente</CmmButton><span>Page {Math.min(rosterPage + 1, rosterPageCount)} / {rosterPageCount}</span><CmmButton type="button" size="sm" tone="secondary" disabled={busy || rosterPage + 1 >= rosterPageCount} onClick={() => setRosterPage((page) => Math.min(rosterPageCount - 1, page + 1))}>Page suivante</CmmButton></div></div><CmmButton type="button" tone="primary" disabled={busy || !acceptedRowNumbers.length || preview.requiresExplicitSelection || !rosterFile} onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ confirmRoster().catch(() => undefined); }}>Confirmer la sélection</CmmButton></div> : null}</CmmCard>;
}

function RouteSection({ data, eventId, section, busy, action, activeDivisionId, divisionLabel }: Pick<Props, "data" | "eventId" | "section" | "busy" | "action" | "activeDivisionId" | "divisionLabel">) {
  return <div id="spogomi-route" hidden={section !== "settings"}><SpogomiRouteEditor eventId={eventId} actionId={data.event.action_id} activeDivisionId={activeDivisionId} divisionLabel={divisionLabel} eventState={data.event.state} expectedRevision={data.event.composition_revision ?? 0} route={data.route} busy={busy} action={action} /></div>;
}

function TeamPreview({ data, busy, teamPreview, teamPreviewError, movePreviewParticipant, confirmTeams, clearTeamPreview }: Pick<Props, "data" | "busy" | "teamPreview" | "teamPreviewError" | "movePreviewParticipant" | "confirmTeams" | "clearTeamPreview">) {
  if (!teamPreview) return null;
  const selector = (participantId: string, value: string) => <select aria-label={`Affectation de la place ${participantId}`} className="rounded-lg border border-black/10 bg-white p-2" value={value} disabled={busy} onChange={(event) => movePreviewParticipant(participantId, event.target.value ? Number(event.target.value) : null)}><option value="">En attente</option>{teamPreview.formation.teams.map((option) => <option key={option.teamNumber} value={option.teamNumber}>Équipe {option.teamNumber}</option>)}</select>;
 return <div className="space-y-4 rounded-xl bg-white/75 p-4"><p className="text-sm font-bold">Aperçu explicable : {teamPreview.formation.teams.length} équipe(s), {teamPreview.formation.unassignedParticipantIds.length} place(s) en attente.</p>{teamPreview.explanation.map((line) => <p key={line} className="text-sm text-slate-700">{line}</p>)}{teamPreviewError ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{teamPreviewError}</p> : null}<div className="grid gap-3 md:grid-cols-2">{teamPreview.formation.teams.map((team) => <div key={team.draftKey} className="rounded-xl border border-black/10 bg-white p-3"><p className="font-bold">Équipe {team.teamNumber} · {team.participantIds.length} place(s)</p><div className="mt-2 space-y-2">{team.participantIds.map((participantId) => { const participant = data.participants.find((candidate) => candidate.id === participantId); return <label key={participantId} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1">{participant?.display_name ?? "Place à identifier"}{participant?.external_reference ? ` · ${participant.external_reference}` : ""}</span>{selector(participantId, String(team.teamNumber))}</label>; })}</div></div>)}</div><div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3"><p className="font-bold">Places à affecter · {teamPreview.formation.unassignedParticipantIds.length}</p>{teamPreview.formation.unassignedParticipantIds.length ? <div className="mt-2 space-y-2">{teamPreview.formation.unassignedParticipantIds.map((participantId) => { const participant = data.participants.find((candidate) => candidate.id === participantId); return <label key={participantId} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1">{participant?.display_name ?? "Place à identifier"}{participant?.external_reference ? ` · ${participant.external_reference}` : ""}</span>{selector(participantId, "")}</label>; })}</div> : <p className="mt-1 text-sm text-slate-700">Aucune place en attente.</p>}</div><div className="flex gap-2"><CmmButton type="button" tone="primary" disabled={busy || Boolean(teamPreviewError)} onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ confirmTeams().catch(() => undefined); }}>Confirmer cette proposition</CmmButton><CmmButton type="button" tone="secondary" disabled={busy} onClick={clearTeamPreview}>Annuler</CmmButton></div></div>;
}

function TeamsSection(props: Props) {
  const { data, eventId, section, activeDivisionId, activeDivisionType, divisionLabel, busy, compositionEditable, compositionLocked, compositionArbitrationMessage, compositionRevision, assignedCount, teamPreview, teamPreviewError, identityCodes, action, previewTeams, movePreviewParticipant, confirmTeams, clearTeamPreview, issueIdentityCode } = props;
  const editableParticipantCount = data.participants.filter((participant) => participant.registration_status === "registered").length;  const capacityDivision = props.activeDivision;
  const teamCapacityConfig = capacityDivision?.regulation_config?.teamCapacity;
  const worldCupTeamCapacity = typeof teamCapacityConfig === "object" && teamCapacityConfig !== null && typeof (teamCapacityConfig as Record<string, unknown>).maximumTeams === "number" ? (teamCapacityConfig as { maximumTeams: number }).maximumTeams : 35;
  const worldCupAtCapacity = activeDivisionType === "world_cup" && capacityDivision !== null && data.teams.filter((team) => team.division_id === capacityDivision.id).length >= worldCupTeamCapacity;
  const statusLabel = props.draftStatus === "modified" ? "Modifications non enregistrées" : props.draftStatus === "saving" ? "Enregistrement…" : props.draftStatus === "saved" ? "Modifications enregistrées" : props.draftStatus === "conflict" ? "Conflit : le brouillon est conservé" : props.draftStatus === "error" ? "Erreur : le brouillon est conservé" : "Aucune modification";
  return <><div hidden={section !== "teams"}><CmmCard tone="amber" variant="glass" className="space-y-4 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="cmm-text-h3">Former les équipes</h2><p className="cmm-text-small">{assignedCount}/{editableParticipantCount} places affectées. Les échanges manuels restent locaux jusqu’à la sauvegarde explicite.</p><p role="status" className={`mt-1 text-sm font-bold ${props.draftStatus === "error" || props.draftStatus === "conflict" ? "text-red-800" : "text-emerald-800"}`}>{statusLabel}</p>{compositionLocked ? <p className="mt-1 text-sm font-bold text-amber-800">La composition est protégée par l’état courant de l’événement. {compositionArbitrationMessage}.</p> : null}</div><div className="flex flex-wrap gap-2"><CmmButton type="button" tone="secondary" disabled={busy || props.draftStatus === "saving" || props.draftStatus === "unchanged" || props.draftStatus === "saved"} onClick={props.cancelCompositionDraft}>Annuler les modifications</CmmButton><CmmButton type="button" tone="primary" disabled={busy || props.draftStatus === "saving" || props.draftStatus === "unchanged" || props.draftStatus === "saved"} onClick={() => { void props.saveCompositionDraft(); }}>Enregistrer les modifications</CmmButton><CmmButton type="button" tone="important" disabled={busy || !compositionEditable} onClick={() => { void previewTeams().catch(() => undefined); }}>Prévisualiser ou régénérer</CmmButton><CmmButton type="button" tone="critical" disabled={busy || !compositionEditable} onClick={() => void action(`/api/spogomi/events/${eventId}/teams/lock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ divisionId: activeDivisionId, ...compositionRevision() }) }, activeDivisionId).catch(() => undefined)}>Verrouiller {activeDivisionId ? `le format ${divisionLabel}` : ""}</CmmButton></div></div><TeamPreview data={data} busy={busy} teamPreview={teamPreview} teamPreviewError={teamPreviewError} movePreviewParticipant={movePreviewParticipant} confirmTeams={confirmTeams} clearTeamPreview={clearTeamPreview} />{worldCupAtCapacity ? <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-950">La division World Cup a atteint sa capacité de {worldCupTeamCapacity} équipes. Vous pouvez rejoindre une équipe incomplète ou proposer votre candidature comme arbitre.{data.event.public_visibility === "published" && data.event.event_slug ? <> <a className="underline" href={`/spogomi/${encodeURIComponent(data.event.event_slug)}`}>Voir les équipes ouvertes</a> <a className="underline" href={`/spogomi/${encodeURIComponent(data.event.event_slug)}#spogomi-referee-application`}>Candidater comme arbitre</a></> : null}</p> : null}<SpogomiManualTeamEditor data={data} draft={props.draft} activeDivisionId={activeDivisionId} divisionType={activeDivisionType} busy={busy || props.draftStatus === "saving"} compositionEditable={compositionEditable} compositionEligibilityWarning={props.compositionEligibilityWarning} identityCodes={identityCodes} issueIdentityCode={issueIdentityCode} onCreateTeam={props.createTeamDraft} onCreatePlace={props.createPlaceDraft} onRenameTeam={props.renameTeamDraft} onChangePrivateLabel={props.changePrivateLabelDraft} onAssignParticipant={props.assignParticipantDraft} onAssignTeamReferee={(teamId, divisionId, refereeClerkId) => { void action(`/api/spogomi/events/${eventId}/team-referees`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ divisionId, teamId, refereeClerkId }) }, divisionId).catch(() => undefined); }} onRevokeTeamReferee={(teamId, divisionId) => { void action(`/api/spogomi/events/${eventId}/team-referees`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ divisionId, teamId }) }, divisionId).catch(() => undefined); }} /></CmmCard></div><div hidden={section !== "teams"}><CmmCard tone="amber" variant="glass" className="space-y-4 p-5"><SpogomiTeamAccessLinks eventId={eventId} teams={data.teams.filter((team) => !team.id.startsWith("local-team-"))} /></CmmCard></div></>;
}

export function SpogomiPreparationWorkspaceView(props: Props) {
  const { data, section, showHeader, showAdminTeamJoinRequests, activeDivisionId, activeDivision, divisionLabel, message, error, action } = props;
  return <main className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-orange-50 px-4 py-10"><div className="cmm-page-width space-y-6"><WorkspaceHeader data={data} activeDivision={activeDivision} divisionLabel={divisionLabel} showHeader={showHeader} onDivisionChange={props.onDivisionChange} clearTeamPreview={props.clearTeamPreview} /><DemoScenarioStatusCard data={data} activeDivision={activeDivision} divisionLabel={divisionLabel} /><SettingsSection data={data} eventId={props.eventId} section={section} busy={props.busy} showAdminTeamJoinRequests={showAdminTeamJoinRequests} action={action} activeDivision={activeDivision} saveDivisionRegulation={props.saveDivisionRegulation} compositionRevision={props.compositionRevision} navigateChecklist={props.navigateChecklist} /><OperationsSection data={data} eventId={props.eventId} section={section} activeDivisionId={activeDivisionId} busy={props.busy} action={action} />{message ? <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p> : null}{error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-800"><span>{error}</span>{props.canRetryRefresh ? <CmmButton type="button" size="sm" tone="secondary" disabled={props.busy} onClick={() => { void props.retryWorkspaceRefresh(); }}>Réessayer l’actualisation</CmmButton> : null}</div> : null}<div className="grid gap-6 lg:grid-cols-2"><RosterImportSection {...props} /><RouteSection data={data} eventId={props.eventId} section={section} busy={props.busy} action={action} activeDivisionId={activeDivisionId} divisionLabel={divisionLabel} /></div><TeamsSection {...props} /><div hidden={section !== "settings"}><CmmCard tone="slate" variant="glass" className="space-y-4 p-5"><SpogomiReviewerManagement eventId={props.eventId} /></CmmCard></div><div hidden={section !== "teams"}><CmmCard tone="emerald" variant="glass" className="space-y-4 p-5"><SpogomiVolunteerAttestationPanel eventId={props.eventId} divisionId={activeDivisionId} participants={data.participants} /></CmmCard></div><div hidden={section !== "arbitration"}><CmmCard tone="emerald" variant="glass" className="space-y-4 p-5"><SpogomiResultReviewPanel eventId={props.eventId} divisionId={activeDivisionId} /></CmmCard></div><div hidden={section !== "bilan"}><CmmCard tone="emerald" variant="glass" className="space-y-4 p-5"><SpogomiConsolidationPanel eventId={props.eventId} /></CmmCard></div></div></main>;
}
