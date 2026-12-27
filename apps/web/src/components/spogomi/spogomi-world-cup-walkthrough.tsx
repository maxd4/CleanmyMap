"use client";

import { useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import packet from "../../../../../documentation/features/spogomi-references/fixtures/packet_world_cup_SYNTHETIQUE.json";
import type {
  CachanSyntheticClosureProjection,
  CachanSyntheticDivisionProjection,
} from "@/lib/spogomi/cachan-closure";

const steps = [
  "Cadrage & règlement",
  "Inscriptions (commandes)",
  "Équipes & arbitres",
  "Collecte & pesées",
  "Classement & pénalités",
  "Bilan public",
] as const;

type StepIndex = 0 | 1 | 2 | 3 | 4 | 5;

function formatNumber(value: number, decimals = 0) {
  return value.toLocaleString("fr-FR", { maximumFractionDigits: decimals });
}

function worldCupDivision(projection: CachanSyntheticClosureProjection) {
  return projection.divisions.find((division) => division.divisionType === "world_cup");
}

export function SpogomiWorldCupWalkthrough({
  projection,
}: {
  projection: CachanSyntheticClosureProjection;
}) {
  const [activeStep, setActiveStep] = useState<StepIndex>(0);
  const division = worldCupDivision(projection);

  if (!division) return null;

  return (
    <section aria-labelledby="spogomi-world-cup-walkthrough-title" className="space-y-4">
      <CmmCard tone="emerald" variant="glass" className="space-y-4 p-5">
        <div>
          <p className="cmm-text-small font-black uppercase tracking-[0.15em] text-emerald-800">
            Parcours guidé · World Cup
          </p>
          <h2 id="spogomi-world-cup-walkthrough-title" className="text-2xl font-black text-slate-950">
            De l’inscription au bilan public
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-800">
            Démonstration / non officiel · données synthétiques · lecture seule.
            Chaque étape montre uniquement la division World Cup.
          </p>
        </div>

        <nav aria-label="Étapes du parcours World Cup">
          <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step}>
                <button
                  type="button"
                  aria-current={activeStep === index ? "step" : undefined}
                  onClick={() => setActiveStep(index as StepIndex)}
                  className={`min-h-11 w-full rounded-lg border px-3 py-2 text-left text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 ${
                    activeStep === index
                      ? "border-emerald-800 bg-emerald-800 text-white"
                      : "border-emerald-200 bg-white text-emerald-950 hover:bg-emerald-50"
                  }`}
                >
                  {index + 1}. {step}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div aria-live="polite" className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-lg font-black text-slate-950">
            {activeStep + 1}. {steps[activeStep]}
          </h3>
          <StepContent step={activeStep} division={division} projection={projection} />
        </div>
      </CmmCard>
    </section>
  );
}

