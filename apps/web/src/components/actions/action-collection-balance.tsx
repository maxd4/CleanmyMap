import { COLLECTION_MATERIALS } from "@/lib/waste/collection-declaration";
import type { ActionCollectionBalance, summarizeCollectionAttributions } from "@/lib/actions/action-collection-balance";
import type { ImpactTerrain2026StreetCleaningSavings } from "@/lib/impact/impact-terrain-2026";

const labels = Object.fromEntries([...COLLECTION_MATERIALS, ["mixed_recyclables", "Recyclables non caractérisés"], ["special", "Reliquat ou déchets particuliers"]]);
const statusLabels = { unknown: "Inconnue", not_planned: "Non prévue", planned: "Prévue", declared: "Réalisée déclarée", verified: "Traitement vérifié" };
const treatmentLabels = { unknown: "inconnu", material: "matière", energy: "énergie", other: "autre" };
const qualificationLabels = { documented: "documentée", territorial_assumption: "hypothèse territoriale", scenario_assumption: "hypothèse de scénario" };
const number = (value: number | null | undefined, unit = "") => value == null ? "NA" : `${value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}${unit}`;

export function ActionCollectionAttributionsView({ shares }: { shares: ReturnType<typeof summarizeCollectionAttributions> }) {
  return <>
    <p>Quotes-parts effectives · déchets {shares.assignedWasteRange ? `${number(shares.assignedWasteRange.min)}–${number(shares.assignedWasteRange.max, " kg")}` : "NA"} · mégots {shares.assignedButtsRange ? `${number(shares.assignedButtsRange.min)}–${number(shares.assignedButtsRange.max, " mégots")}` : "NA"}</p>
    <p>Quotes-parts attribuées · déchets {number(shares.assignedWasteCount)} · mégots {number(shares.assignedButtsCount)}</p>
    <p>Mesures individuelles · déchets {number(shares.individualWasteCount)} · mégots {number(shares.individualButtsCount)}</p>
  </>;
}

export function ActionCollectionBalanceView({ balance, savings }: {
  balance: ActionCollectionBalance;
  savings?: ImpactTerrain2026StreetCleaningSavings | null;
}) {
  return <section aria-label="Bilan de collecte" className="space-y-3 rounded-xl border border-emerald-200 bg-white p-4 text-sm text-slate-800">
    <h3 className="font-bold text-emerald-950">Bilan de collecte</h3>
    <div>
      <h4 className="font-semibold">Quantités déclarées</h4>
      <p>Déchets hors mégots · {number(balance.physical.wasteKg, " kg")}</p>
      <ul className="list-inside list-disc">
        {balance.physical.rows.map((row, index) => <li key={`${row.material}-${index}`}>{labels[row.material] ?? row.material} · {number(row.kg, " kg")}</li>)}
      </ul>
    </div>
    <div>
      <h4 className="font-semibold">Équivalence pédagogique</h4>
      <p>Risque hydrique associé aux mégots · {number(balance.waterRisk.liters, " L")} à {balance.waterRisk.litersPerButt} L/mégot. Cette équivalence ne mesure pas une économie d’eau.</p>
    </div>
    <div>
      <h4 className="font-semibold">Climat · projection conditionnelle</h4>
      <p>Substitution potentielle · {number(balance.climate.totalKgCo2e, " kg CO₂e")}</p>
      <p>Contribution calculable · {number(balance.climate.knownContributionKgCo2e, " kg CO₂e")} · couverture {number(balance.climate.coverage === null ? null : 100 * balance.climate.coverage, " %")}</p>
      <p>Scénario central hypothétique · matières hors crédit automatique {number(balance.climate.excludedKg, " kg")}.</p>
      <p>Incorporation documentée et bilan net du traitement · NA</p>
      <p>Les rendements et la compatibilité des matières restent conditionnels. Les facteurs BNR portent sur la matière incorporée.</p>
      {balance.physical.rows.some(row => row.factor?.version.includes("exploratory")) &&
        <p>Le facteur verre exploratoire présente une divergence dans le BNR 2021 et reste à confirmer.</p>}
      <details><summary>Provenance du calcul · {balance.version}</summary>
        <ul className="list-inside list-disc">{balance.physical.rows.map((row, index) => <li key={index}>
          {labels[row.material] ?? row.material} · {row.factor ? `${row.factor.id} @ ${row.factor.version}` : row.reason}
          {row.compatibility && ` · compatibilité ${qualificationLabels[row.compatibility]}`}
          {row.compatibilityEvidence && ` (${row.compatibilityEvidence.source}, ${row.compatibilityEvidence.version}, ${row.compatibilityEvidence.territory} ${row.compatibilityEvidence.year})`}
          {row.factor && <span className="block">Facteur · {row.factor.source}</span>}
          {row.routingFraction && ` · orientation ${number(100 * row.routingFraction.value, " %")} (${qualificationLabels[row.routingFraction.qualification]}, ${row.routingFraction.version})`}
          {row.routingFraction && <span className="block">Source orientation · {row.routingFraction.source}</span>}
          {row.incorporationYield && ` · incorporation ${number(100 * row.incorporationYield.value, " %")} (${qualificationLabels[row.incorporationYield.qualification]}, ${row.incorporationYield.version})`}
          {row.incorporationYield && <span className="block">Source incorporation · {row.incorporationYield.source}</span>}
        </li>)}</ul>
      </details>
    </div>
    <div>
      <h4 className="font-semibold">Orientation et traitement</h4>
      {(["waste", "butts"] as const).map(key => {
        const route = balance.routing?.[key];
        return <p key={key}>{key === "waste" ? "Déchets" : "Mégots"} · {route ? `${statusLabels[route.status]} · ${treatmentLabels[route.treatment]}` : "NA"}
          {route?.destinationName && ` · ${route.destinationName}`}</p>;
      })}
      <p>Le traitement déclaré ou vérifié ne prouve pas l’incorporation des matières.</p>
    </div>
    <div>
      <h4 className="font-semibold">Attribution et collecte</h4>
      <p>Quote-part indicative · {balance.shares.indicativeDenominator === null ? "NA" : `1/${balance.shares.indicativeDenominator}`}</p>
      <ActionCollectionAttributionsView shares={balance.shares} />
      <p>Débit indicatif · {number(balance.collectionEfficiency.kgPerCollectorHour, " kg/collecteur·h")} · {number(balance.collectionEfficiency.buttsPerCollectorHour, " mégots/collecteur·h")}</p>
      <p>Le débit suppose une présence pendant toute la durée de l’action.</p>
      <p>Économie de voirie estimée · {number(savings?.massEstimateEuros, " €")} (masse) · {number(savings?.timeEstimateEuros, " €")} (temps)</p>
    </div>
  </section>;
}
