import { solveAiCleanwalkGoalsV2, type Input as CollectionInput, type Position } from "./ai-cleanwalk-goal-solver-v2";
import { ENVIRONMENTAL_CONTRIBUTIONS, type ContributionActor, type EnvironmentalContribution } from "./environmental-contribution-catalog";

export type ProfessionalProfile = "Code" | "Economy" | "Art" | "Bibliography";
export type RecommendationStrategyId = "field-first" | "balanced" | "source-first";
export type QualifiedImpact = Readonly<Partial<Record<"operational-carbon" | "energy" | "water", number | null>>>;
export type RecommendationConstraints = Readonly<{
  actor: ContributionActor; professionalProfile?: ProfessionalProfile | null; periodDays: number | null; actionHorizonDays: number;
  budgetEUR: number | null; individualHours: number | null; collectiveHours: number | null; mobilizationCapacity: number | null;
  allowedCategories?: readonly EnvironmentalContribution["category"][]; excludedIds?: readonly string[];
  administrativeEligible?: Readonly<Record<string, boolean | null>>; safetyEligible?: Readonly<Record<string, boolean | null>>;
  incompatibleGroups?: readonly string[];
}>;
export type RecommendationAction = Readonly<{ id: string; feasibility: "REALIZABLE" | "NEEDS_INFORMATION"; reason: string; costEUR: number | null; durationDays: number | null; personHours: number | null; steps: readonly string[]; benefits: EnvironmentalContribution["benefits"]; sources: readonly string[]; impactClass: EnvironmentalContribution["impactClass"] }>;
export type RecommendationStrategy = Readonly<{ id: RecommendationStrategyId; actions: readonly RecommendationAction[]; collection: Position; collectionHours: number | null; residualIndicators: readonly string[]; futureReductions: readonly RecommendationAction[]; historicalContributions: readonly RecommendationAction[]; assumptions: readonly string[] }>;

const priorities: Readonly<Record<RecommendationStrategyId, readonly EnvironmentalContribution["category"][]>> = {
  "field-first": ["ai-reduction", "waste-prevention", "repair-reuse", "ecological-restoration", "awareness", "mobility", "energy", "digital-sobriety", "climate-finance"],
  balanced: ["ai-reduction", "waste-prevention", "repair-reuse", "mobility", "energy", "digital-sobriety", "ecological-restoration", "awareness", "climate-finance"],
  "source-first": ["ai-reduction", "digital-sobriety", "waste-prevention", "repair-reuse", "mobility", "energy", "awareness", "ecological-restoration", "climate-finance"],
};
function finite(value: number | null | undefined): number | null { return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null; }
function effort(action: EnvironmentalContribution, kind: "cost" | "duration" | "humanResources", constraints: RecommendationConstraints): number | null {
  const value = action[kind];
  if (value.amount === null) return null;
  if (value.basis === "PER_PARTICIPANT") return value.amount * (finite(constraints.mobilizationCapacity) ?? 1);
  return value.amount;
}
function classify(action: EnvironmentalContribution, c: RecommendationConstraints): RecommendationAction | null {
  if (!action.actors.includes(c.actor) || c.excludedIds?.includes(action.id) || (c.allowedCategories && !c.allowedCategories.includes(action.category))) return null;
  if (action.incompatibilityGroup && c.incompatibleGroups?.includes(action.incompatibilityGroup)) return null;
  const admin = c.administrativeEligible?.[action.id]; const safe = c.safetyEligible?.[action.id];
  if (admin === false || safe === false) return null;
  const cost = effort(action, "cost", c), days = effort(action, "duration", c), hours = effort(action, "humanResources", c);
  const requiresInfo = admin === null || safe === null || cost === null || hours === null || days === null;
  if (cost !== null && c.budgetEUR !== null && cost > c.budgetEUR) return null;
  const availableHours = Math.max(0, finite(c.individualHours) ?? 0) + Math.max(0, finite(c.collectiveHours) ?? 0);
  if (hours !== null && hours > availableHours) return null;
  if (days !== null && days > c.actionHorizonDays) return null;
  const localized = action.localized.fr;
  return { id: action.id, feasibility: requiresInfo ? "NEEDS_INFORMATION" : "REALIZABLE", reason: requiresInfo ? "Confirmer les coûts, moyens humains, délais et/ou l'éligibilité avant engagement." : "Respecte les contraintes déclarées.", costEUR: cost, durationDays: days, personHours: hours, steps: localized.steps, benefits: action.benefits, sources: action.sourceIds, impactClass: action.impactClass };
}

