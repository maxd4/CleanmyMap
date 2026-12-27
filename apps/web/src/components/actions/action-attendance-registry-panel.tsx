"use client";

import { useMemo, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmField, CmmInput } from "@/components/ui/cmm-field";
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

export function ActionAttendanceRegistryPanel({ actionId, mode, showEquipmentNeeds = true, plannedStructures, expectedTeamCount = 0, participantTotal, onParticipantAdded }: { actionId: string; mode: AttendanceRegistryMode; showEquipmentNeeds?: boolean; plannedStructures?: ActionAttendanceStructureSnapshot[]; expectedTeamCount?: number; participantTotal?: number; onParticipantAdded?: (structureKey: string) => void }) {
  const { snapshot, loadState, errorMessage, busyKey, mutate, refresh } = useActionAttendanceRegistry(actionId);

  const activeEntries = useMemo(() => (snapshot?.entries ?? []).filter((entry) => entry.deleted_at === null), [snapshot]);
  const counts = useMemo(() => activeEntries.reduce((total, entry) => ({ ...total, [entry.attendance_status]: total[entry.attendance_status] + 1 }), { unknown: 0, present: 0, absent: 0 }), [activeEntries]);
  if (loadState === "forbidden") return null;

  const declaredTotal = snapshot?.declared.total;
  const gap = declaredTotal === null || declaredTotal === undefined ? null : declaredTotal - counts.present;
  const demographics = snapshot?.demographics ?? {
    categorized: EMPTY_DEMOGRAPHIC_COUNTS,
    forecastDefaults: EMPTY_DEMOGRAPHIC_COUNTS,
    observed: EMPTY_DEMOGRAPHIC_COUNTS,
  };
  return <div className="space-y-4">{showEquipmentNeeds ? <ActionEquipmentNeedsPanel actionId={actionId} authenticated /> : null}<CmmCard as="section" tone="violet" variant="outlined" size="md" data-testid={`action-attendance-registry-${mode}`}>
    <div className="space-y-4">
      <header><p className="text-xs font-black uppercase tracking-wide text-violet-700">Gestion de l’action</p><h2 className="mt-1 text-xl font-black text-violet-950">{mode === "day" ? "Feuille d’appel" : mode === "preparation" ? "Liste d’appel et personnes attendues" : "Gestion du bilan"}</h2><p className="mt-1 text-sm text-violet-900">Cette liste de présences est privée et séparée des inscriptions à l’action.</p>{mode === "preparation" ? <p className="mt-1 text-sm text-violet-900">Les personnes inscrites apparaissent ici après mise à jour. Ajouter un nom à la liste ne l’inscrit pas à l’action.</p> : null}</header>
      {loadState === "loading" ? <p role="status" className="text-sm">Chargement du registre…</p> : null}
      {loadState === "error" ? <div role="alert" className="space-y-2 text-sm"><p>Le registre privé est indisponible.</p><CmmButton type="button" size="sm" onClick={() => { void refresh(); }}>Réessayer</CmmButton></div> : null}
      {snapshot ? <>
        <section aria-labelledby="attendance-people-heading" className="space-y-3"><h3 id="attendance-people-heading" className="text-lg font-black text-violet-950">Personnes et présences</h3>
        <AttendanceRegistrySummary counts={counts} declaredTotal={declaredTotal} declared={snapshot.declared} gap={gap} demographics={demographics} mode={mode} />
        <AttendanceRegistryRoster snapshot={snapshot} entries={activeEntries} plannedStructures={plannedStructures} expectedTeamCount={expectedTeamCount} participantTotal={participantTotal} busyKey={busyKey} errorMessage={errorMessage} onParticipantAdded={onParticipantAdded} mutate={mutate} />
        <p className="text-xs text-slate-600">Le retrait de la liste est conservé pendant la durée prévue. Pour demander l’effacement définitif, utilisez le canal RGPD officiel.</p>
        </section>
        <details className="rounded-2xl border border-violet-100 p-3"><summary className="cursor-pointer font-bold text-violet-950">Transfert historique d’organisation</summary><div className="mt-3"><ActionFieldRolesPanel actionId={actionId} transfersOnly /></div></details>
        {mode === "bilan" ? <details className="rounded-2xl border border-violet-100 p-3"><summary className="cursor-pointer font-bold text-violet-950">Attestations des missions</summary><div className="mt-3"><ActionRoleAttestationsPanel actionId={actionId} /></div></details> : null}
        <details className="rounded-2xl border border-violet-100 p-3"><summary className="cursor-pointer font-bold text-violet-950">Privilèges</summary><div className="mt-3"><ActionFormEditorsPanel actionId={actionId} /></div></details>
        {errorMessage ? <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{errorMessage}</p> : null}
      </> : null}
    </div>
  </CmmCard></div>;
}

