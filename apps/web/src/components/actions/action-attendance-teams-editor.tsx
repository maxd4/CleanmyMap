"use client";

import { Plus, Medal, Smile, Cigarette, Hand, Dumbbell, Crown, UsersRound } from "lucide-react";
import { useState, type DragEvent, type KeyboardEvent } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmField, CmmInput } from "@/components/ui/cmm-field";
import { fetchParticipantPage } from "./action-participant-picker-search";
import { labelForUser, type ChatUserOption } from "./action-participant-picker-model";
import type { AttendanceRegistryMutationRequest, ActionAttendanceStructureSnapshot } from "@/lib/actions/participation/attendance-registry-http";
import type { ActionAttendanceEntryRow, ActionAttendanceTeamSnapshot } from "@/types/database";
import { AttendanceDemographicBadge, AttendanceDemographicCategoryButtons, AttendanceDemographicCategorySelect } from "./attendance-demographic-category";
import { getStructureOriginColor, INDEPENDENT_ORIGIN_COLOR_CLASS, planGlobalTeamDistribution, previewTeamComposition } from "@/lib/actions/participation/team-composition";
import type { AttendanceDemographicCategory } from "@/lib/actions/participation/attendance-demographics";
import { ACTION_FIELD_ROLE_OPTIONS, ACTION_TEAM_RESPONSIBILITY_OPTIONS } from "@/lib/actions/field-roles";
import { CmmIcon } from "@/components/ui/cmm-icon";

type Mutation = Omit<AttendanceRegistryMutationRequest, "requestId">;
type Props = {
  entries: ActionAttendanceEntryRow[];
  teams: ActionAttendanceTeamSnapshot[];
  structures?: ActionAttendanceStructureSnapshot[];
  expectedTeamCount?: number;
  participantTotal?: number;
  filter?: string;
  canMarkPresent?: boolean;
  errorMessage?: string | null;
  busyKey: string | null;
  onMutate: (mutation: Mutation) => Promise<unknown>;
};

const INDEPENDENT_KEY = "00000000-0000-4000-8000-000000000002";
const ROLE_ICON: Record<string, { icon: typeof Medal; className: string }> = {
  group_lead: { icon: Medal, className: "text-amber-700" }, household_waste_bag_lead: { icon: Smile, className: "text-slate-950" },
  recyclable_bag_lead: { icon: Smile, className: "text-amber-500" }, glass_bag_lead: { icon: Smile, className: "text-emerald-700" },
  cigarette_bag_lead: { icon: Cigarette, className: "text-slate-700" }, equipment_lead: { icon: Hand, className: "text-violet-700" },
  weighing_lead: { icon: Dumbbell, className: "text-blue-700" },
  coorganizer: { icon: Crown, className: "text-amber-500" },
};
function RoleBadges({ codes }: { codes: string[] }) {
  return <span className="ml-1 inline-flex flex-wrap items-center gap-1 align-middle">{codes.map((code) => {
    const option = ACTION_FIELD_ROLE_OPTIONS.find((candidate) => candidate.code === code);
    const icon = ROLE_ICON[code];
    if (!option || !icon) return null;
    return <span key={code} title={option.label} aria-label={option.label} className="inline-flex rounded-full border border-slate-200 bg-white/80 p-1"><CmmIcon icon={icon.icon} size="xs" className={icon.className} label={option.label} /></span>;
  })}</span>;
}
function originColor(entry: ActionAttendanceEntryRow, structures: ActionAttendanceStructureSnapshot[]) {
  const key = entry.planning_structure_key ?? INDEPENDENT_KEY;
  if (key === INDEPENDENT_KEY) return INDEPENDENT_ORIGIN_COLOR_CLASS;
  const index = Math.max(0, structures.findIndex((structure) => structure.structureKey === key));
  return getStructureOriginColor(index);
}

function originName(entry: ActionAttendanceEntryRow, structures: ActionAttendanceStructureSnapshot[]) {
  return structures.find((structure) => structure.structureKey === (entry.planning_structure_key ?? INDEPENDENT_KEY))?.name ?? "À titre individuel";
}

function teamOf(entryId: string, teams: ActionAttendanceTeamSnapshot[]) {
  return teams.find((team) => team.member_entry_ids.includes(entryId))?.id ?? null;
}

function expectedRevisions(teams: ActionAttendanceTeamSnapshot[], ids: Array<string | null>) {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].flatMap((teamId) => {
    const team = teams.find((candidate) => candidate.id === teamId);
    return team ? [{ teamId, revision: team.revision }] : [];
  });
}

