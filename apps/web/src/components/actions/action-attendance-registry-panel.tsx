"use client";

import { useMemo, useRef, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmField, CmmInput } from "@/components/ui/cmm-field";
import { fetchParticipantPage } from "./action-participant-picker-search";
import { labelForUser, type ChatUserOption } from "./action-participant-picker-model";
import { useActionAttendanceRegistry } from "./use-action-attendance-registry";
import { ActionFieldRolesPanel } from "./action-field-roles-panel";
import { ActionRoleAttestationsPanel } from "./action-role-attestations-panel";
import { ActionFormEditorsPanel } from "./action-form-editors-panel";
import { ActionEquipmentNeedsPanel } from "./action-equipment-needs-panel";
import { AttendanceDemographicBadge } from "./attendance-demographic-category";
import { ActionAttendanceTeamsEditor } from "./action-attendance-teams-editor";
import type { AttendanceDemographicCounts } from "@/lib/actions/participation/attendance-demographics";
import type { ActionAttendanceStructureSnapshot, AttendanceRegistryMutationRequest } from "@/lib/actions/participation/attendance-registry-http";

type RegistryMutation = Omit<AttendanceRegistryMutationRequest, "requestId">;

const EMPTY_DEMOGRAPHIC_COUNTS: AttendanceDemographicCounts = { childrenCount: 0, adultCount: 0, retiredCount: 0 };

type AttendanceRegistryMode = "preparation" | "day" | "bilan";

export function ActionAttendanceRegistryEntryPoint({ actionId, mode }: { actionId: string | null | undefined; mode: "preparation" | "bilan" }) {
  if (!actionId) {
    return <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="action-attendance-registry-not-persisted">
      La liste d’appel privée sera accessible après l’enregistrement de l’action. Cette étape ne crée pas l’action automatiquement.
    </p>;
  }
  return <ActionAttendanceRegistryPanel actionId={actionId} mode={mode} />;
}