function AttendanceRegistrySummary({ counts, declaredTotal, declared, gap, demographics, mode }: {
  counts: { unknown: number; present: number; absent: number };
  declaredTotal: number | null | undefined;
  declared: { adults: number | null; retired: number | null; children: number | null };
  gap: number | null;
  demographics: { categorized: AttendanceDemographicCounts; forecastDefaults: AttendanceDemographicCounts; observed: AttendanceDemographicCounts };
  mode: AttendanceRegistryMode;
}) {
  return <>
    <dl className="grid grid-cols-3 gap-2 text-center text-sm" aria-label="Compteurs de présence"><div className="rounded-xl bg-slate-50 p-2"><dt>À confirmer</dt><dd className="text-lg font-black">{counts.unknown}</dd></div><div className="rounded-xl bg-emerald-50 p-2"><dt>Présents</dt><dd className="text-lg font-black">{counts.present}</dd></div><div className="rounded-xl bg-amber-50 p-2"><dt>Absents</dt><dd className="text-lg font-black">{counts.absent}</dd></div></dl>
    {mode === "bilan" ? <div className="rounded-xl bg-slate-50 p-3 text-sm"><p><strong>Présences notées :</strong> {counts.present}</p><p><strong>Total déclaré :</strong> {declaredTotal ?? "non renseigné"}</p>{declared.adults !== null ? <p>Adultes : {declared.adults} · Retraités : {declared.retired ?? "non renseigné"} · Enfants : {declared.children ?? "non renseigné"}</p> : null}{gap !== null ? <p><strong>Différence avec le total déclaré :</strong> {gap}. Le total déclaré ne donne pas les noms.</p> : <p>Différence indisponible : total déclaré non renseigné.</p>}</div> : null}
    <AttendanceRegistryDemographics demographics={demographics} mode={mode} />
  </>;
}

function AttendanceRegistryDemographics({ demographics, mode }: { demographics: AttendanceRegistrySummaryProps["demographics"]; mode: AttendanceRegistryMode }) {
  return <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" aria-label="Catégories démographiques du registre">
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
  </section>;
}

type AttendanceRegistrySummaryProps = Parameters<typeof AttendanceRegistrySummary>[0];

function UnlistedRegistrations({ registrations }: { registrations: Array<{ userId: string; status: string }> }) {
  if (!registrations.length) return null;
  return <div className="space-y-2 rounded-xl border border-sky-100 bg-sky-50/50 p-3"><h4 className="font-bold text-sky-950">Personnes inscrites non ajoutées à la liste des présences</h4><ul className="space-y-1 text-sm">{registrations.map((registration) => <li key={registration.userId} className="break-all">Compte participant · {registration.userId} · {registration.status === "confirmed" ? "Inscription confirmée" : registration.status === "pending" ? "Inscription à confirmer" : "Inscription annulée"}</li>)}</ul><p className="text-xs text-slate-700">L’inscription est déjà enregistrée. La présence n’est pas encore notée.</p></div>;
}

type AttendanceRegistrySnapshot = NonNullable<ReturnType<typeof useActionAttendanceRegistry>["snapshot"]>;

function AttendanceRegistryRoster({ snapshot, entries, plannedStructures, expectedTeamCount, participantTotal, busyKey, errorMessage, onParticipantAdded, mutate }: {
  snapshot: AttendanceRegistrySnapshot;
  entries: AttendanceRegistrySnapshot["entries"];
  plannedStructures?: ActionAttendanceStructureSnapshot[];
  expectedTeamCount: number;
  participantTotal?: number;
  busyKey: string | null;
  errorMessage: string | null;
  onParticipantAdded?: (structureKey: string) => void;
  mutate: ReturnType<typeof useActionAttendanceRegistry>["mutate"];
}) {
  const [label, setLabel] = useState("");
  const [filter, setFilter] = useState("");
  const registrationsWithoutEntry = (snapshot.registrations ?? []).filter((registration) =>
    !entries.some((entry) => entry.clerk_user_id === registration.userId),
  );

  async function add(status: "unknown" | "present") {
    if (!label.trim()) return;
    try {
      await mutate({ operation: "add", displayLabel: label.trim(), attendanceStatus: status });
      setLabel("");
    } catch { /* Keep the draft visible for retry. */ }
  }

  return <>
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3" aria-label="Ajouter une personne au registre">
      <CmmField label="Identité" hint="Saisissez un libellé minimal. Évitez les données sensibles, surtout pour les mineurs. Le bénévole peut réclamer sa participation après la collecte."><CmmInput value={label} maxLength={160} autoComplete="off" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void add("unknown"); } }} onChange={(event) => { setLabel(event.target.value); }} /></CmmField>
      <div className="flex flex-wrap gap-2"><CmmButton type="button" tone="primary" disabled={!label.trim() || Boolean(busyKey)} onClick={() => { void add("unknown"); }}>Ajouter à la liste</CmmButton><CmmButton type="button" disabled={!label.trim() || !snapshot.canMarkPresent || Boolean(busyKey)} onClick={() => { void add("present"); }}>Ajouter comme présent</CmmButton></div>
    </section>
    <CmmField label="Rechercher dans la liste"><CmmInput value={filter} onChange={(event) => setFilter(event.target.value)} /></CmmField>
    <ActionAttendanceTeamsEditor entries={entries} teams={snapshot.teams ?? []} structures={plannedStructures ?? snapshot.structures ?? []} expectedTeamCount={expectedTeamCount} participantTotal={participantTotal ?? entries.length} filter={filter} canMarkPresent={snapshot.canMarkPresent} busyKey={busyKey} errorMessage={errorMessage} onMutate={async (mutation: RegistryMutation) => { const result = await mutate(mutation); if (mutation.operation === "member_add" && mutation.structureKey) onParticipantAdded?.(mutation.structureKey); return result; }} />
    <UnlistedRegistrations registrations={registrationsWithoutEntry} />
  </>;
}