function runMutation(onMutate: Props["onMutate"], mutation: Mutation, onSuccess?: () => void) {
  void onMutate(mutation).then(() => onSuccess?.()).catch(() => undefined);
}

function ParticipantCard({
  entry, currentTeamId, teams, entries, structures, busy, canMarkPresent, onMutate, onToggle, selected, onDropEntry,
}: {
  entry: ActionAttendanceEntryRow;
  currentTeamId: string | null;
  teams: ActionAttendanceTeamSnapshot[];
  entries: ActionAttendanceEntryRow[];
  structures: ActionAttendanceStructureSnapshot[];
  busy: boolean;
  canMarkPresent: boolean;
  onMutate: Props["onMutate"];
  onToggle: (entryId: string) => void;
  selected: boolean;
  onDropEntry: (sourceEntryId: string, targetEntryId: string) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [label, setLabel] = useState(entry.display_label);
  const [exchangeTarget, setExchangeTarget] = useState("");
  const [accountQuery, setAccountQuery] = useState("");
  const [accounts, setAccounts] = useState<ChatUserOption[]>([]);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const color = originColor(entry, structures);
  const searchAccounts = async (value: string) => {
    setAccountQuery(value);
    if (value.trim().length < 2) { setAccounts([]); setAccountError(null); return; }
    try { setAccounts((await fetchParticipantPage("/api/chat/users", value.trim(), 0, undefined, true)).items); setAccountError(null); }
    catch (error) { setAccounts([]); setAccountError(error instanceof Error ? error.message : "Recherche indisponible."); }
  };
  const linkAccount = (clerkUserId: string) => runMutation(onMutate, { operation: "link", entryId: entry.id, expectedRevision: entry.revision, clerkUserId }, () => { setAccounts([]); setAccountQuery(""); });
  const dropStart = (event: DragEvent<HTMLElement>) => { event.dataTransfer.setData("text/plain", entry.id); event.dataTransfer.effectAllowed = "move"; setDragging(true); };
  const dropEnd = () => setDragging(false);

  return <article draggable={!busy} onDragStart={dropStart} onDragEnd={dropEnd} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); event.stopPropagation(); const source = event.dataTransfer.getData("text/plain"); if (source && source !== entry.id) onDropEntry(source, entry.id); }} className={`min-w-0 rounded-lg border p-2 shadow-sm ${color} ${dragging ? "opacity-50" : ""}`} aria-label={`${entry.display_label}, origine ${originName(entry, structures)}`}>
    <div className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1"><strong className="break-words">{entry.display_label}</strong><RoleBadges codes={entry.field_role_codes ?? []} /><p className="mt-0.5 break-words text-xs">Origine : {originName(entry, structures)}{entry.is_planned_slot ? " · emplacement prévu" : ""}</p><p className="text-xs">{entry.attendance_status === "present" ? "Présent" : entry.attendance_status === "absent" ? "Absent" : "À confirmer"} · <AttendanceDemographicBadge category={entry.demographic_category} forecastDefault={entry.demographic_category_source === "forecast_default"} source={entry.demographic_category_source} /></p></div>
      <div className="flex shrink-0 flex-col items-end gap-1"><AttendanceDemographicCategorySelect entryLabel={entry.display_label} category={entry.demographic_category} disabled={busy} onSelect={(demographicCategory) => runMutation(onMutate, { operation: "category_set", entryId: entry.id, expectedRevision: entry.revision, demographicCategory })} />
      <details className="relative"><summary aria-label={`Responsabilités de ${entry.display_label}`} className="min-h-10 cursor-pointer list-none rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-semibold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600">Responsabilités</summary><div className="absolute right-0 z-20 mt-1 w-[min(20rem,80vw)] rounded-xl border border-slate-300 bg-white p-3 text-left shadow-lg"><fieldset className="space-y-1"><legend className="font-bold">Responsabilités</legend>{ACTION_TEAM_RESPONSIBILITY_OPTIONS.map(({ code, label: roleLabel, description }) => {
        const assignedCodes = new Set(entry.field_role_codes ?? []);
        const current = new Set([...assignedCodes].filter((value) => !["group_lead", "coorganizer", "organizer_primary", "welcome_contact"].includes(value)));
        const checked = code === "group_lead" ? Boolean(currentTeamId && teams.find(({ id }) => id === currentTeamId)?.leader_entry_ids?.includes(entry.id))
          : code === "coorganizer" ? assignedCodes.has(code) : current.has(code);
        return <label key={code} title={description} className="flex min-h-10 items-center gap-2 rounded px-2 text-sm hover:bg-slate-50"><input type="checkbox" aria-label={`${roleLabel} — ${entry.display_label}`} checked={checked} disabled={busy || (code === "group_lead" && !currentTeamId)} onChange={(event) => {
          if (code === "group_lead") {
            if (!currentTeamId) return;
            const team = teams.find(({ id }) => id === currentTeamId);
            if (!team) return;
            runMutation(onMutate, { operation: "leader_set", teamId: currentTeamId, entryId: entry.id, isLeader: event.target.checked, expectedRevisions: expectedRevisions(teams, [currentTeamId]) });
            return;
          }
          if (code === "coorganizer") {
            runMutation(onMutate, { operation: "organizer_set", entryId: entry.id, expectedRevision: entry.revision, isOrganizer: event.target.checked });
            return;
          }
          const next = new Set(current); if (event.target.checked) next.add(code); else next.delete(code);
          runMutation(onMutate, { operation: "field_roles_set", entryId: entry.id, expectedRevision: entry.revision, roleCodes: [...next] });
        }} /><span className="flex items-center gap-2"><CmmIcon icon={ROLE_ICON[code]?.icon ?? UsersRound} size="sm" className={ROLE_ICON[code]?.className} /><span>{roleLabel}</span></span></label>;
      })}</fieldset></div></details>
      <details className="relative"><summary aria-label={`Opérations pour ${entry.display_label}`} className="min-h-10 cursor-pointer list-none rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-lg font-bold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600">⋮</summary><div className="absolute right-0 z-20 mt-1 w-[min(20rem,80vw)] space-y-2 rounded-xl border border-slate-300 bg-white p-3 text-left shadow-lg">
        <label className="flex min-h-10 items-center gap-2 rounded border p-2 text-sm"><input type="checkbox" aria-label={`Sélectionner ${entry.display_label} pour les opérations groupées`} checked={selected} onChange={() => onToggle(entry.id)} />Sélectionner pour les opérations groupées</label>
        {renaming ? <div role="group" aria-label={`Renommer ${entry.display_label}`} className="flex gap-2" onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); if (label.trim() && !busy) runMutation(onMutate, { operation: "rename", entryId: entry.id, expectedRevision: entry.revision, displayLabel: label }, () => setRenaming(false)); } }}><CmmInput aria-label={`Nom de ${entry.display_label}`} maxLength={160} value={label} onChange={(event) => setLabel(event.target.value)} /><CmmButton type="button" size="sm" disabled={busy || !label.trim()} onClick={() => { if (!label.trim()) return; runMutation(onMutate, { operation: "rename", entryId: entry.id, expectedRevision: entry.revision, displayLabel: label }, () => setRenaming(false)); }}>Enregistrer</CmmButton></div> : <CmmButton type="button" size="sm" tone="secondary" disabled={busy} onClick={() => { setLabel(entry.display_label); setRenaming(true); }}>Renommer</CmmButton>}
        {entry.clerk_user_id ? <p className="break-all text-xs">Compte lié : {entry.clerk_user_id}</p> : <div className="space-y-1"><label className="block text-xs font-medium">Identifier / associer un compte<CmmInput value={accountQuery} autoComplete="off" onChange={(event) => { void searchAccounts(event.target.value); }} disabled={busy} placeholder="Rechercher un compte" /></label>{accountError ? <p role="alert" className="text-xs">{accountError}</p> : null}{accounts.length ? <ul className="max-h-28 overflow-y-auto rounded border bg-white">{accounts.map((account) => <li key={account.id}><button type="button" className="min-h-10 w-full px-2 text-left text-xs hover:bg-violet-50" onClick={() => linkAccount(account.id)}>{labelForUser(account)} · Associer</button></li>)}</ul> : null}</div>}
        <label className="block text-xs font-bold">Structure<select aria-label={`Structure de ${entry.display_label}`} value={entry.planning_structure_key ?? INDEPENDENT_KEY} disabled={busy} onChange={(event) => runMutation(onMutate, { operation: "assign_structure", entryId: entry.id, expectedRevision: entry.revision, sourceStructureKey: entry.planning_structure_key, structureKey: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-current/30 bg-white px-2 text-sm font-normal text-slate-950"><option value={INDEPENDENT_KEY}>À titre individuel</option>{structures.filter((structure) => !structure.isIndependent).map((structure) => <option key={structure.structureKey} value={structure.structureKey}>{structure.name}</option>)}</select></label>
        <label className="block text-xs font-bold">Équipe<select aria-label={`Équipe de ${entry.display_label}`} value={currentTeamId ?? ""} disabled={busy} onChange={(event) => runMutation(onMutate, { operation: "member_assign", entryId: entry.id, targetTeamId: event.target.value || null, expectedRevisions: expectedRevisions(teams, [currentTeamId, event.target.value || null]) })} className="mt-1 min-h-10 w-full rounded-lg border border-current/30 bg-white px-2 text-sm font-normal text-slate-950"><option value="">Sans équipe</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
        {teams.length > 1 ? <label className="block text-xs font-bold">Échanger avec<select aria-label={`Personne à échanger avec ${entry.display_label}`} value={exchangeTarget} onChange={(event) => setExchangeTarget(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal"><option value="">Choisir une personne</option>{entries.filter((candidate) => candidate.id !== entry.id).map((candidate) => <option key={candidate.id} value={candidate.id}>{originName(candidate, structures)} · {candidate.display_label}</option>)}</select><CmmButton className="mt-1" type="button" size="sm" disabled={busy || !exchangeTarget} onClick={() => { if (exchangeTarget) onDropEntry(entry.id, exchangeTarget); setExchangeTarget(""); }}>Échanger</CmmButton></label> : null}
        <div className="flex flex-wrap gap-1">{(["unknown", "present", "absent"] as const).map((status) => <CmmButton key={status} type="button" size="sm" variant={entry.attendance_status === status ? "default" : "ghost"} disabled={busy || (status !== "unknown" && !canMarkPresent)} ariaPressed={entry.attendance_status === status} onClick={() => runMutation(onMutate, { operation: "mark", entryId: entry.id, expectedRevision: entry.revision, attendanceStatus: status })}>{status === "unknown" ? "À confirmer" : status === "present" ? "Présent" : "Absent"}</CmmButton>)}</div>
        {confirmDelete ? <div role="group" aria-label={`Confirmation de retrait de ${entry.display_label}`} className="rounded-lg bg-amber-50 p-2 text-xs"><p>La personne sera retirée du registre actif.</p><div className="mt-2 flex gap-2"><CmmButton type="button" size="sm" tone="destructive" disabled={busy} onClick={() => runMutation(onMutate, { operation: "delete", entryId: entry.id, expectedRevision: entry.revision }, () => setConfirmDelete(false))}>Confirmer</CmmButton><CmmButton type="button" size="sm" tone="secondary" onClick={() => setConfirmDelete(false)}>Annuler</CmmButton></div></div> : <CmmButton type="button" size="sm" tone="destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>Retirer</CmmButton>}
      </div></details></div>
    </div>
    <span className="sr-only">Glisser sur une personne d’une autre équipe pour échanger les affectations; glisser sur une équipe pour déplacer.</span>
  </article>;
}

function TeamCard({ team, members, teams, entries, structures, busy, canMarkPresent, onMutate, onAdd, onDropTeam, onDropEntry, selectedIds, onToggle }: {
  team: ActionAttendanceTeamSnapshot; members: ActionAttendanceEntryRow[]; teams: ActionAttendanceTeamSnapshot[]; entries: ActionAttendanceEntryRow[];
  structures: ActionAttendanceStructureSnapshot[]; busy: boolean; canMarkPresent: boolean; onMutate: Props["onMutate"];
  onAdd: (teamId: string, label: string, structureKey: string, clerkUserId?: string) => void;
  onDropTeam: (sourceId: string, targetTeamId: string | null) => void; onDropEntry: (sourceId: string, targetId: string) => void;
  selectedIds: Set<string>; onToggle: (id: string) => void;
}) {
  const [name, setName] = useState(team.name);
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState("");
  const [origin, setOrigin] = useState(INDEPENDENT_KEY);
  const [accountQuery, setAccountQuery] = useState("");
  const [account, setAccount] = useState<ChatUserOption | null>(null);
  const [accounts, setAccounts] = useState<ChatUserOption[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const addParticipant = () => { if (!label.trim() || busy) return; onAdd(team.id, label.trim(), origin, account?.id); setLabel(""); setAccount(null); setAccountQuery(""); };
  const searchAccounts = async (query: string) => {
    setAccountQuery(query);
    if (query.trim().length < 2) { setAccounts([]); return; }
    try { setAccounts((await fetchParticipantPage("/api/chat/users", query.trim(), 0, undefined, true)).items.filter((candidate) => !entries.some((entry) => entry.clerk_user_id === candidate.id))); } catch { setAccounts([]); }
  };
  return <section className="min-w-0 space-y-3 rounded-xl border border-violet-200 bg-white p-3" aria-label={`Équipe ${team.name}`} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const source = event.dataTransfer.getData("text/plain"); if (source) onDropTeam(source, team.id); }}>
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-2">
      {editing ? <div role="group" aria-label={`Renommer ${team.name}`} className="flex min-w-0 flex-1 gap-2" onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); if (name.trim() && !busy) runMutation(onMutate, { operation: "team_rename", teamId: team.id, teamName: name }, () => setEditing(false)); } }}><CmmInput aria-label="Nom de l’équipe" value={name} onChange={(event) => setName(event.target.value)} /><CmmButton size="sm" type="button" disabled={busy || !name.trim()} onClick={() => { if (name.trim()) runMutation(onMutate, { operation: "team_rename", teamId: team.id, teamName: name }, () => setEditing(false)); }}>Enregistrer</CmmButton></div> : <div><h4 className="break-words font-black text-violet-950">{team.name}</h4><p className="text-xs">{members.length} personne{members.length === 1 ? "" : "s"} · {members.filter((entry) => entry.attendance_status === "present").length} présente{members.filter((entry) => entry.attendance_status === "present").length === 1 ? "" : "s"}</p></div>}
      <div className="flex flex-wrap gap-1"><CmmButton type="button" size="sm" tone="secondary" disabled={busy} onClick={() => setEditing(!editing)}>Renommer</CmmButton><CmmButton type="button" size="sm" tone="destructive" disabled={busy} onClick={() => setConfirmDelete(!confirmDelete)}>Supprimer</CmmButton></div>
    </header>
    {confirmDelete ? <div role="group" aria-label={`Confirmation de suppression de ${team.name}`} className="rounded-lg bg-amber-50 p-2 text-xs"><p>Les personnes restent dans le registre et deviennent sans équipe.</p><div className="mt-2 flex gap-2"><CmmButton type="button" size="sm" tone="destructive" disabled={busy} onClick={() => runMutation(onMutate, { operation: "team_delete", teamId: team.id, expectedRevisions: expectedRevisions(teams, [team.id]) }, () => setConfirmDelete(false))}>Confirmer la suppression</CmmButton><CmmButton type="button" size="sm" tone="secondary" onClick={() => setConfirmDelete(false)}>Annuler</CmmButton></div></div> : null}
    <div role="group" aria-label={`Ajout d’un participant à ${team.name}`} className="space-y-2 rounded-lg bg-slate-50 p-2" onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); addParticipant(); } }}>
      <CmmField label="Ajouter un participant"><CmmInput maxLength={160} value={label} onChange={(event) => setLabel(event.target.value)} disabled={busy} /></CmmField>
      <label className="block text-xs font-bold">Origine<select aria-label={`Origine du nouveau participant dans ${team.name}`} value={origin} onChange={(event) => setOrigin(event.target.value)} disabled={busy} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal"><option value={INDEPENDENT_KEY}>À titre individuel</option>{structures.filter((structure) => !structure.isIndependent).map((structure) => <option key={structure.structureKey} value={structure.structureKey}>{structure.name}</option>)}</select></label>
      <label className="block text-xs font-medium">Compte CleanMyMap facultatif<CmmInput value={accountQuery} onChange={(event) => { void searchAccounts(event.target.value); setAccount(null); }} placeholder="Rechercher un compte" /></label>{account ? <p className="text-xs">Compte choisi : {labelForUser(account)} <button type="button" className="underline" onClick={() => setAccount(null)}>Retirer</button></p> : null}
      {accounts.length ? <ul className="max-h-28 overflow-y-auto rounded border bg-white">{accounts.map((candidate) => <li key={candidate.id}><button type="button" className="min-h-10 w-full px-2 text-left text-xs hover:bg-violet-50" onClick={() => { setAccount(candidate); setLabel(labelForUser(candidate)); setAccounts([]); }}>{labelForUser(candidate)} · Choisir</button></li>)}</ul> : null}
      <CmmButton type="button" tone="secondary" disabled={busy || !label.trim()} onClick={addParticipant} className="min-h-11 w-full">+ Ajouter un participant</CmmButton>
    </div>
    <div className="min-h-12 space-y-2 rounded-lg border border-dashed border-slate-300 p-2" aria-label={`Participants de ${team.name}`}>
      {members.map((entry) => <ParticipantCard key={entry.id} entry={entry} currentTeamId={team.id} teams={teams} entries={entries} structures={structures} busy={busy} canMarkPresent={canMarkPresent} onMutate={onMutate} onToggle={onToggle} selected={selectedIds.has(entry.id)} onDropEntry={onDropEntry} />)}
      {!members.length ? <p className="p-2 text-sm text-slate-500">Déposez une personne ici.</p> : null}
    </div>
  </section>;
}

