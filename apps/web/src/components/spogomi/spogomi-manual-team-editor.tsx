"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ArrowRightLeft, Crown, LockKeyhole, MoreVertical, Plus, UserRound, Users } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import type { WorkspaceData } from "./spogomi-preparation-workspace-contract";
import type { SpogomiCompositionDraft, DraftParticipant, DraftTeam } from "./spogomi-composition-draft";
import { SpogomiTeamRefereeSlot } from "./spogomi-team-referee-slot";
import { filterSpogomiTeamReadiness, projectSpogomiTeamReadiness, type SpogomiTeamReadinessFilter, type SpogomiTeamReadinessItem } from "@/lib/spogomi/team-readiness";

type Props = {
  data: WorkspaceData; draft: SpogomiCompositionDraft; activeDivisionId: string | null; divisionType: "casual" | "world_cup"; busy: boolean;
  compositionEditable: boolean; compositionEligibilityWarning: string; identityCodes: Record<string, string>; issueIdentityCode: (id: string) => Promise<void>;
  onCreateTeam: (name: string) => void; onCreatePlace: (label: string) => void; onRenameTeam: (id: string, name: string, leaderParticipantId?: string | null) => void;
  onChangePrivateLabel: (id: string, label: string) => void; onAssignParticipant: (id: string, teamId: string | null) => void;
  onAssignParticipants?: (ids: string[], teamId: string | null) => void;
  onAssignTeamReferee?: (teamId: string, divisionId: string, refereeClerkId: string) => void; onRevokeTeamReferee?: (teamId: string, divisionId: string) => void;
};

const FILTERS: Array<[SpogomiTeamReadinessFilter, string]> = [["all", "Toutes"], ["validated", "Validées"], ["awaiting", "À valider"], ["incomplete", "Incomplètes"], ["without_referee", "Sans arbitre"]];
const STATUS: Record<SpogomiTeamReadinessItem["label"], string> = { validated: "Validée", awaiting: "À valider", incomplete: "Incomplète", needs_review: "À examiner", unavailable: "Données indisponibles", informational: "Indicateurs · Casual", draft: "Brouillon" };
const label = (p: DraftParticipant) => p.display_name?.trim() || "Place à identifier";
type Assignment = { participantIds: string[]; teamId: string | null };

function maxTeamSize(props: Props): number | null {
  if (props.divisionType === "world_cup") return 3;
  return props.data.divisions.find((division) => division.id === props.activeDivisionId)?.team_size_config?.casual?.maxMembers ?? props.data.event.team_size_config?.casual?.maxMembers ?? null;
}

function projectedTeamSize(props: Props, teamId: string, movingIds: string[]) {
  const moving = new Set(movingIds);
  return props.draft.participants.filter((participant) => participant.team_id === teamId && !moving.has(participant.id)).length
    + movingIds.filter((id) => props.draft.participants.find((participant) => participant.id === id)?.team_id !== teamId).length;
}