export function ActionAttendanceRegistryPanel({ actionId, mode, showEquipmentNeeds = true, plannedStructures, expectedTeamCount = 0, participantTotal, onParticipantAdded, onStructureMoved }: { actionId: string; mode: AttendanceRegistryMode; showEquipmentNeeds?: boolean; plannedStructures?: ActionAttendanceStructureSnapshot[]; expectedTeamCount?: number; participantTotal?: number; onParticipantAdded?: (structureKey: string) => void; onStructureMoved?: (sourceStructureKey: string | null, targetStructureKey: string | null) => void }) {
  const { snapshot, loadState, errorMessage, busyKey, mutate, refresh } = useActionAttendanceRegistry(actionId);
  const [label, setLabel] = useState("");
  const [selectedUser, setSelectedUser] = useState<ChatUserOption | null>(null);
  const [accountResults, setAccountResults] = useState<ChatUserOption[]>([]);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const searchSequence = useRef(0);

  const activeEntries = useMemo(() => (snapshot?.entries ?? []).filter((entry) => entry.deleted_at === null), [snapshot]);
  const registrations = snapshot?.registrations ?? [];
  const registrationsWithoutEntry = registrations.filter((registration) =>
    !activeEntries.some((entry) => entry.clerk_user_id === registration.userId),
  );
  const counts = useMemo(() => activeEntries.reduce((total, entry) => ({ ...total, [entry.attendance_status]: total[entry.attendance_status] + 1 }), { unknown: 0, present: 0, absent: 0 }), [activeEntries]);
  if (loadState === "forbidden") return null;

  async function searchAccounts(value: string) {
    const sequence = ++searchSequence.current;
    if (value.trim().length < 2) { setAccountResults([]); setAccountError(null); return; }
    try {
      const page = await fetchParticipantPage("/api/chat/users", value.trim(), 0, undefined, true);
      if (sequence === searchSequence.current) { setAccountResults(page.items); setAccountError(null); }
    } catch (error) {
      if (sequence === searchSequence.current) { setAccountResults([]); setAccountError(error instanceof Error ? error.message : "Recherche indisponible."); }
    }
  }

  async function add(status: "unknown" | "present") {
    if (!label.trim()) return;
    try {
      await mutate({ operation: "add", displayLabel: label.trim(), clerkUserId: selectedUser?.id, attendanceStatus: status });
      setLabel(""); setSelectedUser(null); setAccountResults([]);
    } catch { /* Keep the draft visible for retry. */ }
  }

  const declaredTotal = snapshot?.declared.total;
  const gap = declaredTotal === null || declaredTotal === undefined ? null : declaredTotal - counts.present;
  const demographics = snapshot?.demographics ?? {
    categorized: EMPTY_DEMOGRAPHIC_COUNTS,
    forecastDefaults: EMPTY_DEMOGRAPHIC_COUNTS,
    observed: EMPTY_DEMOGRAPHIC_COUNTS,
  };
  return <div className="space-y-4">{showEquipmentNeeds ? <ActionEquipmentNeedsPanel actionId={actionId} authenticated /> : null}<CmmCard as="section" tone="violet" variant="outlined" size="md" data-testid={`action-attendance-registry-${mode}`}>
    <div className="space-y-4">
      <header><p className="text-xs font-black uppercase tracking-wide text-violet-700">Gestion de l’action</p><h2 className="mt-1 text-xl font-black text-violet-950">{mode === "day" ? "Feuille d’appel" : mode === "preparation" ? "Liste d’appel et personnes attendues" : "Gestion du bilan"}</h2><p className="mt-1 text-sm text-violet-900">Le registre nominatif reste privé et distinct des inscriptions confirmées et des participations finales.</p>{mode === "preparation" ? <p className="mt-1 text-sm text-violet-900">Les inscriptions confirmées apparaissent ici après synchronisation. Une identité ajoutée librement ne crée ni inscription ni compte.</p> : null}</header>
      {loadState === "loading" ? <p role="status" className="text-sm">Chargement du registre…</p> : null}
      {loadState === "error" ? <div role="alert" className="space-y-2 text-sm"><p>Le registre privé est indisponible.</p><CmmButton type="button" size="sm" onClick={() => { void refresh(); }}>Réessayer</CmmButton></div> : null}
      {snapshot ? <>
        <section aria-labelledby="attendance-people-heading" className="space-y-3"><h3 id="attendance-people-heading" className="text-lg font-black text-violet-950">Personnes et présences</h3>
        <dl className="grid grid-cols-3 gap-2 text-center text-sm" aria-label="Compteurs de présence"><div className="rounded-xl bg-slate-50 p-2"><dt>À confirmer</dt><dd className="text-lg font-black">{counts.unknown}</dd></div><div className="rounded-xl bg-emerald-50 p-2"><dt>Présents</dt><dd className="text-lg font-black">{counts.present}</dd></div><div className="rounded-xl bg-amber-50 p-2"><dt>Absents</dt><dd className="text-lg font-black">{counts.absent}</dd></div></dl>
        {mode === "bilan" ? <div className="rounded-xl bg-slate-50 p-3 text-sm"><p><strong>Présents identifiés :</strong> {counts.present}</p><p><strong>Effectif total déclaré :</strong> {declaredTotal ?? "non renseigné"}</p>{snapshot.declared.adults !== null ? <p>Adultes : {snapshot.declared.adults} · Retraités : {snapshot.declared.retired ?? "non renseigné"} · Enfants : {snapshot.declared.children ?? "non renseigné"}</p> : null}{gap !== null ? <p><strong>Écart non rapproché :</strong> {gap}. Un total déclaré ne permet pas d’identifier les personnes anonymes.</p> : <p>Écart non rapproché : non calculable sans effectif total déclaré.</p>}</div> : null}
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" aria-label="Catégories démographiques du registre">
          <h4 className="font-bold text-slate-900">Catégories indiquées dans le registre</h4>
          <div className="flex flex-wrap gap-4 text-sm">
            <span><AttendanceDemographicBadge category="child" /> · {demographics.categorized.childrenCount}</span>
            <span><AttendanceDemographicBadge category="adult" /> · {demographics.categorized.adultCount}</span>
            <span><AttendanceDemographicBadge category="retired" /> · {demographics.categorized.retiredCount}</span>
            {(Object.entries(demographics.forecastDefaults) as Array<[keyof AttendanceDemographicCounts, number]>).filter(([, count]) => count > 0).map(([key, count]) => {
              const category = key === "childrenCount" ? "child" : key === "retiredCount" ? "retired" : "adult";
              return <span key={key} className="text-slate-600"><AttendanceDemographicBadge category={category} forecastDefault /> · {count} emplacement(s)</span>;
            })}
          </div>
          {mode === "bilan" ? <div className="border-t border-slate-200 pt-2 text-sm"><strong>Présents par catégorie indiquée :</strong> Enfants {demographics.observed.childrenCount} · Adultes {demographics.observed.adultCount} · Retraités {demographics.observed.retiredCount}</div> : null}
        </section>
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3" aria-label="Ajouter une personne au registre">
          <CmmField label="Identité" hint="Saisissez un libellé minimal. Évitez les données médicales, coordonnées ou informations inutiles, surtout pour les mineurs. Vous pouvez rechercher un compte (facultatif) ; le lien n’est créé qu’après une sélection explicite."><CmmInput value={label} maxLength={160} autoComplete="off" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void add("unknown"); } }} onChange={(event) => { setLabel(event.target.value); setSelectedUser(null); void searchAccounts(event.target.value); }} /></CmmField>
          {selectedUser ? <p className="text-sm">Compte choisi : {labelForUser(selectedUser)} <button type="button" className="underline" onClick={() => setSelectedUser(null)}>Retirer</button></p> : null}
          {accountError ? <p role="alert" className="text-sm text-amber-800">{accountError}</p> : null}
          {accountResults.length ? <ul className="max-h-36 space-y-1 overflow-y-auto rounded-xl border p-2" aria-label="Résultats des comptes">{accountResults.map((user) => <li key={user.id}><button type="button" className="min-h-10 w-full rounded-lg px-2 text-left hover:bg-violet-50 focus-visible:outline focus-visible:outline-2" onClick={() => { setSelectedUser(user); setLabel(labelForUser(user)); setAccountResults([]); }}>{labelForUser(user)} — utiliser ce compte</button></li>)}</ul> : null}
          <div className="flex flex-wrap gap-2"><CmmButton type="button" tone="primary" disabled={!label.trim() || Boolean(busyKey)} onClick={() => { void add("unknown"); }}>Ajouter à la liste</CmmButton><CmmButton type="button" disabled={!label.trim() || !snapshot.canMarkPresent || Boolean(busyKey)} onClick={() => { void add("present"); }}>Ajouter comme présent</CmmButton></div>
        </section>
        <CmmField label="Rechercher dans la liste"><CmmInput value={filter} onChange={(event) => setFilter(event.target.value)} /></CmmField>
        <ActionAttendanceTeamsEditor entries={activeEntries} teams={snapshot.teams ?? []} structures={plannedStructures ?? snapshot.structures ?? []} expectedTeamCount={expectedTeamCount} participantTotal={participantTotal ?? activeEntries.length} filter={filter} canMarkPresent={snapshot.canMarkPresent} busyKey={busyKey} errorMessage={errorMessage} onMutate={async (mutation: RegistryMutation) => { const result = await mutate(mutation); if (mutation.operation === "member_add" && mutation.structureKey) onParticipantAdded?.(mutation.structureKey); if (mutation.operation === "assign_structure") onStructureMoved?.(mutation.sourceStructureKey ?? null, mutation.structureKey ?? null); return result; }} />
        {registrationsWithoutEntry.length ? <div className="space-y-2 rounded-xl border border-sky-100 bg-sky-50/50 p-3"><h4 className="font-bold text-sky-950">Inscriptions sans identité d’appel liée</h4><ul className="space-y-1 text-sm">{registrationsWithoutEntry.map((registration) => <li key={registration.userId} className="break-all">Compte Clerk · {registration.userId} · {registration.status === "confirmed" ? "Inscription confirmée" : registration.status === "pending" ? "Inscription à confirmer" : "Inscription annulée"}</li>)}</ul><p className="text-xs text-slate-700">Ces lignes restent des inscriptions existantes. Les afficher ne crée aucune entrée de présence.</p></div> : null}
        <p className="text-xs text-slate-600">« Retirer de la liste » est une suppression logique, auditée jusqu’à l’échéance de rétention. L’effacement définitif suit la politique de conservation ou une demande RGPD traitée par le canal officiel.</p>
        </section>
        <details className="rounded-2xl border border-violet-100 p-3"><summary className="cursor-pointer font-bold text-violet-950">Transfert historique d’organisation</summary><div className="mt-3"><ActionFieldRolesPanel actionId={actionId} transfersOnly /></div></details>
        {mode === "bilan" ? <details className="rounded-2xl border border-violet-100 p-3"><summary className="cursor-pointer font-bold text-violet-950">Attestations des missions</summary><div className="mt-3"><ActionRoleAttestationsPanel actionId={actionId} /></div></details> : null}
        <details className="rounded-2xl border border-violet-100 p-3"><summary className="cursor-pointer font-bold text-violet-950">Privilèges</summary><div className="mt-3"><ActionFormEditorsPanel actionId={actionId} /></div></details>
        {errorMessage ? <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{errorMessage}</p> : null}
      </> : null}
    </div>
  </CmmCard></div>;
}