export function ActionAttendanceTeamsEditor({ entries, teams, structures = [], expectedTeamCount = 0, participantTotal, filter = "", canMarkPresent = false, errorMessage, busyKey, onMutate }: Props) {
  const [teamName, setTeamName] = useState("");
  const [unassignedLabel, setUnassignedLabel] = useState("");
  const [unassignedOrigin, setUnassignedOrigin] = useState(INDEPENDENT_KEY);
  const [unassignedAccountQuery, setUnassignedAccountQuery] = useState("");
  const [unassignedAccounts, setUnassignedAccounts] = useState<ChatUserOption[]>([]);
  const [unassignedAccount, setUnassignedAccount] = useState<ChatUserOption | null>(null);
  const [selectedIds, setSelectedIds] = useState(new Set<string>());
  const [confirmedPreviewKey, setConfirmedPreviewKey] = useState<string | null>(null);
  const busy = Boolean(busyKey);
  const activeEntries = entries.filter((entry) => entry.deleted_at === null);
  const visibleEntries = activeEntries.filter((entry) => entry.display_label.toLocaleLowerCase("fr").includes(filter.trim().toLocaleLowerCase("fr")));
  const forecastedTotal = participantTotal ?? activeEntries.length;
  const unassigned = visibleEntries.filter((entry) => !teamOf(entry.id, teams));
  const assignedCount = activeEntries.length - unassigned.length;
  const preview = previewTeamComposition(activeEntries.length, expectedTeamCount);
  const toggle = (id: string) => setSelectedIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const assignMany = (assignments: Array<{ entryId: string; targetTeamId: string | null }>) => {
    const teamIds = assignments.flatMap(({ entryId, targetTeamId }) => [teamOf(entryId, teams), targetTeamId]);
    runMutation(onMutate, { operation: "member_assign_many", assignments, expectedRevisions: expectedRevisions(teams, teamIds) }, () => setSelectedIds(new Set()));
  };
  const dropEntry = (sourceId: string, targetId: string) => {
    const sourceTeam = teamOf(sourceId, teams); const targetTeam = teamOf(targetId, teams);
    if (sourceTeam === targetTeam) return;
    assignMany([{ entryId: sourceId, targetTeamId: targetTeam }, { entryId: targetId, targetTeamId: sourceTeam }]);
  };
  const dropTeam = (sourceId: string, targetTeamId: string | null) => {
    const sourceTeam = teamOf(sourceId, teams);
    if (sourceTeam === targetTeamId) return;
    assignMany([{ entryId: sourceId, targetTeamId }]);
  };
  const searchUnassignedAccounts = async (query: string) => {
    setUnassignedAccountQuery(query);
    setUnassignedAccount(null);
    if (query.trim().length < 2) { setUnassignedAccounts([]); return; }
    try { setUnassignedAccounts((await fetchParticipantPage("/api/chat/users", query.trim(), 0, undefined, true)).items.filter((candidate) => !activeEntries.some((entry) => entry.clerk_user_id === candidate.id))); }
    catch { setUnassignedAccounts([]); }
  };
  const addUnassigned = () => {
    if (!unassignedLabel.trim() || busy) return;
    runMutation(onMutate, { operation: "member_add", displayLabel: unassignedLabel.trim(), structureKey: unassignedOrigin, clerkUserId: unassignedAccount?.id }, () => {
      setUnassignedLabel(""); setUnassignedAccount(null); setUnassignedAccountQuery(""); setUnassignedAccounts([]);
    });
  };
  const globalPlan = planGlobalTeamDistribution(activeEntries.map((entry) => ({
    id: entry.id,
    structureKey: entry.planning_structure_key,
    slotOrdinal: entry.planning_slot_ordinal,
    createdAt: entry.created_at,
  })), expectedTeamCount);
  const previewKey = JSON.stringify([expectedTeamCount, activeEntries.map((entry) => [entry.id, entry.revision, entry.planning_structure_key, entry.planning_slot_ordinal]), teams.map((team) => [team.id, team.revision])]);
  const previewConfirmed = confirmedPreviewKey === previewKey;
  const applyDistribution = () => {
    if (!previewConfirmed || !preview.valid) return;
    runMutation(onMutate, { operation: "auto_distribute", teamCount: expectedTeamCount, expectedRevisions: teams.map((team) => ({ teamId: team.id, revision: team.revision })) }, () => setConfirmedPreviewKey(null));
  };
  const addParticipant = (teamId: string, displayLabel: string, structureKey: string, clerkUserId?: string) => runMutation(onMutate, { operation: "member_add", teamId, displayLabel, structureKey, clerkUserId });

  return <section className="space-y-4 rounded-xl border border-violet-200 bg-violet-50/60 p-4" aria-labelledby="action-attendance-teams-title" data-testid="action-attendance-teams">
    <header><h3 id="action-attendance-teams-title" className="text-lg font-black text-violet-950">Composition des équipes</h3><p className="mt-1 text-sm text-violet-900">{teams.length} équipe{teams.length === 1 ? "" : "s"} · {assignedCount} personne{assignedCount === 1 ? "" : "s"} affectée{assignedCount === 1 ? "" : "s"} · {unassigned.length} sans équipe. Effectif prévu : {forecastedTotal}. Prévoir un effectif ne vaut jamais présence.</p></header>
    {errorMessage ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{errorMessage}</p> : null}
    <div className="flex flex-wrap gap-2" aria-label="Légende des origines">{structures.map((structure, index) => <span key={structure.structureKey} className={`rounded-full border px-3 py-1 text-xs font-bold ${structure.isIndependent ? INDEPENDENT_ORIGIN_COLOR_CLASS : getStructureOriginColor(index)}`}>{structure.name}</span>)}</div>
    <div className="rounded-xl border border-slate-200 bg-white p-3"><h4 className="font-bold">Aperçu de la répartition globale</h4><p className="mt-1 text-sm">{preview.valid ? (preview.sizes.length ? `${preview.sizes.join(" · ")} personne${preview.sizes.length === 1 && preview.sizes[0] === 1 ? "" : "s"} par équipe.` : `${preview.unassigned} personne${preview.unassigned === 1 ? "" : "s"} sans équipe prévue.`) : "Le nombre d’équipes doit être un entier compris entre 1 et l’effectif total, ou 0."}</p>{globalPlan?.sizes.length ? <ol className="mt-2 grid gap-2 sm:grid-cols-2">{globalPlan.sizes.map((size, index) => {
      const ids = new Set(globalPlan.assignments.filter((assignment) => assignment.teamOrdinal === index + 1).map((assignment) => assignment.entryId));
      const members = activeEntries.filter((entry) => ids.has(entry.id));
      return <li key={index} className="rounded-lg border border-slate-200 p-2"><strong>Équipe {index + 1} · {size} personne{size === 1 ? "" : "s"}</strong><ul className="mt-1 space-y-1">{members.map((entry) => <li key={entry.id} className={`break-words rounded border px-2 py-1 text-xs ${originColor(entry, structures)}`}>{entry.display_label} · {originName(entry, structures)}</li>)}</ul></li>;
    })}</ol> : null}<p className="mt-1 text-xs text-slate-600">L’aperçu alterne les origines lorsque possible. Confirmez pour remplacer la composition actuelle; les identités et leurs origines sont conservées.</p>{teams.length > 0 ? <p className="mt-1 text-xs font-bold text-amber-800">La confirmation remplacera les équipes et les affectations actuelles.</p> : null}<div className="mt-2 flex flex-wrap gap-2"><CmmButton type="button" tone="secondary" disabled={busy || !preview.valid} onClick={() => setConfirmedPreviewKey(previewKey)}>Préparer l’aperçu</CmmButton>{previewConfirmed ? <CmmButton type="button" disabled={busy || !preview.valid} onClick={applyDistribution}>Confirmer la répartition</CmmButton> : null}</div></div>
    <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))" }}>
      {teams.map((team) => <TeamCard key={team.id} team={team} teams={teams} entries={activeEntries} members={visibleEntries.filter((entry) => team.member_entry_ids.includes(entry.id))} structures={structures} busy={busy} canMarkPresent={canMarkPresent} onMutate={onMutate} onAdd={addParticipant} onDropTeam={dropTeam} onDropEntry={dropEntry} selectedIds={selectedIds} onToggle={toggle} />)}
      <section className="min-w-0 space-y-3 rounded-xl border border-dashed border-slate-300 bg-white p-3" aria-label="Sans équipe" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const source = event.dataTransfer.getData("text/plain"); if (source) dropTeam(source, null); }}>
        <h4 className="font-black text-slate-900">Sans équipe · {unassigned.length}</h4><p className="text-xs text-slate-600">Déposez une personne ici pour retirer son affectation.</p>
        {unassigned.map((entry) => <ParticipantCard key={entry.id} entry={entry} currentTeamId={null} teams={teams} entries={activeEntries} structures={structures} busy={busy} canMarkPresent={canMarkPresent} onMutate={onMutate} onToggle={toggle} selected={selectedIds.has(entry.id)} onDropEntry={dropEntry} />)}
        <div role="group" aria-label="Ajout d’une personne sans équipe" className="space-y-2 border-t border-slate-200 pt-3" onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); addUnassigned(); } }}>
          <CmmField label="Ajouter une personne sans équipe"><CmmInput maxLength={160} value={unassignedLabel} onChange={(event) => setUnassignedLabel(event.target.value)} disabled={busy} /></CmmField>
          <label className="block text-xs font-bold">Origine<select aria-label="Origine de la nouvelle personne sans équipe" value={unassignedOrigin} onChange={(event) => setUnassignedOrigin(event.target.value)} disabled={busy} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal"><option value={INDEPENDENT_KEY}>À titre individuel</option>{structures.filter((structure) => !structure.isIndependent).map((structure) => <option key={structure.structureKey} value={structure.structureKey}>{structure.name}</option>)}</select></label>
          <label className="block text-xs font-medium">Compte CleanMyMap facultatif<CmmInput value={unassignedAccountQuery} onChange={(event) => { void searchUnassignedAccounts(event.target.value); }} disabled={busy} placeholder="Rechercher un compte" /></label>
          {unassignedAccount ? <p className="text-xs">Compte choisi : {labelForUser(unassignedAccount)}</p> : null}
          {unassignedAccounts.length ? <ul className="max-h-28 overflow-y-auto rounded border bg-white">{unassignedAccounts.map((candidate) => <li key={candidate.id}><button type="button" className="min-h-10 w-full px-2 text-left text-xs hover:bg-violet-50" onClick={() => { setUnassignedAccount(candidate); setUnassignedLabel(labelForUser(candidate)); setUnassignedAccounts([]); }}>{labelForUser(candidate)} · Choisir</button></li>)}</ul> : null}
          <CmmButton type="button" tone="secondary" disabled={busy || !unassignedLabel.trim()} onClick={addUnassigned} className="min-h-11 w-full">Ajouter une personne sans équipe</CmmButton>
        </div>
      </section>
    </div>
    <div role="group" aria-label="Création d’une équipe" className="flex flex-wrap items-end gap-2 border-t border-violet-200 pt-3" onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); if (teamName.trim() && !busy) runMutation(onMutate, { operation: "team_create", teamName: teamName.trim(), structureKey: null }, () => setTeamName("")); } }}><label className="min-w-48 flex-1 text-sm font-semibold">Nouvelle équipe<CmmInput value={teamName} onChange={(event) => setTeamName(event.target.value)} disabled={busy} /></label><CmmButton type="button" disabled={busy || !teamName.trim()} onClick={() => { if (teamName.trim()) runMutation(onMutate, { operation: "team_create", teamName: teamName.trim(), structureKey: null }, () => setTeamName("")); }} className="!h-auto min-h-12 !min-w-0 gap-2 rounded-xl border-amber-500 bg-amber-400 px-4 text-amber-950 hover:bg-amber-300"><Plus size={22} strokeWidth={2.5} />Créer une équipe</CmmButton></div>
    {selectedIds.size ? <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-sm font-bold">{selectedIds.size} personne(s) sélectionnée(s)</p><div className="mt-2 flex flex-wrap gap-2">{teams.map((team) => <CmmButton key={team.id} type="button" size="sm" tone="secondary" disabled={busy} onClick={() => assignMany([...selectedIds].map((entryId) => ({ entryId, targetTeamId: team.id })))}>Déplacer vers {team.name}</CmmButton>)}<CmmButton type="button" size="sm" tone="secondary" disabled={busy} onClick={() => assignMany([...selectedIds].map((entryId) => ({ entryId, targetTeamId: null })))}>Sans équipe</CmmButton></div><div className="mt-2"><AttendanceDemographicCategoryButtons entryLabel="la sélection" category={undefined} disabled={busy} onSelect={(demographicCategory: AttendanceDemographicCategory) => runMutation(onMutate, { operation: "category_set_many", categoryAssignments: activeEntries.filter((entry) => selectedIds.has(entry.id)).map((entry) => ({ entryId: entry.id, expectedRevision: entry.revision, category: demographicCategory })) })} /></div></div> : null}
    <p className="text-xs text-violet-900">Glisser sur une personne d’une autre équipe échange leurs affectations. Déposer sur une équipe ou dans « Sans équipe » déplace une personne. Les commandes de sélection permettent ces actions au clavier et sur écran tactile.</p>
  </section>;
}
