"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { spogomiModeLabel, type SpogomiRosterPreview, type SpogomiTeamFormation } from "@/lib/spogomi/types";
import type { SpogomiTeamCompositionPreview } from "@/lib/spogomi/preparation-service";
import {
  ROSTER_PAGE_SIZE,
  SPOGOMI_COMPOSITION_ARBITRATION_MESSAGE,
  SPOGOMI_COMPOSITION_ELIGIBILITY_WARNING,
  SPOGOMI_PUBLIC_TEAM_NAME_TEMPLATE,
  SPOGOMI_TEAM_EDITOR_LABELS,
  type SpogomiPreparationWorkspaceSection,
  type WorkspaceData,
} from "./spogomi-preparation-workspace-contract";
import { SpogomiPreparationWorkspaceView } from "./spogomi-preparation-workspace-view";
import {
  countAssignedParticipants,
  getValidRosterRows,
  summarizeSelectedImport,
  validateTeamPreview,
} from "./spogomi-preparation-workspace.model";
import { fetchWorkspaceData, requestRosterPreview, requestTeamPreview, requestWorkspaceAction, WorkspaceActionError, type RosterPreviewOptions } from "./spogomi-preparation-workspace.network";
import type { DivisionRegulationInput } from "@/lib/spogomi/division-regulation-service";
import { applySpogomiCompositionDraft, createSpogomiCompositionDraft, isSpogomiCompositionDraftDirty, serializeSpogomiCompositionDraft, type SpogomiCompositionDraft } from "./spogomi-composition-draft";

type DivisionScopedPreview<T> = { divisionId: string; value: T };
type DivisionScopedWorkspaceData = { eventId: string; divisionId: string | null; value: WorkspaceData };
export type SpogomiCompositionDraftControls = { dirty: boolean; save: () => Promise<boolean>; cancel: () => void };

export {
  ROSTER_MAPPING_FIELDS,
  ROSTER_PAGE_SIZE,
  SPOGOMI_COMPOSITION_ARBITRATION_MESSAGE,
  SPOGOMI_COMPOSITION_ELIGIBILITY_WARNING,
  SPOGOMI_PUBLIC_TEAM_NAME_TEMPLATE,
  SPOGOMI_TEAM_EDITOR_LABELS,
} from "./spogomi-preparation-workspace-contract";
export type {
  SpogomiPreparationWorkspaceSection,
  WorkspaceData,
} from "./spogomi-preparation-workspace-contract";

export function SpogomiTeamNameInput({ value, disabled, onChange, label }: { value: string; disabled: boolean; onChange: (value: string) => void; label: string }) {
  return <input aria-label={label} className="mt-1 w-full rounded-lg border border-black/10 bg-white p-2 font-normal" maxLength={60} value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} />;
}

export function buildSpogomiCompositionRevision(data: WorkspaceData): { expectedRevision: number } {
  return { expectedRevision: data.event.composition_revision ?? 0 };
}

