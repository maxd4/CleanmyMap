import { projectKnownRecyclingComparison, rankRecyclingExamples, RECYCLING_REFERENCE_SOURCE, RECYCLING_SORTING_SOURCE, type RecyclingSettings } from "@/lib/environmental-impact-estimator/collection-recycling-visualization";
import type { Input } from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";

const names: Record<string, [string, string]> = { ALUMINIUM: ["Aluminium", "Aluminium"], STEEL: ["Acier", "Steel"], PLASTIC: ["Plastique", "Plastic"], GLASS: ["Verre", "Glass"], TEXTILE: ["Textile", "Textile"], PAPER_CARDBOARD: ["Papier-carton", "Paper/cardboard"], METAL_UNQUALIFIED: ["Métal non identifié", "Unidentified metal"], UNCHARACTERIZED: ["Masse non caractérisée", "Uncharacterized mass"], MIXED_RESIDUAL: ["Ordures résiduelles ajoutées", "Additional residual waste"], OTHER: ["Autre", "Other"] };

type RecyclingRank = ReturnType<typeof rankRecyclingExamples>[number];
type RecyclingComparison = NonNullable<ReturnType<typeof projectKnownRecyclingComparison>>;
type NumberFormatter = (value: number | null, unit?: string) => string;

function recyclingNumber(isFrench: boolean): NumberFormatter {
  return (value, unit = "") => value === null ? "NA" : `${new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US", { maximumSignificantDigits: 4 }).format(value)}${unit ? ` ${unit}` : ""}`;
}

function materialLabel(material: string, isFrench: boolean) {
  return names[material]?.[isFrench ? 0 : 1] ?? material;
}

function recyclingBarColor(material: string) {
  if (material === "ALUMINIUM" || material === "STEEL") return "bg-slate-600";
  if (material === "PLASTIC") return "bg-amber-500";
  if (material === "GLASS") return "bg-emerald-700";
  return "bg-slate-300";
}

function RecyclingRankingTable({ ranked, isFrench: fr, number, label, maxRank }: {
  ranked: RecyclingRank[];
  isFrench: boolean;
  number: NumberFormatter;
  label: (material: string) => string;
  maxRank: number;
}) {
  return (
    <div className="overflow-x-auto"><table className="min-w-[34rem] w-full text-left text-xs"><caption className="sr-only">{fr ? "Classement illustratif de matières recyclables" : "Illustrative ranking of recyclable materials"}</caption><thead><tr><th scope="col">{fr ? "Exemples (matière identifiée)" : "Examples (identified material)"}</th><th scope="col">{"kg CO₂e / kg MPR"}</th><th scope="col">{fr ? "Recyclage national emballages 2024" : "National packaging recycling 2024"}</th><th scope="col">{fr ? "Orientation hypothétique" : "Hypothetical routing"}</th><th scope="col">Admission</th><th scope="col">{fr ? "Traitement" : "Treatment"}</th><th scope="col">{fr ? "Réincorporation hypothétique" : "Hypothetical reincorporation"}</th><th scope="col">{fr ? "Bénéfice connu / kg collecté" : "Known benefit / collected kg"}</th></tr></thead><tbody>{ranked.map(row => <tr key={row.material} className="border-t"><th scope="row" className="py-2 font-medium">{fr ? row.fr : row.en}<span className="block text-slate-500">{label(row.material)}</span></th><td>{row.factor ? <a href={row.factor.source} className="underline">{number(row.factor.value)}</a> : "NA"}</td><td>{number(row.nationalRate, "%")}</td><td>{number(row.orientation === null ? null : row.orientation * 100, "%")}</td><td>{number(row.admission === null ? null : row.admission * 100, "%")}</td><td>{number(row.treatment === null ? null : row.treatment * 100, "%")}</td><td>{number(row.incorporatedFraction === null ? null : row.incorporatedFraction * 100, "%")}</td><td><strong>{number(row.knownCreditPerCollectedKg, "kg CO₂e")}</strong><div aria-hidden="true" className="mt-1 h-2 rounded bg-slate-100"><div className="h-full rounded bg-emerald-700" style={{ width: `${maxRank > 0 && row.knownCreditPerCollectedKg !== null ? 100 * row.knownCreditPerCollectedKg / maxRank : 0}%` }} /></div></td></tr>)}</tbody></table></div>
  );
}