/** Deterministic, explainable selection; collection quantities and gaps come only from V2. */
export function recommendEnvironmentalActions(input: Readonly<{ impacts: QualifiedImpact; collection: CollectionInput; constraints: RecommendationConstraints }>): readonly RecommendationStrategy[] {
  const solved = solveAiCleanwalkGoalsV2(input.collection);
  const gap = solved.selected.deviations;
  const uncovered = [ ...(gap.carbon !== null && gap.carbon > 0 ? ["carbon"] : []), ...(gap.water !== null && gap.water > 0 ? ["water"] : []), ...(gap.butts !== null && gap.butts > 0 ? ["butts"] : []), ...(input.impacts["operational-carbon"] == null ? ["IA operational carbon"] : []), ...(input.impacts.energy == null ? ["inference energy"] : []), ...(input.impacts.water == null ? ["inference water"] : []) ];
  return (Object.keys(priorities) as RecommendationStrategyId[]).map((id) => {
    const candidates = ENVIRONMENTAL_CONTRIBUTIONS.map((item) => classify(item, input.constraints)).filter((item): item is RecommendationAction => item !== null);
    const rank = new Map(priorities[id].map((category, index) => [category, index]));
    candidates.sort((a, b) => {
      const aa = ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === a.id)!; const bb = ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === b.id)!;
      return (rank.get(aa.category) ?? 99) - (rank.get(bb.category) ?? 99) || a.id.localeCompare(b.id);
    });
    let budget = finite(input.constraints.budgetEUR), hours = (finite(input.constraints.individualHours) ?? 0) + (finite(input.constraints.collectiveHours) ?? 0);
    const groups = new Set<string>(); const chosen: RecommendationAction[] = [];
    for (const candidate of candidates) {
      const item = ENVIRONMENTAL_CONTRIBUTIONS.find((action) => action.id === candidate.id)!;
      if (item.incompatibilityGroup && groups.has(item.incompatibilityGroup)) continue;
      if (candidate.costEUR !== null && budget !== null && candidate.costEUR > budget) continue;
      if (candidate.personHours !== null && candidate.personHours > hours) continue;
      if (candidate.costEUR !== null && budget !== null) budget -= candidate.costEUR;
      if (candidate.personHours !== null) hours -= candidate.personHours;
      if (item.incompatibilityGroup) groups.add(item.incompatibilityGroup);
      chosen.push(candidate);
    }
    const futureReductions = chosen.filter((action) => action.impactClass === "SOURCE_REDUCTION");
    const historicalContributions = chosen.filter((action) => action.impactClass === "PROJECT_FINANCE" || action.impactClass === "FINANCE_VERIFIED_REDUCTION" || action.impactClass === "SEQUESTRATION");
    const collect = solved.selected.status === "FEASIBLE_SCENARIO" ? solved.selected : solved.positions.find((position) => position.status === "FEASIBLE_SCENARIO") ?? solved.selected;
    return { id, actions: chosen, collection: collect, collectionHours: finite(collect.requiredPersonHours), residualIndicators: uncovered, futureReductions, historicalContributions, assumptions: ["Les facteurs, quantités et écarts de collecte proviennent exclusivement du solveur V2.", "Aucun bénéfice quantitatif n'est inféré d'une action NA.", "Le profil professionnel adapte les conseils uniquement; il ne modifie aucun facteur physique.", `Période IA déclarée: ${input.constraints.periodDays ?? "inconnue"} jours; horizon d'action: ${input.constraints.actionHorizonDays} jours.`] };
  });
}
