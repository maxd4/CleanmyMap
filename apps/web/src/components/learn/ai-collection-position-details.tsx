import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import type { Position } from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import type { AiCollectionScenarioCopy } from "./ai-collection-scenario-copy";

type Props = {
  position: Position | null | undefined;
  isFrench: boolean;
  words: Pick<
    AiCollectionScenarioCopy,
    "count" | "waste" | "hours" | "carbonValue" | "waterLca" | "risk"
  >;
  number: (value: number | null | undefined, digits?: number) => string;
};

type ResolvedPosition = Position;

function PositionMetricsGrid({ position, fr, words, number }: {
  position: ResolvedPosition;
  fr: boolean;
  words: Props["words"];
  number: Props["number"];
}) {
  const metrics: Array<{ label: string; value: number | null | undefined; unit: string }> = [
    { label: words.count, value: position.buttsCount, unit: "" },
    { label: words.waste, value: position.wasteKg, unit: "kg" },
    { label: words.hours, value: position.requiredPersonHours, unit: "h" },
    { label: words.carbonValue, value: position.carbon?.knownContribution, unit: "kgCO₂e" },
    { label: fr ? "Énergie fossile connue" : "Known fossil energy", value: position.fossilEnergy?.knownContribution, unit: "kWh fossiles" },
    { label: fr ? "Bilan fossile complet" : "Complete fossil total", value: position.fossilEnergy?.total, unit: "kWh fossiles" },
    {
      label: fr ? "Couverture carbone caractérisée" : "Characterized carbon coverage",
      value: position.coverageByStream?.wasteCarbon == null ? null : position.coverageByStream.wasteCarbon * 100,
      unit: "%",
    },
    { label: fr ? "Bilan comparatif de référence" : "Complete reference comparison", value: position.carbon?.total, unit: "kgCO₂e" },
    { label: words.waterLca, value: position.water?.total, unit: "L" },
    { label: `${words.risk} · ${IMPACT_PROXY_CONFIG.effectiveVersion}`, value: position.waterRiskLiters, unit: "L · proxy" },
  ];

  return <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
    {metrics.map(({ label, value, unit }) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="mt-1 font-bold tabular-nums text-slate-950">{number(value)} {unit}</dd>
    </div>)}
  </dl>;
}

function MaterialBalanceTable({ position, fr, number }: {
  position: ResolvedPosition;
  fr: boolean;
  number: Props["number"];
}) {
  return <div className="mt-4 overflow-x-auto">
    <table className="w-full text-left text-xs">
      <caption className="mb-2 text-left font-semibold">{fr ? "Bilan matière par filière (kg)" : "Material balance by destination (kg)"}</caption>
      <thead><tr>
        <th>{fr ? "Flux" : "Flow"}</th><th>{fr ? "Collectée" : "Collected"}</th>
        <th>{fr ? "Orientée" : "Routed"}</th><th>{fr ? "Admission" : "Admitted"}</th>
        <th>{fr ? "Traitée" : "Treated"}</th><th>{fr ? "Réincorporée" : "Reincorporated"}</th>
      </tr></thead>
      <tbody>{position.materials.map(row => <tr key={row.id}>
        <th>{row.material} · {row.id}</th><td>{number(row.collectedKg)}</td><td>{number(row.orientedKg)}</td>
        <td>{number(row.admittedKg ?? null)}</td><td>{number(row.treatedKg)}</td><td>{number(row.incorporatedKg)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function ButtFlowTable({ position, fr, number }: {
  position: ResolvedPosition;
  fr: boolean;
  number: Props["number"];
}) {
  return <div className="mt-4 overflow-x-auto">
    <table className="w-full text-left text-xs">
      <caption className="mb-2 text-left font-semibold">{fr ? "Répartition des mégots et traitement conditionnel" : "Cigarette-butt destinations and conditional treatment"}</caption>
      <thead><tr>
        <th>{fr ? "Filière" : "Route"}</th>
        <th>{fr ? "Part allouée (mégots attendus)" : "Allocated share (expected butts)"}</th>
        <th>{fr ? "Part traitée (attendue)" : "Expected treated share"}</th>
        <th>{fr ? "Contribution carbone comparatif connue" : "Known comparative carbon contribution"}</th>
      </tr></thead>
      <tbody>{position.buttFlows.map(flow => <tr key={flow.id}>
        <th>{flow.destination}</th><td>{number(flow.expectedAllocatedCount)}</td>
        <td>{number(flow.expectedTreatedCount)}</td><td>{number(flow.carbonKnownContributionKgCo2e)} kgCO₂e</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function PositionSummary({ position, fr, number }: {
  position: ResolvedPosition;
  fr: boolean;
  number: Props["number"];
}) {
  const carbonCoverage = position.coverageByStream?.wasteCarbon == null
    ? null
    : position.coverageByStream.wasteCarbon * 100;
  if (fr) return <p className="mt-2 text-xs text-slate-600">
    Carbone connu : {number(position.carbon?.knownContribution)} kgCO₂e; couverture {number(carbonCoverage)} %; bilan total {number(position.carbon?.total)} kgCO₂e. Eau ACV nette et pollution hydrique potentielle par proxy sont des indicateurs distincts. Les NA sont conservés.
  </p>;
  return <p className="mt-2 text-xs text-slate-600">
    Known carbon: {number(position.carbon?.knownContribution)} kgCO₂e; coverage {number(carbonCoverage)}%; total {number(position.carbon?.total)} kgCO₂e. Net LCA water and potential water pollution risk proxy are distinct indicators. NA values are preserved.
  </p>;
}

function ResolvedPositionDetails({ position, fr, words, number }: {
  position: ResolvedPosition;
  fr: boolean;
  words: Props["words"];
  number: Props["number"];
}) {
  return <>
    <p className="mt-2 text-xs text-slate-700">
      {fr
        ? "Objectif / projection conditionnelle / réalisable / écart"
        : "Target / conditional projection / realizable / deviation"}
      {" · CO₂e "}
      {number(position.theoreticalTarget.carbon)} / {number(position.projectedTarget.carbon)} / {number(position.realizableTarget.carbon)} / {number(position.deviations.carbon)}
      {` · ${fr ? "eau" : "water"} `}
      {number(position.theoreticalTarget.water)} / {number(position.projectedTarget.water)} / {number(position.realizableTarget.water)} / {number(position.deviations.water)}
      {` · ${fr ? "mégots" : "butts"} `}
      {number(position.theoreticalTarget.butts)} / {number(position.projectedTarget.butts)} / {number(position.realizableTarget.butts)} / {number(position.deviations.butts)}
    </p>
    <PositionMetricsGrid position={position} fr={fr} words={words} number={number} />
    <MaterialBalanceTable position={position} fr={fr} number={number} />
    <ButtFlowTable position={position} fr={fr} number={number} />
    <PositionSummary position={position} fr={fr} number={number} />
  </>;
}

export function AiCollectionPositionDetails({ position, isFrench: fr, words, number }: Props) {
  if (!position) {
    return (
      <p className="mt-2 text-sm text-slate-700">
        {fr ? "Aucune position résolue." : "No resolved position."}
      </p>
    );
  }
  return <ResolvedPositionDetails position={position} fr={fr} words={words} number={number} />;
}