function StepContent({
  step,
  division,
  projection,
}: {
  step: StepIndex;
  division: CachanSyntheticDivisionProjection;
  projection: CachanSyntheticClosureProjection;
}) {
  if (step === 0) {
    return (
      <div className="mt-3 space-y-2 text-sm leading-6 text-slate-800">
        <p>Format du paquet d’inscription : {packet.mode === "world_cup" ? "World Cup" : packet.mode} · règlement associé au paquet : {packet.regulation_ref ?? "aucun"}.</p>
        <p>La clôture de démonstration utilise la référence fictive {division.regulationRef} ; elle ne décrit pas un règlement officiel World Cup.</p>
        <p>Lieu et date de la simulation : {projection.edition.locationLabel} · {projection.edition.date}.</p>
      </div>
    );
  }

  if (step === 1) {
    const orders = packet.tickets.reduce<Record<string, number>>((counts, ticket) => {
      counts[ticket.order_group_id] = (counts[ticket.order_group_id] ?? 0) + 1;
      return counts;
    }, {});
    return (
      <div className="mt-3 space-y-3 text-sm text-slate-800">
        <p>{packet.tickets.length} places inscrites dans {Object.keys(orders).length} commandes synthétiques ; {Object.values(orders).every((count) => count === 3) ? "chaque commande regroupe trois places" : "les commandes ont des effectifs variés"}.</p>
        <p>Les inscriptions n’ont pas de nom associé dans le paquet ; leur présence le jour de l’événement y est encore inconnue.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {Object.entries(orders).map(([orderRef, count]) => (
            <li key={orderRef} className="rounded-lg border border-slate-200 p-3">
              <span className="font-black text-slate-950">{orderRef}</span> · {count} places
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className="mt-3 space-y-3 text-sm text-slate-800">
        <FixtureSetTransition />
        <p>Le paquet contient {packet.teams.length} compositions proposées ; chaque équipe présentée ci-dessous réunit {packet.teams.every((team) => team.place_ids.length === 3) ? "trois" : "un nombre variable de" } places. Les arbitrages ne sont pas inclus dans les fixtures.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {packet.teams.map((team) => (
            <li key={team.team_id} className="rounded-lg border border-slate-200 p-3">
              <span className="font-black text-slate-950">{team.team_id}</span> · {team.place_ids.length} places · {team.place_ids.join(", ")} · composition proposée
            </li>
          ))}
        </ul>
        <p>Aucun arbitre ni nom d’arbitre n’est renseigné dans les fixtures de cette démonstration.</p>
      </div>
    );
  }

  if (step === 3) {
    return (
      <div className="mt-3 space-y-3 text-sm text-slate-800">
        <FixtureSetTransition />
        <p>État au dépôt initial et mesures ajoutées à la clôture : « zéro explicite » et « pas encore mesuré » restent deux cas distincts.</p>
        <ul className="space-y-2">
          {division.teams.map((team) => (
            <li key={team.teamRef} className="rounded-lg border border-slate-200 p-3">
              <p className="font-black text-slate-950">{team.teamRef} · {team.initialMeasurementState === "explicit_zero" ? "au départ : zéro explicite (0 g)" : team.initialMeasurementState === "no_initial_measurement" ? "au départ : non mesuré" : "au départ : mesures présentes"} · clôture : {formatNumber(team.massGrams)} g au total</p>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {team.measurements.map((measurement) => (
                  <li key={measurement.categoryCode}>
                    {measurement.categoryCode} : {formatNumber(measurement.massGrams)} g
                    {measurement.categoryCode === "cigarette_butts"
                      ? ` · ${formatNumber(team.cigaretteButtMassGrams)} g de mégots · ${team.directCigaretteButtCount} comptés`
                      : " · comptage d’objets non renseigné"}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (step === 4) {
    const noPenalty = projection.edition.closureDecisions.find((item) => item.divisionRef === "ALL")?.decision;
    return (
      <div className="mt-3 space-y-4 text-sm text-slate-800">
        <p>Les scores reprennent le calcul de la démonstration et les pénalités explicitement enregistrées (aucune dans cette fixture).</p>
        <ol className="space-y-2">
          {division.sportRanking.map((entry) => (
            <li key={entry.teamRef} className="rounded-lg border border-emerald-200 p-3">
              {(() => {
                const team = division.teams.find((candidate) => candidate.teamRef === entry.teamRef);
                return <><span className="font-black text-slate-950">{entry.rank}. {entry.teamRef}</span> · brut {formatNumber(team?.rawScore ?? entry.score, 2)} · pénalité {formatNumber(team?.penaltyPoints ?? 0, 2)} · final {formatNumber(entry.score, 2)} · {formatNumber(entry.massGrams)} g</>;
              })()}
            </li>
          ))}
        </ol>
        <p>Classement mégots par participant (calculé séparément) : {division.buttsPerParticipantRanking.map((entry) => `${entry.rank}. ${entry.teamRef} (${formatNumber(entry.value, 2)})`).join(" · ")}.</p>
        <p>{noPenalty ?? "La fixture ne précise pas les pénalités."}</p>
      </div>
    );
  }

  const totals = projection.environmentalTotals.byDivision.find((item) => item.divisionRef === division.divisionRef);
  return (
    <div className="mt-3 space-y-3 text-sm text-slate-800">
      <p>Résumé public de la simulation World Cup, sans nom ni coordonnée personnelle.</p>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div><dt className="font-black text-slate-950">Équipes</dt><dd>{division.teams.length}</dd></div>
        <div><dt className="font-black text-slate-950">Places présentes</dt><dd>{division.teams.reduce((sum, team) => sum + team.presentParticipants, 0)}</dd></div>
        <div><dt className="font-black text-slate-950">Masse collectée</dt><dd>{formatNumber(totals?.totalMassGrams ?? 0)} g</dd></div>
        <div><dt className="font-black text-slate-950">Masse de mégots</dt><dd>{formatNumber(totals?.cigaretteButtMassGrams ?? 0)} g</dd></div>
        <div><dt className="font-black text-slate-950">Mégots comptés</dt><dd>{totals?.directCigaretteButtCount ?? 0}</dd></div>
        <div><dt className="font-black text-slate-950">Statut</dt><dd>Démonstration / non officiel</dd></div>
      </dl>
      <p>Cette synthèse reste fictive et ne publie aucun résultat officiel.</p>
    </div>
  );
}

function FixtureSetTransition() {
  return (
    <p role="note" className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm leading-6 text-slate-800">
      Jeux distincts : étapes 2–3, paquet d’inscription complet (37 places, 12 équipes TEAM-01 à TEAM-12) ; étapes 4–6, clôture synthétique du scénario mixed (18 places présentes, 6 équipes WC-01 à WC-06).
    </p>
  );
}