export function SpogomiPreparationWorkspace({ eventId, section = "teams", showHeader = true, showAdminTeamJoinRequests = false, onDraftStateChange }: { eventId: string; section?: SpogomiPreparationWorkspaceSection; showHeader?: boolean; showAdminTeamJoinRequests?: boolean; onDraftStateChange?: (controls: SpogomiCompositionDraftControls) => void }) {
  const [data, setData] = useState<DivisionScopedWorkspaceData | null>(null);
  const [activeDivisionId, setActiveDivisionId] = useState<string | null>(null);
  const [preview, setPreview] = useState<DivisionScopedPreview<SpogomiRosterPreview> | null>(null);
  const [teamPreview, setTeamPreview] = useState<DivisionScopedPreview<SpogomiTeamCompositionPreview> | null>(null);
  const [rosterFile, setRosterFile] = useState<File | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canRetryRefresh, setCanRetryRefresh] = useState(false);
  const [busy, setBusy] = useState(true);
  const [identityCodes, setIdentityCodes] = useState<Record<string, string>>({});
  const [acceptedRowNumbers, setAcceptedRowNumbers] = useState<number[]>([]);
  const [mappingSelection, setMappingSelection] = useState<Record<string, string>>({});
  const [sheetSelection, setSheetSelection] = useState("");
  const [headerRowSelection, setHeaderRowSelection] = useState<number | undefined>(undefined);
  const [rosterPage, setRosterPage] = useState(0);
  const [compositionDraft, setCompositionDraft] = useState<SpogomiCompositionDraft | null>(null);
  const [draftStatus, setDraftStatus] = useState<"unchanged" | "modified" | "saving" | "saved" | "error" | "conflict">("unchanged");
  const draftSequence = useRef(0);
  const draftControlsRef = useRef<Pick<SpogomiCompositionDraftControls, "save" | "cancel">>({ save: async () => false, cancel: () => undefined });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const pendingChecklistNavigation = useRef<{ anchor: string; divisionId?: string } | null>(null);
  const activeDivisionIdRef = useRef<string | null>(null);
  const hydratedInitialDivisionRef = useRef<{ eventId: string; divisionId: string } | null>(null);
  const requestSequence = useRef(0);
  const beginRequest = useCallback(() => ({ id: ++requestSequence.current }), []);
  const isCurrentRequest = useCallback((request: { id: number }) => request.id === requestSequence.current, []);
  const refresh = useCallback(async (request: { id: number }) => {
    const divisionId = activeDivisionIdRef.current;
    const nextData = await fetchWorkspaceData(eventId, divisionId);
    if (isCurrentRequest(request)) setData({ eventId, divisionId, value: nextData });
    return isCurrentRequest(request) ? nextData : null;
  }, [eventId, isCurrentRequest]);
  const runWorkspaceRequest = useCallback(async function runWorkspaceRequest<T, R>(request: { id: number }, operation: () => Promise<T>, onSuccess: (value: T) => Promise<R> | R, fallback: string, onFailure?: (reason: unknown) => void): Promise<R | null> {
    try {
      const value = await operation();
      if (!isCurrentRequest(request)) return null;
      return await onSuccess(value);
    } catch (reason) {
      if (isCurrentRequest(request)) {
        onFailure?.(reason);
        setError(reason instanceof Error ? reason.message : fallback);
      }
      return null;
    } finally {
      if (isCurrentRequest(request)) setBusy(false);
    }
  }, [isCurrentRequest]);
  useEffect(() => {
    activeDivisionIdRef.current = activeDivisionId;
    if (
      activeDivisionId &&
      hydratedInitialDivisionRef.current?.eventId === eventId &&
      hydratedInitialDivisionRef.current.divisionId === activeDivisionId
    ) {
      hydratedInitialDivisionRef.current = null;
      return;
    }
    hydratedInitialDivisionRef.current = null;
    const request = { id: ++requestSequence.current };
    void fetchWorkspaceData(eventId, activeDivisionId).then((nextData) => {
      if (!isCurrentRequest(request)) return;
      const resolvedDivisionId = activeDivisionId ?? nextData.divisions[0]?.id ?? null;
      setData({ eventId, divisionId: resolvedDivisionId, value: nextData });
      if (!activeDivisionId && nextData.divisions[0]?.id) {
        hydratedInitialDivisionRef.current = { eventId, divisionId: nextData.divisions[0].id };
        activeDivisionIdRef.current = nextData.divisions[0].id;
        setActiveDivisionId(nextData.divisions[0].id);
      }
    }).catch((reason) => {
      if (isCurrentRequest(request)) setError(reason instanceof Error ? reason.message : "Événement indisponible.");
    }).finally(() => {
      if (isCurrentRequest(request)) setBusy(false);
    });
    return () => {
      requestSequence.current += 1;
    };
  }, [activeDivisionId, eventId, isCurrentRequest, loadAttempt]);
  const currentData = data?.eventId === eventId && data.divisionId === activeDivisionId ? data.value : null;
  const activeDraft = currentData && activeDivisionId ? compositionDraft?.divisionId === activeDivisionId ? compositionDraft : createSpogomiCompositionDraft(currentData, activeDivisionId) : null;
  const draftDirty = Boolean(currentData && activeDraft && isSpogomiCompositionDraftDirty(currentData, activeDraft));
  const draftData = currentData && activeDraft ? applySpogomiCompositionDraft(currentData, activeDraft) : currentData;
  const compositionEditable = currentData ? ["draft", "registration_open"].includes(currentData.event.state) : false;
  const compositionLocked = !compositionEditable;
  const activeRosterPreview = preview?.divisionId === activeDivisionId ? preview.value : null;
  const activeTeamPreview = teamPreview?.divisionId === activeDivisionId ? teamPreview.value : null;
  const teamPreviewError = useMemo(() => validateTeamPreview(currentData, activeDivisionId, activeTeamPreview), [activeDivisionId, activeTeamPreview, currentData]);
  async function action(url: string, init?: RequestInit, expectedDivisionId?: string | null): Promise<Record<string, unknown> | null> {
    if (!currentData || (expectedDivisionId !== undefined && expectedDivisionId !== activeDivisionIdRef.current)) return null;
    const request = beginRequest();
    setBusy(true);
    setError(null);
    setMessage(null);
    return runWorkspaceRequest(request, () => requestWorkspaceAction(activeDivisionIdRef.current, url, init), async (body) => {
      try {
        await refresh(request);
        if (!isCurrentRequest(request)) return body;
        setCanRetryRefresh(false);
        setMessage("Opération enregistrée.");
      } catch (refreshError) {
        if (isCurrentRequest(request)) {
          setCanRetryRefresh(true);
          setError(
            refreshError instanceof Error
              ? refreshError.message
              : "Opération enregistrée, mais l’actualisation du parcours a échoué.",
          );
        }
      }
      return body;
    }, "Opération refusée.", (reason) => {
      if (reason instanceof WorkspaceActionError && reason.status === 409) {
        const refreshRequest = beginRequest();
        setBusy(true);
        void refresh(refreshRequest)
          .then(() => {
            if (isCurrentRequest(refreshRequest)) setCanRetryRefresh(false);
          })
          .catch((refreshError) => {
            if (isCurrentRequest(refreshRequest)) {
              setCanRetryRefresh(true);
              setError(refreshError instanceof Error ? refreshError.message : "Actualisation du parcours impossible.");
            }
          })
          .finally(() => {
            if (isCurrentRequest(refreshRequest)) setBusy(false);
          });
      }
    });
  }
  async function retryWorkspaceRefresh(): Promise<boolean> {
    const request = beginRequest();
    setBusy(true);
    setError(null);
    try {
      const nextData = await refresh(request);
      if (!nextData) return false;
      setCanRetryRefresh(false);
      return true;
    } catch (reason) {
      if (isCurrentRequest(request)) {
        setCanRetryRefresh(true);
        setError(reason instanceof Error ? reason.message : "Actualisation du parcours impossible.");
      }
      return false;
    } finally {
      if (isCurrentRequest(request)) setBusy(false);
    }
  }
  function updateDraft(mutator: (draft: SpogomiCompositionDraft) => SpogomiCompositionDraft) {
    if (!currentData || !activeDivisionId || !compositionEditable) return;
    setCompositionDraft((current) => mutator(current?.divisionId === activeDivisionId ? current : createSpogomiCompositionDraft(currentData, activeDivisionId)));
    setDraftStatus("modified");
    setError(null);
    setMessage(null);
  }
  function createTeamDraft(publicName: string) {
    updateDraft((draft) => {
      const clientKey = `local-team-${++draftSequence.current}`;
      const teamNumber = Math.max(0, ...draft.teams.map((team) => team.team_number)) + 1;
      return { ...draft, teams: [...draft.teams, { id: clientKey, clientKey, division_id: draft.divisionId, team_number: teamNumber, public_name: publicName.trim() || `Équipe ${teamNumber}`, composition_state: "draft" }] };
    });
  }
  function createPlaceDraft(privateLabel: string) {
    updateDraft((draft) => {
      const clientKey = `local-place-${++draftSequence.current}`;
      return { ...draft, participants: [...draft.participants, { id: clientKey, clientKey, division_id: draft.divisionId, display_name: privateLabel.trim(), registration_status: "registered", external_reference: null, group_preference: null, team_id: null, attendance_status: "unknown", account_link_status: "unlinked", source_system: "manual_roster", ticket_status: null, ticket_deleted: false, composition_eligible: true }] };
    });
  }
  function renameTeamDraft(teamId: string, publicName: string, leaderParticipantId?: string | null) { updateDraft((draft) => ({ ...draft, teams: draft.teams.map((team) => team.id === teamId ? { ...team, public_name: publicName.trim(), ...(leaderParticipantId !== undefined ? { leaderParticipantId } : {}) } : team) })); }
  function changePrivateLabelDraft(participantId: string, privateLabel: string) { updateDraft((draft) => ({ ...draft, participants: draft.participants.map((participant) => participant.id === participantId ? { ...participant, display_name: privateLabel.trim() } : participant) })); }
  function assignParticipantDraft(participantId: string, teamId: string | null) { updateDraft((draft) => ({ ...draft, participants: draft.participants.map((participant) => participant.id === participantId ? { ...participant, team_id: teamId } : participant), teams: draft.teams.map((team) => team.leaderParticipantId === participantId && team.id !== teamId ? { ...team, leaderParticipantId: null } : team) })); }
  const saveCompositionDraft = useCallback(async (): Promise<boolean> => {
    if (!currentData || !activeDraft || !draftDirty || draftStatus === "saving") return false;
    const divisionId = activeDraft.divisionId;
    const request = beginRequest();
    setDraftStatus("saving");
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await runWorkspaceRequest(request, () => requestWorkspaceAction(divisionId, `/api/spogomi/events/${eventId}/teams/draft`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(serializeSpogomiCompositionDraft(activeDraft)) }), async () => {
      setMessage("Modifications enregistrées.");
      await refresh(request);
      return isCurrentRequest(request);
    }, "Enregistrement impossible.", (reason) => {
      const text = reason instanceof Error ? reason.message : "";
      setDraftStatus(/conflit|changed|concurrent|entre-temps/i.test(text) ? "conflict" : "error");
    });
    if (result) { setCompositionDraft(null); setDraftStatus("saved"); return true; }
    return false;
  }, [activeDraft, beginRequest, currentData, draftDirty, draftStatus, eventId, isCurrentRequest, refresh, runWorkspaceRequest]);
  const cancelCompositionDraft = useCallback(() => { if (!draftDirty) return; setCompositionDraft(null); setDraftStatus("unchanged"); setMessage("Modifications annulées."); setError(null); }, [draftDirty]);
  useEffect(() => {
    draftControlsRef.current = { save: saveCompositionDraft, cancel: cancelCompositionDraft };
  }, [cancelCompositionDraft, saveCompositionDraft]);
  useEffect(() => {
    onDraftStateChange?.({ dirty: draftDirty, save: () => draftControlsRef.current.save(), cancel: () => draftControlsRef.current.cancel() });
  }, [draftDirty, onDraftStateChange]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const warn = (event: BeforeUnloadEvent) => { if (draftDirty) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draftDirty]);
  async function saveDivisionRegulation(input: DivisionRegulationInput): Promise<WorkspaceData | null> {
    if (!activeDivisionId || activeDivisionId !== activeDivisionIdRef.current) return null;
    const request = beginRequest();
    setBusy(true);
    setError(null);
    setMessage(null);
    return runWorkspaceRequest(request, () => requestWorkspaceAction(activeDivisionId, `/api/spogomi/events/${eventId}/divisions/${activeDivisionId}/regulation`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }), async () => {
      setMessage("Opération enregistrée.");
      return refresh(request);
    }, "Opération refusée.");
  }
  async function issueIdentityCode(participantId: string) {
    if (!currentData?.participants.some((participant) => participant.id === participantId && participant.division_id === activeDivisionIdRef.current)) return;
    const body = await action(`/api/spogomi/events/${eventId}/participants/${participantId}/identity-code`, { method: "POST" });
    const code = body?.code;
    if (typeof code === "string") setIdentityCodes((current) => ({ ...current, [participantId]: code }));
  }
  async function previewRoster(file: File, options?: RosterPreviewOptions) {
    const divisionId = activeDivisionIdRef.current;
    if (!divisionId) return;
    const request = beginRequest();
    setRosterFile(file);
    setBusy(true);
    setError(null);
    await runWorkspaceRequest(request, () => requestRosterPreview(eventId, divisionId, file, options), (nextPreview) => {
      setPreview({ divisionId, value: nextPreview });
      setMappingSelection(nextPreview.mapping);
      setSheetSelection(nextPreview.sheetName ?? "");
      setHeaderRowSelection(nextPreview.headerRow || undefined);
      setRosterPage(0);
      setAcceptedRowNumbers(getValidRosterRows(nextPreview).map((row) => row.rowNumber));
    }, "Aperçu impossible.", () => setPreview(null));
  }
  async function confirmRoster() {
    const divisionId = activeDivisionIdRef.current;
    const scopedPreview = preview?.divisionId === divisionId ? preview.value : null;
    if (!divisionId || !scopedPreview || !rosterFile || !acceptedRowNumbers.length) {
      if (preview && preview.divisionId !== divisionId) setError("L’aperçu du roster doit être recréé pour cette division.");
      return;
    }
    const form = new FormData();
    form.set("file", rosterFile);
    form.set("mapping", JSON.stringify(mappingSelection));
    form.set("divisionId", divisionId);
    if (scopedPreview.sheetName) form.set("sheetName", scopedPreview.sheetName);
    if (scopedPreview.headerRow) form.set("headerRow", String(scopedPreview.headerRow));
    form.set("acceptedRowNumbers", JSON.stringify(acceptedRowNumbers));
    const result = await action(`/api/spogomi/events/${eventId}/imports/confirm`, { method: "POST", body: form });
    if (result) { setPreview(null); setRosterFile(null); setAcceptedRowNumbers([]); }
  }
  function toggleAcceptedRow(rowNumber: number) { setAcceptedRowNumbers((current) => current.includes(rowNumber) ? current.filter((value) => value !== rowNumber) : [...current, rowNumber].sort((a, b) => a - b)); }
  const validRosterRows = useMemo(() => getValidRosterRows(activeRosterPreview), [activeRosterPreview]);
  const visibleRosterRows = useMemo(() => validRosterRows.slice(rosterPage * ROSTER_PAGE_SIZE, (rosterPage + 1) * ROSTER_PAGE_SIZE), [rosterPage, validRosterRows]);
  const rosterPageCount = Math.max(1, Math.ceil(validRosterRows.length / ROSTER_PAGE_SIZE));
  const selectedImportSummary = useMemo(() => summarizeSelectedImport(acceptedRowNumbers, activeRosterPreview), [acceptedRowNumbers, activeRosterPreview]);
  async function previewTeams() {
    const divisionId = activeDivisionIdRef.current;
    if (!divisionId) return;
    const request = beginRequest();
    setBusy(true);
    setError(null);
    await runWorkspaceRequest(request, () => requestTeamPreview(eventId, divisionId), async (nextPreview) => {
      setMessage("Opération enregistrée.");
      await refresh(request);
      if (isCurrentRequest(request)) setTeamPreview({ divisionId, value: nextPreview });
    }, "Aperçu impossible.");
  }
  function movePreviewParticipant(participantId: string, teamNumber: number | null) { setTeamPreview((current) => { if (!current || current.divisionId !== activeDivisionIdRef.current) return current; const teams = current.value.formation.teams.map((team) => ({ ...team, participantIds: team.participantIds.filter((id) => id !== participantId) })); let unassignedParticipantIds = current.value.formation.unassignedParticipantIds.filter((id) => id !== participantId); if (teamNumber === null) unassignedParticipantIds = [...unassignedParticipantIds, participantId]; else { const target = teams.find((team) => team.teamNumber === teamNumber); if (!target) return current; target.participantIds = [...target.participantIds, participantId]; } const formation: SpogomiTeamFormation = { ...current.value.formation, teams, unassignedParticipantIds }; return { ...current, value: { ...current.value, formation } }; }); }
  async function confirmTeams() {
    const divisionId = activeDivisionIdRef.current;
    const scopedPreview = teamPreview?.divisionId === divisionId ? teamPreview.value : null;
    if (!divisionId || !scopedPreview || teamPreviewError) return;
    updateDraft((draft) => {
      const byNumber = new Map(draft.teams.map((team) => [team.team_number, team]));
      const nextTeams = [...draft.teams];
      for (const proposed of scopedPreview.formation.teams) if (!byNumber.has(proposed.teamNumber)) {
        const clientKey = `local-team-${++draftSequence.current}`;
        const team = { id: clientKey, clientKey, division_id: draft.divisionId, team_number: proposed.teamNumber, public_name: `Équipe ${proposed.teamNumber}`, composition_state: "draft", leaderParticipantId: null };
        byNumber.set(proposed.teamNumber, team); nextTeams.push(team);
      }
      const assignments = new Map<string, string>();
      for (const proposed of scopedPreview.formation.teams) for (const id of proposed.participantIds) assignments.set(id, byNumber.get(proposed.teamNumber)!.id);
      for (const id of scopedPreview.formation.unassignedParticipantIds) assignments.set(id, "");
      return { ...draft, teams: nextTeams, participants: draft.participants.map((participant) => assignments.has(participant.id) && participant.composition_eligible !== false ? { ...participant, team_id: assignments.get(participant.id) || null } : participant) };
    });
    setTeamPreview(null);
  }
  function changeDivision(nextDivisionId: string) {
    if (nextDivisionId === activeDivisionIdRef.current) return;
    if (draftDirty) { setError("Enregistrez ou annulez les modifications avant de changer de division."); return; }
    activeDivisionIdRef.current = nextDivisionId;
    hydratedInitialDivisionRef.current = null;
    requestSequence.current += 1;
    setBusy(true);
    setData(null);
    setMessage(null);
    setError(null);
    setPreview(null);
    setTeamPreview(null);
    setRosterFile(null);
    setAcceptedRowNumbers([]);
    setMappingSelection({});
    setSheetSelection("");
    setHeaderRowSelection(undefined);
    setRosterPage(0);
    setIdentityCodes({});
    setCompositionDraft(null);
    setDraftStatus("unchanged");
    setActiveDivisionId(nextDivisionId);
  }
  function navigateChecklist(href: string, divisionId?: string) {
    if (draftDirty) {
      setError("Enregistrez ou annulez les modifications avant de naviguer.");
      return;
    }
    if (href === "#operations") {
      window.location.hash = "operations";
      return;
    }
    const anchor = href.slice(1);
    pendingChecklistNavigation.current = { anchor, divisionId };
    if (divisionId && divisionId !== activeDivisionIdRef.current) {
      changeDivision(divisionId);
      return;
    }
    window.location.hash = "settings";
    window.requestAnimationFrame(() => {
      document.getElementById(anchor)?.scrollIntoView({ block: "start" });
      pendingChecklistNavigation.current = null;
    });
  }
  useEffect(() => {
    const pending = pendingChecklistNavigation.current;
    if (!pending || (pending.divisionId && pending.divisionId !== activeDivisionId)) return;
    if (typeof document === "undefined") return;
    const target = document.getElementById(pending.anchor);
    if (!target) return;
    pendingChecklistNavigation.current = null;
    window.requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
  }, [activeDivisionId, currentData]);
  function retryWorkspaceLoad() {
    hydratedInitialDivisionRef.current = null;
    setBusy(true);
    setError(null);
    setLoadAttempt((attempt) => attempt + 1);
  }
  if (!currentData) return <main className="space-y-3 p-8"><p>{busy ? "Chargement de la division…" : "La division n’est pas disponible."}</p>{error ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}{!busy ? <button type="button" className="rounded-lg border border-black/10 bg-white px-4 py-2 font-bold" onClick={retryWorkspaceLoad}>Réessayer</button> : null}</main>;
  const activeDivision = currentData.divisions.find((division) => division.id === activeDivisionId) ?? currentData.divisions[0] ?? null;
  const divisionLabel = activeDivision ? (activeDivision.division_type === "world_cup" ? "World Cup" : "Casual") : spogomiModeLabel(currentData.event.mode);
  const editorData = draftData ?? currentData;
  return <SpogomiPreparationWorkspaceView eventId={eventId} section={section} showHeader={showHeader} showAdminTeamJoinRequests={showAdminTeamJoinRequests} data={editorData} activeDivisionId={activeDivisionId} activeDivisionType={activeDivision?.division_type ?? "casual"} activeDivision={activeDivision} divisionLabel={divisionLabel} busy={busy} message={message} error={error} canRetryRefresh={canRetryRefresh} retryWorkspaceRefresh={retryWorkspaceRefresh} compositionEditable={compositionEditable} compositionLocked={compositionLocked} publicTeamNameTemplate={SPOGOMI_PUBLIC_TEAM_NAME_TEMPLATE} compositionArbitrationMessage={SPOGOMI_COMPOSITION_ARBITRATION_MESSAGE} compositionEligibilityWarning={SPOGOMI_COMPOSITION_ELIGIBILITY_WARNING} compositionRevision={() => buildSpogomiCompositionRevision(currentData)} teamEditorLabels={SPOGOMI_TEAM_EDITOR_LABELS} teamNameInput={SpogomiTeamNameInput} assignedCount={countAssignedParticipants(editorData)} preview={activeRosterPreview} rosterFile={activeRosterPreview ? rosterFile : null} acceptedRowNumbers={acceptedRowNumbers} mappingSelection={mappingSelection} sheetSelection={sheetSelection} headerRowSelection={headerRowSelection} rosterPage={rosterPage} validRosterRows={validRosterRows} visibleRosterRows={visibleRosterRows} rosterPageCount={rosterPageCount} selectedImportSummary={selectedImportSummary} teamPreview={activeTeamPreview} teamPreviewError={teamPreviewError} identityCodes={identityCodes} action={action} saveDivisionRegulation={saveDivisionRegulation} onDivisionChange={changeDivision} navigateChecklist={navigateChecklist} clearTeamPreview={() => setTeamPreview(null)} setAcceptedRowNumbers={setAcceptedRowNumbers} setMappingSelection={setMappingSelection} setSheetSelection={setSheetSelection} setRosterPage={setRosterPage} previewRoster={previewRoster} confirmRoster={confirmRoster} toggleAcceptedRow={toggleAcceptedRow} previewTeams={previewTeams} movePreviewParticipant={movePreviewParticipant} confirmTeams={confirmTeams} issueIdentityCode={issueIdentityCode} draft={activeDraft ?? createSpogomiCompositionDraft(currentData, activeDivisionId ?? "")} draftStatus={draftDirty ? (draftStatus === "unchanged" ? "modified" : draftStatus) : draftStatus} saveCompositionDraft={saveCompositionDraft} cancelCompositionDraft={cancelCompositionDraft} createTeamDraft={createTeamDraft} createPlaceDraft={createPlaceDraft} renameTeamDraft={renameTeamDraft} changePrivateLabelDraft={changePrivateLabelDraft} assignParticipantDraft={assignParticipantDraft} assignParticipantsDraft={assignParticipantsDraft} setTeamLeaderDraft={setTeamLeaderDraft} />;
}