function TeamMember({ person, team, props, selected, onToggle, requestAssignment }: {
  person: DraftParticipant; team: DraftTeam; props: Props; selected: boolean; onToggle: (id: string, value: boolean) => void; requestAssignment: (assignment: Assignment) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(person.display_name ?? "");
  const locked = !team.id.startsWith("local-team-") && team.composition_state !== "draft";
  const disabled = props.busy || !props.compositionEditable || locked || person.composition_eligible === false || props.data.collectiveCompositionProtectionAvailable === false;
  const selectableTeams = props.draft.teams.filter((candidate) => candidate.id.startsWith("local-team-") || candidate.composition_state === "draft");
  const max = maxTeamSize(props);
  return <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg bg-white px-2 py-2 text-sm">
    {!locked ? <input type="checkbox" aria-label={`Sélectionner ${label(person)} pour une affectation groupée`} checked={selected} disabled={disabled} onChange={(event) => onToggle(person.id, event.target.checked)} className="size-4 accent-emerald-700" /> : null}
    <UserRound size={16} className="shrink-0 text-slate-500" aria-hidden="true" />
    {editing ? <input aria-label={`Libellé privé de ${label(person)}`} className="min-w-0 flex-1 rounded border p-1" value={value} maxLength={160} onChange={(event) => setValue(event.target.value)} /> : <span className="min-w-0 flex-1 truncate font-semibold">{label(person)}</span>}
    {team.leaderParticipantId === person.id ? <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950"><Crown size={13} aria-hidden="true" /> Chef</span> : null}
    <span className="text-xs text-slate-500">{person.account_link_status === "verified" ? "Identité ✓" : "Identité à vérifier"}</span>
    {person.account_link_status !== "verified" && !person.clientKey ? <button type="button" className="min-h-9 rounded px-2 text-xs font-bold text-emerald-800 underline" disabled={props.busy} onClick={() => void props.issueIdentityCode(person.id)}>Code de liaison</button> : null}
    {props.identityCodes[person.id] ? <span className="rounded bg-emerald-50 px-2 font-mono text-xs" aria-label="Code de liaison privé">{props.identityCodes[person.id]}</span> : null}
    {locked || !props.compositionEditable ? null : editing ? <><button type="button" className="min-h-9 rounded px-2 text-xs font-bold underline" disabled={!value.trim()} onClick={() => { props.onChangePrivateLabel(person.id, value); setEditing(false); }}>Appliquer</button><button type="button" className="min-h-9 rounded px-2 text-xs underline" onClick={() => { setValue(person.display_name ?? ""); setEditing(false); }}>Annuler</button></> : <button type="button" className="min-h-9 rounded px-2 text-xs text-slate-600 underline" disabled={disabled} onClick={() => setEditing(true)}>Modifier</button>}
    <label className="inline-flex min-w-32 items-center gap-1 text-xs text-slate-600"><ArrowRightLeft size={14} aria-hidden="true" /><span className="sr-only">Déplacer {label(person)}</span><select aria-label={`Déplacer ${label(person)} vers une équipe`} value={person.team_id ?? ""} disabled={disabled} onChange={(event) => requestAssignment({ participantIds: [person.id], teamId: event.target.value || null })} className="min-h-9 min-w-0 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 disabled:bg-slate-100"><option value="">Sans équipe</option>{selectableTeams.map((candidate) => { const projected = projectedTeamSize(props, candidate.id, [person.id]); const capacityExceeded = max !== null && projected > max; return <option key={candidate.id} value={candidate.id} disabled={capacityExceeded && candidate.id !== person.team_id}>{candidate.public_name}{capacityExceeded && candidate.id !== person.team_id ? " · complète" : ""}</option>; })}</select></label>
    {person.collectiveApplicationIds?.length ? <span className="inline-flex items-center gap-1 rounded bg-violet-50 px-2 py-1 text-[10px] text-violet-950"><LockKeyhole size={12} aria-hidden="true" /> Sélectionnée</span> : null}
  </div>;
}

function TeamCard({ team, members, props, readiness, min, max, selected, onToggle, requestAssignment }: {
  team: DraftTeam; members: DraftParticipant[]; props: Props; readiness: SpogomiTeamReadinessItem; min: number | null; max: number | null; selected: Set<string>; onToggle: (id: string, value: boolean) => void; requestAssignment: (assignment: Assignment) => void;
}) {
  const [name, setName] = useState(team.public_name);
  const locked = !team.id.startsWith("local-team-") && team.composition_state !== "draft";
  const saved = readiness.persisted;
  const evidence = props.data.teamReadiness?.teams.find((item) => item.teamId === team.id)?.validation;
  const selectedApplicationIds = [...new Set(members.flatMap((member) => member.collectiveApplicationIds ?? []))];
  const overSize = props.divisionType === "world_cup" ? members.length > 3 : (max !== null && members.length > max) || (min !== null && members.length < min);
  return <article className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm" aria-label={`${team.public_name}, ${members.length} compétiteurs`}>
    <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/80 p-3">
      <Users size={18} className="shrink-0 text-emerald-700" aria-hidden="true" />
      <label className="min-w-0 flex-1"><span className="sr-only">Nom public de l’équipe {team.team_number}</span><input aria-label={`Nom public de l’équipe ${team.team_number}`} className="w-full min-w-0 rounded-md border border-transparent bg-transparent px-1 py-1 font-extrabold focus:border-emerald-700 focus:bg-white" maxLength={60} value={name} disabled={props.busy || !props.compositionEditable || locked} onChange={(event) => setName(event.target.value)} onBlur={() => { if (name.trim() && name !== team.public_name) props.onRenameTeam(team.id, name); else setName(team.public_name); }} /></label>
      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${readiness.label === "validated" ? "bg-emerald-100 text-emerald-900" : readiness.label === "awaiting" ? "bg-amber-100 text-amber-950" : "bg-slate-100 text-slate-700"}`}>{STATUS[readiness.label]}</span>
      <span className="whitespace-nowrap rounded-full bg-white px-2 py-1 text-xs font-bold text-slate-700">{members.length}/{props.divisionType === "world_cup" ? 3 : max ?? "∞"}</span>
      <details className="relative"><summary className="flex size-10 cursor-pointer list-none items-center justify-center rounded-lg hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600" aria-label={`Options ${team.public_name}`}><MoreVertical size={18} aria-hidden="true" /></summary><div className="absolute right-0 z-10 mt-1 w-64 rounded-lg border bg-white p-2 text-sm shadow-lg"><p className="px-2 py-1 font-bold">Détails de validation</p>{readiness.reasons.length ? readiness.reasons.map((reason) => <p key={reason} className="px-2 py-1 text-xs text-slate-700">{reason}</p>) : <p className="px-2 py-1 text-xs text-slate-600">{saved ? "Aucun motif de blocage." : "Les données serveur seront évaluées après enregistrement."}</p>}{overSize ? <p className="px-2 py-1 text-xs font-semibold text-amber-900">Composition hors capacité ou bornes configurées.</p> : null}{selectedApplicationIds.length ? <p className="px-2 py-1 text-xs font-semibold text-violet-900">Roster issu de {selectedApplicationIds.length} candidature(s) sélectionnée(s). Toute réaffectation demande une confirmation explicite.</p> : null}</div></details>
    </header>
    <div className="space-y-2 p-3">
      {props.divisionType === "world_cup" ? <div className="flex flex-wrap gap-1 text-[10px] font-semibold" aria-label="Indicateurs de validation persistés"><span className="rounded bg-slate-100 px-2 py-1">Identités {evidence ? `${evidence.verifiedIdentityCount ?? 0}/3` : "indisponibles"}</span><span className="rounded bg-slate-100 px-2 py-1">Quiz {evidence ? `${evidence.quizProofCount}/3` : "indisponibles"}</span><span className="rounded bg-slate-100 px-2 py-1">Défi {evidence?.teamChallengeDecision ?? "indisponible"}</span><span className="rounded bg-slate-100 px-2 py-1">Arbitre {evidence?.teamRefereeStatus ?? "indisponible"}</span></div> : null}
      {members.map((person) => <TeamMember key={person.id} person={person} team={team} props={props} selected={selected.has(person.id)} onToggle={onToggle} requestAssignment={requestAssignment} />)}
      {members.length < (props.divisionType === "world_cup" ? 3 : max ?? Number.POSITIVE_INFINITY) ? <p className="px-2 text-xs italic text-slate-500">{props.divisionType === "world_cup" ? `Place disponible · ${3 - members.length}` : `Places disponibles · ${max === null ? "sans plafond configuré" : Math.max(0, max - members.length)}`}</p> : null}
      {props.compositionEditable && !locked ? <label className="block border-t border-slate-100 pt-2 text-xs font-bold">Chef d’équipe <span className="font-normal text-slate-500">(facultatif, distinct de l’arbitre)</span><select disabled={props.data.teamLeaderAvailable === false || props.busy} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal disabled:bg-slate-100" aria-label={`Chef d’équipe ${team.public_name}`} value={team.leaderParticipantId ?? ""} onChange={(event) => props.onRenameTeam(team.id, name, event.target.value || null)}><option value="">{props.data.teamLeaderAvailable === false ? "Disponible après activation de la migration" : "Aucun chef désigné"}</option>{members.map((person) => <option value={person.id} key={person.id}>{label(person)}</option>)}</select></label> : null}
      <div className="border-t border-slate-100 pt-2"><SpogomiTeamRefereeSlot teamId={team.id} teamName={team.public_name} divisionId={team.division_id} divisionType={props.divisionType} status={props.data.teamReferees?.find((referee) => referee.teamId === team.id)?.status ?? "to_assign"} refereeDisplayName={props.data.teamReferees?.find((referee) => referee.teamId === team.id)?.refereeDisplayName ?? null} refereeClerkId={props.data.teamReferees?.find((referee) => referee.teamId === team.id)?.refereeClerkId ?? null} conflictReason={props.data.teamReferees?.find((referee) => referee.teamId === team.id)?.conflictReason ?? null} showIdentity editable={Boolean(props.onAssignTeamReferee)} busy={props.busy} candidates={props.data.refereeCandidates ?? []} onAssign={props.onAssignTeamReferee ? (id) => props.onAssignTeamReferee?.(team.id, team.division_id, id) : undefined} onRevoke={props.onRevokeTeamReferee ? () => props.onRevokeTeamReferee?.(team.id, team.division_id) : undefined} /></div>
    </div>
  </article>;
}

export function SpogomiManualTeamEditor(props: Props) {
  const [query, setQuery] = useState(""); const [teamQuery, setTeamQuery] = useState(""); const [selectedIds, setSelectedIds] = useState<string[]>([]); const [targetTeam, setTargetTeam] = useState(""); const [filter, setFilter] = useState<SpogomiTeamReadinessFilter>("all"); const [name, setName] = useState(""); const [place, setPlace] = useState(""); const [pendingAssignment, setPendingAssignment] = useState<Assignment | null>(null);
  const { teams, participants } = props.draft;
  const division = props.data.divisions.find((candidate) => candidate.id === props.activeDivisionId); const min = division?.team_size_config?.casual?.minMembers ?? props.data.event.team_size_config?.casual?.minMembers ?? null; const max = maxTeamSize(props);
  const readiness = projectSpogomiTeamReadiness({ divisionType: props.divisionType, teams: teams.map((team) => ({ id: team.id, currentCompetitorIds: participants.filter((participant) => participant.team_id === team.id && participant.registration_status === "registered").map((participant) => participant.id) })), persisted: props.data.teamReadiness ?? null, refereeAssignments: props.data.teamReferees ?? [], casualMinimumMembers: min });
  const filtered = filterSpogomiTeamReadiness(teams, readiness.items, filter).filter((team) => team.public_name.toLocaleLowerCase().includes(teamQuery.toLocaleLowerCase()));
  const free = participants.filter((participant) => !participant.team_id && participant.composition_eligible !== false && (!query || `${label(participant)} ${participant.external_reference ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const selected = useMemo(() => new Set(selectedIds.filter((id) => participants.some((participant) => participant.id === id))), [participants, selectedIds]);
  const selectedArray = [...selected];
  const maxCount = (teamId: string, movingIds: string[]) => max === null || projectedTeamSize(props, teamId, movingIds) <= max;
  const applyAssignment = (assignment: Assignment) => {
    if (props.data.collectiveCompositionProtectionAvailable === false) return;
    const collectiveMembers = participants.filter((participant) => assignment.participantIds.includes(participant.id) && participant.collectiveApplicationIds?.length);
    if (collectiveMembers.length) setPendingAssignment(assignment);
    else {
      if (props.onAssignParticipants) props.onAssignParticipants(assignment.participantIds, assignment.teamId);
      else assignment.participantIds.forEach((id) => props.onAssignParticipant(id, assignment.teamId));
      setSelectedIds((ids) => ids.filter((id) => !assignment.participantIds.includes(id)));
    }
  };
  const confirmAssignment = () => {
    if (!pendingAssignment) return;
    if (props.onAssignParticipants) props.onAssignParticipants(pendingAssignment.participantIds, pendingAssignment.teamId);
    else pendingAssignment.participantIds.forEach((id) => props.onAssignParticipant(id, pendingAssignment.teamId));
    setSelectedIds((ids) => ids.filter((id) => !pendingAssignment.participantIds.includes(id)));
    setPendingAssignment(null);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (name.trim()) { props.onCreateTeam(name.trim()); setName(""); } };
  return <section aria-label="Former les équipes" className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 sm:p-4">
    <header><h3 className="text-lg font-black text-emerald-950">Former les équipes</h3><p className="mt-1 text-sm text-emerald-900">Les affectations restent locales jusqu’à Enregistrer. Les équipes verrouillées et les places non éligibles sont protégées.</p></header>
    {props.data.collectiveCompositionProtectionAvailable === false ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Les liens aux candidatures sélectionnées sont indisponibles. Les déplacements sont suspendus pour éviter de modifier un roster protégé.</p> : null}
    <div className="flex flex-wrap items-end gap-2"><form onSubmit={submit} className="flex min-w-[15rem] flex-1 gap-2"><label className="min-w-0 flex-1 text-xs font-bold">Nouvelle équipe<input className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal" aria-label="Nom public de la nouvelle équipe" value={name} onChange={(event) => setName(event.target.value)} placeholder="Nom d’équipe" maxLength={60} disabled={props.busy || !props.compositionEditable} /></label><CmmButton type="submit" tone="primary" disabled={!name.trim() || props.busy || !props.compositionEditable}><span className="inline-flex items-center gap-2"><Plus size={16} aria-hidden="true" />Créer</span></CmmButton></form><form className="flex min-w-[15rem] flex-1 gap-2" onSubmit={(event) => { event.preventDefault(); if (place.trim()) { props.onCreatePlace(place.trim()); setPlace(""); } }}><label className="min-w-0 flex-1 text-xs font-bold">Ajout manuel<input className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal" aria-label="Ajouter un participant" value={place} onChange={(event) => setPlace(event.target.value)} placeholder="Place, sans compte Clerk" maxLength={160} /></label><CmmButton type="submit" tone="secondary" disabled={!place.trim() || props.busy || !props.compositionEditable}>Ajouter</CmmButton></form></div>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filtres de validation des équipes">{FILTERS.map(([key, text]) => { const countKey = key === "without_referee" ? "withoutReferee" : key; return <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)} className={`min-h-9 rounded-full border px-3 text-xs font-bold ${filter === key ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 bg-white text-slate-800"}`}>{text} ({readiness.counts[countKey as keyof typeof readiness.counts]})</button>; })}</div>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(17rem,0.8fr)_minmax(0,2fr)]">
      <aside className="rounded-xl border border-slate-200 bg-white p-3" aria-label={`Participants sans équipe (${free.length})`}><h4 className="font-black">Participants sans équipe <span className="text-slate-500">({participants.filter((participant) => !participant.team_id).length})</span></h4><label className="mt-2 block"><span className="sr-only">Rechercher un participant</span><input aria-label="Rechercher un participant" className="w-full rounded-lg border border-slate-300 p-2 text-sm" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher…" /></label><div className="mt-2 max-h-[34rem] space-y-1 overflow-y-auto">{free.map((participant) => <label key={participant.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 hover:bg-emerald-50"><input type="checkbox" checked={selected.has(participant.id)} onChange={(event) => setSelectedIds((ids) => event.target.checked ? [...new Set([...ids, participant.id])] : ids.filter((id) => id !== participant.id))} disabled={props.busy || !props.compositionEditable || props.data.collectiveCompositionProtectionAvailable === false} className="size-4 accent-emerald-700" /><UserRound size={16} className="text-slate-500" aria-hidden="true" /><span className="min-w-0 flex-1 truncate text-sm font-semibold">{label(participant)}</span><span className="text-[10px] text-slate-500">{participant.account_link_status === "verified" ? "ID ✓" : "ID …"}</span></label>)}</div>{participants.some((participant) => !participant.team_id && participant.composition_eligible === false) ? <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">Certaines places ne sont pas éligibles. Résolution organisateur requise.</p> : null}<div className="mt-3 border-t pt-3"><label className="block text-xs font-bold">Affecter la sélection à<select className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal" aria-label="Affecter la sélection à une équipe" value={targetTeam} onChange={(event) => setTargetTeam(event.target.value)}><option value="">Choisir une équipe</option>{teams.filter((team) => team.id.startsWith("local-team-") || team.composition_state === "draft").map((team) => { const full = !maxCount(team.id, selectedArray); return <option key={team.id} value={team.id} disabled={full}>{team.public_name} ({participants.filter((participant) => participant.team_id === team.id).length}{max !== null ? `/${max}` : ""}){full ? " · complète" : ""}</option>; })}</select></label><CmmButton className="mt-2 w-full" tone="primary" disabled={!targetTeam || selectedArray.length === 0 || !maxCount(targetTeam, selectedArray) || props.busy || !props.compositionEditable || props.data.collectiveCompositionProtectionAvailable === false} onClick={() => applyAssignment({ participantIds: selectedArray, teamId: targetTeam })}>{`Affecter (${selectedArray.length})`}</CmmButton><p className="mt-1 text-xs text-slate-600">Les participants sélectionnés dans les cartes sont inclus.</p></div></aside>
      <div className="min-w-0"><label className="mb-3 block"><span className="sr-only">Rechercher une équipe</span><input aria-label="Rechercher une équipe" className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm" value={teamQuery} onChange={(event) => setTeamQuery(event.target.value)} placeholder="Rechercher une équipe…" /></label><div className="grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">{filtered.map((team) => <TeamCard key={`${team.id}-${team.public_name}`} team={team} members={participants.filter((participant) => participant.team_id === team.id)} props={props} readiness={readiness.items.find((item) => item.teamId === team.id)!} min={min} max={max} selected={selected} onToggle={(id, value) => setSelectedIds((ids) => value ? [...new Set([...ids, id])] : ids.filter((candidate) => candidate !== id))} requestAssignment={applyAssignment} />)}{!filtered.length ? <p className="rounded-lg border border-dashed bg-white p-4 text-sm text-slate-600">Aucune équipe ne correspond à ce filtre.</p> : null}</div></div>
    </div>
    {pendingAssignment ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="alertdialog" aria-modal="true" aria-labelledby="spogomi-selection-move-title" aria-describedby="spogomi-selection-move-description"><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl"><h4 id="spogomi-selection-move-title" className="text-lg font-black text-slate-950">Confirmer la modification du roster sélectionné</h4><p id="spogomi-selection-move-description" className="mt-2 text-sm text-slate-700">Cette affectation change la composition créée après une candidature sélectionnée. L’action sera enregistrée dans le brouillon de l’organisateur. Vérifiez que cette modification est autorisée avant de continuer.</p><div className="mt-4 flex flex-wrap justify-end gap-2"><CmmButton type="button" tone="secondary" onClick={() => setPendingAssignment(null)}>Annuler</CmmButton><CmmButton type="button" tone="primary" onClick={confirmAssignment}>Confirmer l’affectation</CmmButton></div></div></div> : null}
  </section>;
}
