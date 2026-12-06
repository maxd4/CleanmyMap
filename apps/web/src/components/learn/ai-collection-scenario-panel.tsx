"use client";

import { useMemo, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import {
  solveAiCleanwalkGoalsV2,
  maximizeCarbonInBudgetV2,
  type Factor,
  type Input,
  type Metric,
  type MaterialFlow,
  type Position,
  type Target,
} from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import {
  COLLECTION_ILLUSTRATIVE_MIX,
  collectionScenario,
  COLLECTION_ASSUMPTIONS_VERSION,
  type ScenarioLevel,
} from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import {
  classifyLocalCollectionCandidates,
  resolveButtProviderFactor,
  resolveCollectionMaterialFactors,
} from "@/lib/environmental-impact-estimator/collection-science-adapter";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";

type Props = {
  carbonTargetKgCo2e: number | null;
  sourceLabel: string;
  isFrench: boolean;
};
type ResidualDestination = "UNKNOWN" | "NO_RECYCLING_CREDIT" | "INCINERATION_WITH_RECOVERY" | "INCINERATION_NO_RECOVERY" | "LANDFILL";

function parseOptionalNonNegative(value: string): number | null | undefined {
  if (value.trim() === "") return null;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function targetFromEstimate(value: number | null, enabled: boolean): Target {
  if (!enabled) return { mode: "DISABLED" };
  if (value === null || !Number.isFinite(value) || value < 0) return { mode: "UNKNOWN" };
  return { mode: "ACTIVE", value };
}

function statusLabel(status: string, isFrench: boolean): string {
  const fr: Record<string, string> = {
    FEASIBLE_SCENARIO: "Scénario réalisable",
    INFEASIBLE: "Objectif impossible avec ce mécanisme",
    UNKNOWN: "Données insuffisantes",
    DISABLED: "Objectif désactivé",
    OVER_BUDGET: "Plafond de temps dépassé",
    NOT_FOUND: "Aucune position connue ne satisfait les contraintes",
    HAS_FEASIBLE_POSITION: "Positions réalisables disponibles",
    NO_FEASIBLE_POSITION: "Aucune position réalisable",
    UNRESOLVED: "Résultat incomplet",
  };
  const en: Record<string, string> = {
    FEASIBLE_SCENARIO: "Feasible scenario",
    INFEASIBLE: "Goal is impossible with this mechanism",
    UNKNOWN: "Insufficient data",
    DISABLED: "Goal disabled",
    OVER_BUDGET: "Time cap exceeded",
    NOT_FOUND: "No known position satisfies the constraints",
    HAS_FEASIBLE_POSITION: "Feasible positions available",
    NO_FEASIBLE_POSITION: "No feasible position",
    UNRESOLVED: "Incomplete result",
  };
  return (isFrench ? fr : en)[status] ?? status;
}

function makeFactor(value: number, id: string, version: string, unit: string, source: string, scope: string, solidity: number): Factor {
  return { value, id, version, unit, source, scope, solidity };
}

export function AiCollectionScenarioPanel({ carbonTargetKgCo2e, sourceLabel, isFrench }: Props) {
  const [level, setLevel] = useState<ScenarioLevel>("central");
  const [preferredPercent, setPreferredPercent] = useState(50);
  const [buttsGoalText, setButtsGoalText] = useState("100");
  const [hoursCapText, setHoursCapText] = useState("");
  const [carbonEnabled, setCarbonEnabled] = useState(carbonTargetKgCo2e !== null);
  const [recyclingEnabled, setRecyclingEnabled] = useState(true);
  const [residualDestination, setResidualDestination] = useState<ResidualDestination>("UNKNOWN");
  const [qualifiedButtsEnabled, setQualifiedButtsEnabled] = useState(false);
  const [safeHandlingConfirmed, setSafeHandlingConfirmed] = useState(false);
  const [optimizationMode, setOptimizationMode] = useState<"targets" | "budget">("targets");
  const fr = isFrench;
  const words = fr
    ? { title: "Scénario pédagogique de collecte", explanation: "Cette comparaison utilise une seule estimation IA sélectionnée. Elle ne modifie ni vos déclarations ni leurs historiques et ne constitue pas une compensation.", source: "Source de la cible", assumptions: "Paramètres hypothétiques", effort: "Part de temps consacrée aux mégots", butts: "Objectif de mégots entiers", cap: "Plafond de temps volontaire (heures-personne)", level: "Scénario de rendement non calibré", low: "Bas", central: "Central", high: "Haut", carbon: "Comparer au carbone opérationnel estimé", recycle: "Inclure un scénario BNR de recyclage (composition fictive)", residual: "Destination hypothétique du résidu", residualUnknown: "Inconnue", residualNoCredit: "Sans crédit de recyclage", residualRecovery: "Incinération avec récupération d’énergie", residualIncineration: "Incinération sans récupération", residualLandfill: "Stockage", safe: "Confirmer que le flux verre est identifié et manipulable en sécurité; le verre cassé est exclu", provider: "Accepter explicitement l’allégation carbone CO₂ du fournisseur de mégots", budgetMode: "Maximiser le bénéfice carbone connu sous le plafond de temps", run: "Calculer", selected: "Position choisie", optimal: "Meilleure position parmi les 101 positions explorées", status: "Statut", hours: "Temps-personne", waste: "Déchets hors mégots", count: "Mégots", carbonValue: "Bénéfice carbone comparatif connu", fossil: "Énergie fossile comparative", risk: "Risque hydrique conventionnel", unknownWater: "Eau nette consommée : NA; aucun facteur ACV comparable n’est disponible. Le proxy de risque 500 L/mégot n’est jamais une cible d’économie d’eau.", noTarget: "La cible carbone est inconnue dans cette estimation; elle reste inconnue ici.", unsafe: "Confirmez les conditions de collecte sûre du verre avant de calculer ce scénario.", caveat: "Les scénarios de rendement, de composition, de récupération et d’incorporation sont des hypothèses non calibrées. Les émissions de traitement restent inconnues; l'optimum reste limité aux positions explorées.", invalid: "Saisissez un entier positif ou nul pour l’objectif mégots et un plafond valide ou laissez-le vide." }
    : { title: "Educational collection scenario", explanation: "This comparison uses one selected AI estimate. It does not change your declarations or history and is not an offset.", source: "Target source", assumptions: "Hypothetical parameters", effort: "Share of effort for cigarette butts", butts: "Whole-butt target", cap: "Optional time cap (person-hours)", level: "Uncalibrated productivity scenario", low: "Low", central: "Central", high: "High", carbon: "Compare against estimated operational carbon", recycle: "Include an illustrative BNR recycling scenario (fictional composition)", residual: "Hypothetical residual destination", residualUnknown: "Unknown", residualNoCredit: "No recycling credit", residualRecovery: "Incineration with energy recovery", residualIncineration: "Incineration without recovery", residualLandfill: "Landfill", safe: "Confirm the glass stream is identified and safe to handle; broken glass is excluded", provider: "Explicitly accept the provider's cigarette-butt CO₂ carbon claim", budgetMode: "Maximize known carbon benefit under the time cap", run: "Calculate", selected: "Selected position", optimal: "Best position among the 101 scanned positions", status: "Status", hours: "Person-hours", waste: "Waste excluding butts", count: "Whole butts", carbonValue: "Known comparative carbon benefit", fossil: "Comparative fossil energy", risk: "Conventional water risk", unknownWater: "Net consumed water: NA; no comparable LCA factor is available. The 500 L/butt risk proxy is never a water-savings target.", noTarget: "The carbon target is unknown in this estimate and remains unknown here.", unsafe: "Confirm safe glass collection conditions before calculating this scenario.", caveat: "Productivity, composition, recovery and incorporation are uncalibrated assumptions. Treatment emissions remain unknown; the optimum is limited to the positions explored.", invalid: "Enter a non-negative whole-butt target and a valid time cap, or leave the cap empty." };

  const parsedButts = parseOptionalNonNegative(buttsGoalText);
  const parsedCap = parseOptionalNonNegative(hoursCapText);
  const capValid = parsedCap !== undefined;
  const buttsValid = parsedButts !== undefined && (parsedButts === null || Number.isSafeInteger(parsedButts));
  const safeCategories = classifyLocalCollectionCandidates(["plastic", "metal", "glass"], ["plastic", "metal", "glass"]);

  const input = useMemo((): Input | null => {
    if (!capValid || !buttsValid || !safeHandlingConfirmed) return null;
    const assumptions = collectionScenario(level);
    const factors = {
      plastic: resolveCollectionMaterialFactors("PLASTIC", "plastic", true).carbon,
      aluminium: resolveCollectionMaterialFactors("ALUMINIUM", "metal", true).carbon,
      glass: resolveCollectionMaterialFactors("GLASS", "glass", true).carbon,
      providerButt: resolveButtProviderFactor(qualifiedButtsEnabled),
      risk: makeFactor(
        IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt,
        "impact-proxy-water-risk-per-butt",
        IMPACT_PROXY_CONFIG.effectiveVersion,
        "L_risk/butt",
        IMPACT_PROXY_CONFIG.sources.water,
        "pedagogical_equivalence",
        3,
      ),
    };
    if (!factors.plastic || !factors.aluminium || !factors.glass) return null;
    const composition = COLLECTION_ILLUSTRATIVE_MIX.central;
    const materialRows: MaterialFlow[] = ([
      ["PLASTIC", composition.PLASTIC, factors.plastic, "plastic"],
      ["ALUMINIUM", composition.ALUMINIUM, factors.aluminium, "metal"],
      ["GLASS", composition.GLASS, factors.glass, "glass"],
    ] as const).flatMap<MaterialFlow>(([material, share, factor, category]) => {
      const collectionAllowed = safeCategories.eligible.includes(category);
      const fossil = resolveCollectionMaterialFactors(material, category, true).fossilEnergy;
      if (!recyclingEnabled) return [{
        id: `${material}-no-credit-scenario`, material, share, destination: "NO_RECYCLING_CREDIT" as const,
        collectionAllowed, incorporationYield: 0, carbonPerKgMpr: null, waterPerKgMpr: null, fossilEnergyPerKgMpr: null,
      }];
      const recoveredShare = share * assumptions.recyclingFraction;
      const residualShare = share - recoveredShare;
      return [
        { id: `${material}-illustrative-recycling`, material, share: recoveredShare, destination: "RECYCLING" as const, collectionAllowed, incorporationYield: assumptions.incorporationYield, carbonPerKgMpr: factor, waterPerKgMpr: null, fossilEnergyPerKgMpr: fossil },
        { id: `${material}-illustrative-residual`, material, share: residualShare, destination: residualDestination, collectionAllowed, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null, fossilEnergyPerKgMpr: null },
      ];
    });
    const buttFlows = qualifiedButtsEnabled
      ? [{ id: "qualified-provider-butts", share: 1, destination: "SPECIALIZED" as const, treatedFraction: assumptions.buttTreatmentFraction, acceptsComparability: true, carbonPerTreatedButt: factors.providerButt, waterPerTreatedButt: null }]
      : [{ id: "butts-no-credit-scenario", share: 1, destination: "NO_RECYCLING_CREDIT" as const, treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }];
    const cap = parsedCap ?? null;
    return {
      targets: {
        carbon: targetFromEstimate(carbonTargetKgCo2e, carbonEnabled),
        water: { mode: "DISABLED" },
        butts: parsedButts === null ? { mode: "UNKNOWN" } : { mode: "ACTIVE", value: parsedButts },
      },
      materials: materialRows,
      buttFlows,
      wasteRate: assumptions.wasteRate,
      buttRate: assumptions.buttRate,
      rateVersion: COLLECTION_ASSUMPTIONS_VERSION,
      preferredPercent,
      maxPersonHours: cap,
      riskLitersPerButt: factors.risk,
    };
  }, [capValid, buttsValid, recyclingEnabled, residualDestination, safeHandlingConfirmed, level, qualifiedButtsEnabled, safeCategories.eligible, parsedCap, parsedButts, carbonTargetKgCo2e, carbonEnabled, preferredPercent]);

  const result = useMemo(() => {
    if (!input) return null;
    if (optimizationMode === "budget" && input.maxPersonHours !== null) {
      const budgetInput: Input = { ...input, targets: { carbon: { mode: "DISABLED" }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } } };
      const budget = maximizeCarbonInBudgetV2(budgetInput);
      const solved = solveAiCleanwalkGoalsV2(input);
      return { selected: budget.selected, optimal: budget.optimal, independent: solved.independent, overallStatus: budget.selected.status };
    }
    const solved = solveAiCleanwalkGoalsV2(input);
    return { selected: solved.selected, optimal: solved.optimal, independent: solved.independent, overallStatus: solved.overallStatus };
  }, [input, optimizationMode]);

  const number = (value: number | null | undefined, digits = 2) => value == null ? "NA" : new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: digits }).format(value);
  const independentStatus = (metric: Metric, status: string | undefined) => statusLabel(status ?? (input?.targets[metric].mode === "DISABLED" ? "DISABLED" : "UNKNOWN"), fr);
  const renderPosition = (position: Position | null | undefined) => position ? <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{[[words.hours, position.requiredPersonHours, "h"], [words.waste, position.wasteKg, "kg"], [words.count, position.buttsCount, ""], [words.carbonValue, position.carbon?.knownContribution ?? null, "kgCO₂e"], [words.fossil, position.fossilEnergy?.total ?? null, "kWh fossiles"], [words.risk, position.waterRiskLiters, "L"]].map(([label, value, unit]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 font-bold tabular-nums text-slate-950">{number(value as number | null)} {unit}</dd></div>)}</dl> : <p className="mt-2 text-sm text-slate-700">{fr ? "Aucune position résolue." : "No resolved position."}</p>;

  return <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="ai-collection-scenario-title">
    <h3 id="ai-collection-scenario-title" className="text-xl font-black text-slate-950">{words.title}</h3>
    <p className="mt-2 text-sm text-slate-700">{words.explanation}</p>
    <p className="mt-2 text-xs text-slate-600">{words.source} : {sourceLabel} · CO₂e IA : {number(carbonTargetKgCo2e)} kg · eau ACV comparable : NA</p>
    {carbonTargetKgCo2e === null ? <p className="mt-2 text-sm text-amber-800">{words.noTarget}</p> : null}
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm text-slate-800">{words.level}<select value={level} onChange={(event) => setLevel(event.target.value as ScenarioLevel)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="low">{words.low}</option><option value="central">{words.central}</option><option value="high">{words.high}</option></select></label>
      <label className="grid gap-1 text-sm text-slate-800">{words.butts}<input inputMode="numeric" value={buttsGoalText} onChange={(event) => setButtsGoalText(event.target.value)} aria-invalid={!buttsValid} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
      <label className="grid gap-1 text-sm text-slate-800">{words.cap}<input inputMode="decimal" value={hoursCapText} onChange={(event) => setHoursCapText(event.target.value)} aria-invalid={!capValid} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
      <label className="grid gap-1 text-sm text-slate-800">{words.effort}: {preferredPercent} %<input type="range" min="0" max="100" step="1" value={preferredPercent} onChange={(event) => setPreferredPercent(Number(event.target.value))} className="w-full accent-rose-500" /></label>
    </div>
    <div className="mt-4 grid gap-3 text-sm text-slate-800">
      <label className="flex items-start gap-2"><input type="checkbox" checked={carbonEnabled} onChange={(event) => setCarbonEnabled(event.target.checked)} className="mt-1" />{words.carbon}</label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={recyclingEnabled} onChange={(event) => setRecyclingEnabled(event.target.checked)} className="mt-1" />{words.recycle}</label>
      {recyclingEnabled ? <label className="grid max-w-xl gap-1">{words.residual}<select value={residualDestination} onChange={(event) => setResidualDestination(event.target.value as ResidualDestination)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">{words.residualUnknown}</option><option value="NO_RECYCLING_CREDIT">{words.residualNoCredit}</option><option value="INCINERATION_WITH_RECOVERY">{words.residualRecovery}</option><option value="INCINERATION_NO_RECOVERY">{words.residualIncineration}</option><option value="LANDFILL">{words.residualLandfill}</option></select></label> : null}
      <label className="flex items-start gap-2"><input type="checkbox" checked={safeHandlingConfirmed} onChange={(event) => setSafeHandlingConfirmed(event.target.checked)} className="mt-1" />{words.safe}</label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={qualifiedButtsEnabled} onChange={(event) => setQualifiedButtsEnabled(event.target.checked)} className="mt-1" />{words.provider}</label>
      {hoursCapText.trim() !== "" ? <label className="flex items-start gap-2"><input type="checkbox" checked={optimizationMode === "budget"} onChange={(event) => setOptimizationMode(event.target.checked ? "budget" : "targets")} className="mt-1" />{words.budgetMode}</label> : null}
    </div>
    {!capValid || !buttsValid ? <p role="alert" className="mt-3 text-sm text-rose-800">{words.invalid}</p> : null}
    {!safeHandlingConfirmed ? <p role="status" className="mt-3 text-sm text-amber-800">{words.unsafe}</p> : null}
    <p className="mt-3 text-sm text-slate-700">{words.unknownWater}</p>
    {result ? <>
      <p role="status" className="mt-4 font-semibold text-slate-900">{words.status} : {statusLabel(result.selected?.status ?? result.overallStatus, fr)}</p>
      <h4 className="mt-3 font-bold text-slate-900">{words.selected} · {preferredPercent} %</h4>{renderPosition(result.selected)}
      {result.optimal ? <><h4 className="mt-4 font-bold text-slate-900">{words.optimal} · {result.optimal.percent} %</h4>{renderPosition(result.optimal)}</> : null}
      <dl className="mt-4 grid gap-2 text-sm text-slate-700 sm:grid-cols-3"><div><dt className="font-semibold">CO₂e indépendant</dt><dd>{independentStatus("carbon", result.independent.carbon?.status)}</dd></div><div><dt className="font-semibold">Eau indépendante</dt><dd>{independentStatus("water", result.independent.water?.status)}</dd></div><div><dt className="font-semibold">Mégots indépendants</dt><dd>{independentStatus("butts", result.independent.butts?.status)}</dd></div></dl>
    </> : null}
    <p className="mt-4 text-xs text-slate-600">{words.caveat}</p>
  </CmmCard>;
}