function RecyclingCompositionBars({ comparison, isFrench: fr, number, maxMass }: {
  comparison: RecyclingComparison;
  isFrench: boolean;
  number: NumberFormatter;
  maxMass: number;
}) {
  const columns = [
    { key: "currentKg", text: fr ? "Cible carbone opérationnelle sélectionnée" : "Selected operational carbon target" },
    { key: "franceKg", text: fr ? "Même charge cloud en France" : "Same cloud workload in France" },
  ] as const;
  return (
    <div role="group" aria-label={fr ? "Masse collectée indicative actuelle et France" : "Illustrative collected mass, current and France"} className="grid gap-3">
      {columns.map(col => <div key={col.key} className="grid gap-1"><div className="flex justify-between gap-2 text-sm"><span>{col.text}</span><strong>{number(comparison[col.key], "kg")}</strong></div><div aria-hidden="true" className="flex h-4 overflow-hidden rounded bg-slate-100">{comparison[col.key] === null ? null : comparison.rows.map(row => <div key={row.material} className={recyclingBarColor(row.material)} style={{ width: `${maxMass > 0 ? 100 * (row[col.key] ?? 0) / maxMass : 0}%` }} />)}</div></div>)}
    </div>
  );
}

function RecyclingCompositionTable({ comparison, isFrench: fr, number, label }: {
  comparison: RecyclingComparison;
  isFrench: boolean;
  number: NumberFormatter;
  label: (material: string) => string;
}) {
  return (
    <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="sr-only">{fr ? "Masse par matière et scénario" : "Mass by material and scenario"}</caption><thead><tr><th scope="col">{fr ? "Matière" : "Material"}</th><th scope="col">{fr ? "Part massique" : "Mass share"}</th><th scope="col">{fr ? "Crédit connu / kg mélange" : "Known credit / kg mix"}</th><th scope="col">{fr ? "Masse actuelle" : "Current mass"}</th><th scope="col">{fr ? "Masse France" : "France mass"}</th></tr></thead><tbody>{comparison.rows.map(row => <tr className="border-t" key={row.material}><th className="py-1" scope="row">{label(row.material)}{row.unknownRecycling || row.hasUnknownRoute ? " · NA" : ""}</th><td>{number(row.share * 100, "%")}</td><td>{number(row.knownCreditPerMixKg, "kg CO₂e")}</td><td>{number(row.currentKg, "kg")}</td><td>{number(row.franceKg, "kg")}</td></tr>)}</tbody></table></div>
  );
}

function RecyclingCompositionComparison({ comparison, isFrench: fr, number, label, maxMass }: {
  comparison: RecyclingComparison;
  isFrench: boolean;
  number: NumberFormatter;
  label: (material: string) => string;
  maxMass: number;
}) {
  return (
    <>
      <p className="text-sm">{fr ? "Bénéfice recyclage connu par kg de mélange :" : "Known recycling benefit per kg of mix:"} <strong>{number(comparison.knownRate, "kg CO₂e")}</strong>. {comparison.hasUnknown ? (fr ? "Flux inconnus présents : comparaison partielle, pas de bilan complet." : "Unknown flows present: partial comparison, not a complete balance.") : null}</p>
      <RecyclingCompositionBars comparison={comparison} isFrench={fr} number={number} maxMass={maxMass} />
      <RecyclingCompositionTable comparison={comparison} isFrench={fr} number={number} label={label} />
      <p className="text-xs text-slate-600">{fr ? "Les barres sont dérivées des flux V2 et de leurs facteurs, hors mégots. Masse = cible / bénéfice connu par kg. Ce n’est ni une estimation des émissions nettes de traitement, ni un objectif réalisable garanti, ni le résultat du solveur sous contraintes de durée ou disponibilité. Les flux non renseignés restent inconnus; aucun crédit n’est ajouté pour eux." : "Bars derive from V2 flows and factors, excluding butts. Mass = target / known benefit per kg. This is not a net treatment estimate, guaranteed feasible target, or constrained solver result. Unspecified flows remain unknown; no credit is added for them."}</p>
    </>
  );
}

