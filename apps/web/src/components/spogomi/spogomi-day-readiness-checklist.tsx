import { CmmCard } from "@/components/ui/cmm-card";
import {
  computeSpogomiTeamRefereeReadiness,
  type SpogomiTeamRefereePrivateProjection,
} from "@/lib/spogomi/team-referees";

type ReadinessProps = {
  event: { location_label: string; starts_at: string; ends_at: string | null };
  divisions: Array<{ id: string; division_type: string; regulation_status?: string; regulation_version?: string; regulation_source_reference?: string | null }>;
  participants: Array<{ division_id: string; team_id: string | null }>;
  teams: Array<{ id: string; division_id: string; composition_state: string }>;
  teamReferees?: SpogomiTeamRefereePrivateProjection[];
  route: { file_name: string } | null;
  categoryRules: Array<{ division_id: string; label: string; measurement_kind: string; unit: string; is_complete: boolean }>;
  eventAccess: Array<{ role: string; revoked_at: string | null }>;
};

function divisionLabel(value: string): string {
  return value === "world_cup" ? "World Cup" : "Casual";
}

export function SpogomiDayReadinessChecklist({ data }: { data: ReadinessProps }) {
  const activeAccess = data.eventAccess.filter((item) => !item.revoked_at);
  return <CmmCard tone="emerald" variant="glass" className="space-y-4 p-5">
    <div><h2 className="cmm-text-h3">Prêt pour le jour J</h2><p className="cmm-text-small">Synthèse privée, sans incidence sur la fiche publiée.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl border border-black/10 bg-white/75 p-3 text-sm"><p className="font-bold">Informations pratiques</p><dl className="mt-1 grid gap-1"><div><dt className="font-semibold">Lieu</dt><dd>{data.event.location_label}</dd></div><div><dt className="font-semibold">Horaires</dt><dd>{new Date(data.event.starts_at).toLocaleString("fr-FR")}{data.event.ends_at ? ` → ${new Date(data.event.ends_at).toLocaleString("fr-FR")}` : ""}</dd></div><div><dt className="font-semibold">Zone officielle</dt><dd>{data.route ? data.route.file_name : "non renseignée"}</dd></div></dl></div>
      <div className="rounded-xl border border-black/10 bg-white/75 p-3 text-sm"><p className="font-bold">Habilitations terrain</p><dl className="mt-1 grid gap-1"><div><dt className="font-semibold">Arbitres actifs</dt><dd>{activeAccess.filter((item) => item.role === "referee").length}</dd></div><div><dt className="font-semibold">Accès de saisie des équipes</dt><dd>{activeAccess.filter((item) => item.role === "checkin").length}</dd></div></dl><p className="mt-2 text-xs text-slate-600">Accès révocables par l’organisateur.</p></div>
    </div>
    <div className="grid gap-3 md:grid-cols-2">{data.divisions.map((division) => {
      const divisionParticipants = data.participants.filter((participant) => participant.division_id === division.id);
      const divisionTeams = data.teams.filter((team) => team.division_id === division.id);
      const unassigned = divisionParticipants.filter((participant) => !participant.team_id).length;
      const locked = divisionTeams.length > 0 && divisionTeams.every((team) => ["locked", "verified"].includes(team.composition_state));
      const categories = data.categoryRules.filter((rule) => rule.division_id === division.id);
      const divisionTeamReferees = (data.teamReferees ?? []).filter((item) => item.divisionId === division.id);
      const refereeReadiness = computeSpogomiTeamRefereeReadiness({
        teams: divisionTeams,
        assignments: divisionTeamReferees,
      });
      const operationalReady = locked && refereeReadiness.ready;
      return <div key={division.id} className="rounded-xl border border-black/10 bg-white/75 p-3 text-sm"><p className="font-bold">{divisionLabel(division.division_type)}</p><dl className="mt-1 grid gap-1"><div><dt className="font-semibold">Règlement</dt><dd>{division.regulation_status ?? "non renseigné"} · version {division.regulation_version ?? "—"}</dd></div><div><dt className="font-semibold">Catégories et unités</dt><dd>{categories.length ? categories.map((category) => `${category.label} (${category.unit})`).join(", ") : "non renseignées"}</dd></div><div><dt className="font-semibold">Équipes</dt><dd>{divisionTeams.length}</dd></div><div><dt className="font-semibold">Places non affectées</dt><dd>{unassigned}</dd></div><div><dt className="font-semibold">Composition</dt><dd>{locked ? "verrouillée" : "provisoire"}</dd></div><div><dt className="font-semibold">Arbitres référents</dt><dd>{refereeReadiness.assignedCount}/{refereeReadiness.totalTeams} affecté(s)</dd></div>{refereeReadiness.conflicts.length > 0 ? <div className="text-rose-700"><dt className="font-semibold">Conflits d’affectation</dt><dd>{refereeReadiness.conflicts.length}</dd></div> : null}<div className={operationalReady ? "text-emerald-800" : "text-amber-900"}><dt className="font-semibold">Prêt au départ</dt><dd className="font-bold">{operationalReady ? "oui" : "non (couverture arbitre ou verrouillage incomplet)"}</dd></div>{division.regulation_source_reference ? <div className="text-xs text-slate-600"><dt className="font-semibold">Source du règlement</dt><dd>{division.regulation_source_reference}</dd></div> : null}</dl></div>;
    })}</div>
    <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3 text-sm"><p className="font-bold">Secours réseau</p><p>En cas de panne, utilisez la feuille imprimée ou l’export privé. Gardez la source papier et ressaisissez chaque décision au retour du réseau. La synchronisation hors ligne n’est pas activée.</p></div>
  </CmmCard>;
}