export function CollectionRecyclingVisualization({ settings, recyclingEnabled, input, currentTarget, franceTarget, isFrench: fr }: {
  settings: RecyclingSettings;
  recyclingEnabled: boolean;
  input: Input | null;
  currentTarget: number | null;
  franceTarget: number | null;
  isFrench: boolean;
}) {
  const ranked = rankRecyclingExamples(settings, recyclingEnabled);
  const comparison = projectKnownRecyclingComparison(input, currentTarget, franceTarget);
  const number = recyclingNumber(fr);
  const label = (material: string) => materialLabel(material, fr);
  const maxRank = Math.max(0, ...ranked.map(row => row.knownCreditPerCollectedKg ?? 0));
  const maxMass = Math.max(comparison?.currentKg ?? 0, comparison?.franceKg ?? 0);
  return <section className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-white p-3" aria-label={fr ? "Recyclage : références et graphique de composition" : "Recycling: references and composition chart"}>
    <h3 className="font-bold text-slate-950">{fr ? "Quel déchet ramasser pour un bénéfice carbone potentiel ?" : "Which waste to collect for potential carbon benefit?"}</h3>
    <p className="text-xs text-slate-600">{fr ? "Verre : le candidat BNR de 0,948 kgCO₂e/kg MPR reste contesté par la valeur de 1,948 du tableau de bord. Son usage est exploratoire." : "Glass: the candidate BNR factor of 0.948 kgCO₂e/kg MPR remains disputed by the dashboard value of 1.948. Its use is exploratory."}</p>
    <p className="text-xs text-slate-700">{fr ? "Classement par kg collecté, uniquement selon le bénéfice connu du recyclage, avec vos fractions actuelles. Les exemples d’une même matière partagent le facteur BNR moyen; leur recyclabilité réelle n’est pas déduite. La sécurité et les filières locales priment." : "Ranking per collected kg, for known recycling benefits only, using your current fractions. Examples of the same material share the average BNR factor; actual recyclability is not inferred. Safety and local routes take priority."}</p>
    <RecyclingRankingTable ranked={ranked} isFrench={fr} number={number} label={label} maxRank={maxRank} />
    <p className="text-xs text-slate-600">{fr ? "Taux Citeo 2024 : emballages mis sur le marché puis recyclés, dont métaux récupérés après incinération; 92 % acier est le taux du rapport annuel 2024, pas une garantie pour un objet. Ne pas les utiliser comme probabilité de recyclage d’un déchet de rue. Tous les emballages ne sont pas effectivement recyclés. MPR = matière première recyclée réincorporée." : "Citeo 2024 rates refer to packaging placed on the market and recycled, including metals recovered after incineration; the 2024 annual report states 92% steel, not an object guarantee. They are not street-waste recycling probabilities. Not all packaging is actually recycled. MPR = reincorporated recycled raw material."} <a className="underline" href={RECYCLING_REFERENCE_SOURCE}>Citeo</a> · <a className="underline" href={RECYCLING_SORTING_SOURCE}>ADEME</a></p>
    <h4 className="font-bold text-slate-950">{fr ? "Votre composition : masse illustrative pour atteindre le bénéfice connu" : "Your composition: illustrative mass to reach known benefits"}</h4>
    {!comparison ? <p className="text-sm text-slate-600">{fr ? "Complétez la composition et les confirmations de sécurité pour afficher les deux scénarios." : "Complete composition and safety confirmations to display both scenarios."}</p> : <RecyclingCompositionComparison comparison={comparison} isFrench={fr} number={number} label={label} maxMass={maxMass} />}
  </section>;
}
