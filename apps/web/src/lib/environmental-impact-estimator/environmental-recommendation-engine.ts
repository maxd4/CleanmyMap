import { solveAiCleanwalkGoalsV2, type Input as CollectionInput, type Position } from "./ai-cleanwalk-goal-solver-v2";
import { ENVIRONMENTAL_CONTRIBUTIONS, type ContributionActor, type EnvironmentalContribution } from "./environmental-contribution-catalog";

export type ProfessionalProfile = "Code" | "Economy" | "Art" | "Bibliography";
export type RecommendationStrategyId = "field-first" | "balanced" | "source-first";
export type RecommendationLanguage = "fr" | "en";
export type QualifiedImpact = Readonly<Partial<Record<"operational-carbon" | "energy" | "water", number | null>>>;
export type RecommendationConstraints = Readonly<{
  actor: ContributionActor; professionalProfile?: ProfessionalProfile | null; language?: RecommendationLanguage;
  periodDays: number | null; actionHorizonDays: number;
  budgetEUR: number | null; individualHours: number | null; collectiveHours: number | null; mobilizationCapacity: number | null;
  allowedCategories?: readonly EnvironmentalContribution["category"][]; excludedIds?: readonly string[];
  administrativeEligible?: Readonly<Record<string, boolean | null>>; safetyEligible?: Readonly<Record<string, boolean | null>>;
  applicationConditionsConfirmed?: Readonly<Record<string, boolean | null>>;
  incompatibleGroups?: readonly string[];
}>;
export type RecommendationAction = Readonly<{
  id: string; title: string; feasibility: "REALIZABLE" | "NEEDS_INFORMATION"; reason: string;
  costEUR: number | null; durationDays: number | null; personHours: number | null; requiredParticipants: number | null;
  conditions: readonly string[]; steps: readonly string[]; notes: readonly string[];
  benefits: EnvironmentalContribution["benefits"]; sources: readonly string[]; impactClass: EnvironmentalContribution["impactClass"];
}>;
export type RecommendationStrategy = Readonly<{
  id: RecommendationStrategyId; actions: readonly RecommendationAction[]; collection: Position; collectionHours: number | null;
  residualIndicators: readonly string[]; futureReductions: readonly RecommendationAction[];
  historicalContributions: readonly RecommendationAction[]; assumptions: readonly string[];
}>;

const priorities: Readonly<Record<RecommendationStrategyId, readonly EnvironmentalContribution["category"][]>> = {
  "field-first": ["ai-reduction", "waste-prevention", "repair-reuse", "ecological-restoration", "awareness", "mobility", "energy", "digital-sobriety", "climate-finance"],
  balanced: ["ai-reduction", "waste-prevention", "repair-reuse", "mobility", "energy", "digital-sobriety", "ecological-restoration", "awareness", "climate-finance"],
  "source-first": ["ai-reduction", "digital-sobriety", "waste-prevention", "repair-reuse", "mobility", "energy", "awareness", "ecological-restoration", "climate-finance"],
};
function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
function totalEUR(action: EnvironmentalContribution, constraints: RecommendationConstraints): number | null {
  const effort = action.cost;
  if (effort.amount === null || effort.unit !== "EUR" || effort.recurrence !== "ONCE") return null;
  if (effort.basis === "FIXED") return effort.amount;
  if (effort.basis === "PER_PARTICIPANT") {
    const participants = finite(constraints.mobilizationCapacity);
    return participants === null ? null : effort.amount * participants;
  }
  // PER_UNIT quantities and recurring totals are not supplied by this engine.
  return null;
}
function durationDays(action: EnvironmentalContribution): number | null {
  const effort = action.duration;
  return effort.amount !== null && effort.unit === "calendar-day" && effort.basis === "FIXED" && effort.recurrence === "ONCE"
    ? effort.amount : null;
}
function personHours(action: EnvironmentalContribution, constraints: RecommendationConstraints): number | null {
  const effort = action.humanResources;
  if (effort.amount === null || effort.unit !== "person-hour" || effort.recurrence !== "ONCE") return null;
  if (effort.basis === "FIXED") return effort.amount;
  if (effort.basis === "PER_PARTICIPANT") {
    const participants = finite(constraints.mobilizationCapacity);
    return participants === null ? null : effort.amount * participants;
  }
  return null;
}
function requiredParticipants(action: EnvironmentalContribution): number | null {
  const effort = action.humanResources;
  return effort.amount !== null && effort.unit === "participant" && effort.basis === "FIXED" && effort.recurrence === "ONCE"
    ? effort.amount : null;
}
function localReason(language: RecommendationLanguage, missing: readonly string[]): string {
  if (!missing.length) return language === "fr" ? "Les contraintes déclarées permettent cette action." : "The declared constraints allow this action.";
  return language === "fr" ? `À confirmer avant engagement : ${missing.join(", ")}.` : `Confirm before commitment: ${missing.join(", ")}.`;
}
function missingRequirements(input: Readonly<{
  language: RecommendationLanguage; administrative: boolean | null | undefined; safety: boolean | null | undefined;
  conditions: boolean | null | undefined; costEUR: number | null; durationDays: number | null; horizon: number | null;
  personHours: number | null; requiredParticipants: number | null; mobilization: number | null;
  remainingBudgetEUR: number | null; budgetAlreadyUncertain: boolean; remainingHours: number | null; hoursAlreadyUncertain: boolean;
  resourceUnit: EnvironmentalContribution["humanResources"]["unit"];
}>): string[] {
  const { language, administrative, safety, conditions, costEUR, durationDays, horizon, personHours, requiredParticipants,
    mobilization, remainingBudgetEUR, budgetAlreadyUncertain, remainingHours, hoursAlreadyUncertain, resourceUnit } = input;
  const missing: string[] = [];
  if (administrative !== true || safety !== true || conditions !== true) missing.push(language === "fr" ? "éligibilité et conditions de l'action" : "eligibility and action conditions");
  if (costEUR === null) missing.push(language === "fr" ? "coût total en euros" : "total cost in euros");
  if (durationDays === null || horizon === null) missing.push(language === "fr" ? "durée ou horizon" : "duration or action horizon");
  if (personHours === null) missing.push(language === "fr" ? "moyens humains en heures-personnes" : "human resources in person-hours");
  if (requiredParticipants !== null && mobilization === null) missing.push(language === "fr" ? "capacité de mobilisation" : "mobilization capacity");
  if (costEUR !== null && costEUR > 0 && (remainingBudgetEUR === null || budgetAlreadyUncertain)) missing.push(language === "fr" ? "budget disponible" : "available budget");
  if (personHours !== null && personHours > 0 && (remainingHours === null || hoursAlreadyUncertain)) missing.push(language === "fr" ? "disponibilité horaire après collecte" : "hour availability after collection");
  if (resourceUnit === "participant" && requiredParticipants === null) missing.push(language === "fr" ? "effectif requis" : "required participants");
  return missing;
}
function classify(
  action: EnvironmentalContribution,
  constraints: RecommendationConstraints,
  remainingBudgetEUR: number | null,
  budgetAlreadyUncertain: boolean,
  remainingHours: number | null,
  hoursAlreadyUncertain: boolean,
): RecommendationAction | null {
  if (!action.actors.includes(constraints.actor) || constraints.excludedIds?.includes(action.id)
    || (constraints.allowedCategories && !constraints.allowedCategories.includes(action.category))) return null;
  if (action.incompatibilityGroup && constraints.incompatibleGroups?.includes(action.incompatibilityGroup)) return null;

  const administrative = constraints.administrativeEligible?.[action.id];
  const safety = constraints.safetyEligible?.[action.id];
  const conditions = constraints.applicationConditionsConfirmed?.[action.id];
  if (administrative === false || safety === false || conditions === false) return null;

  const language = constraints.language ?? "fr";
  const costEUR = totalEUR(action, constraints);
  const days = durationDays(action);
  const hours = personHours(action, constraints);
  const participants = requiredParticipants(action);
  const horizon = finite(constraints.actionHorizonDays);
  const mobilization = finite(constraints.mobilizationCapacity);
  if (costEUR !== null && remainingBudgetEUR !== null && !budgetAlreadyUncertain && costEUR > remainingBudgetEUR) return null;
  if (hours !== null && remainingHours !== null && !hoursAlreadyUncertain && hours > remainingHours) return null;
  if (days !== null && horizon !== null && days > horizon) return null;
  if (participants !== null && mobilization !== null && participants > mobilization) return null;
  if (mobilization === 0 && action.humanResources.amount !== null && action.humanResources.amount > 0) return null;

  const missing = missingRequirements({ language, administrative, safety, conditions, costEUR, durationDays: days, horizon,
    personHours: hours, requiredParticipants: participants, mobilization, remainingBudgetEUR, budgetAlreadyUncertain,
    remainingHours, hoursAlreadyUncertain, resourceUnit: action.humanResources.unit });

  const localized = action.localized[language];
  return {
    id: action.id, title: localized.title, feasibility: missing.length ? "NEEDS_INFORMATION" : "REALIZABLE",
    reason: localReason(language, missing), costEUR, durationDays: days, personHours: hours, requiredParticipants: participants,
    conditions: localized.conditions, steps: localized.steps, notes: localized.notes,
    benefits: action.benefits, sources: action.sourceIds, impactClass: action.impactClass,
  };
}

function knownCombinedAvailability(constraints: RecommendationConstraints): number | null {
  const individual = finite(constraints.individualHours);
  const collective = finite(constraints.collectiveHours);
  if (individual === null || collective === null) return null;
  const total = individual + collective;
  return Number.isFinite(total) ? total : null;
}

/** Deterministic, explainable selection; collection quantities and gaps come only from V2. */
export function recommendEnvironmentalActions(input: Readonly<{ impacts: QualifiedImpact; collection: CollectionInput; constraints: RecommendationConstraints }>): readonly RecommendationStrategy[] {
  const availableHours = knownCombinedAvailability(input.constraints);
  const collectionMaxPersonHours = availableHours === null ? input.collection.maxPersonHours ?? null
    : input.collection.maxPersonHours == null ? availableHours : Math.min(input.collection.maxPersonHours, availableHours);
  const solved = solveAiCleanwalkGoalsV2({ ...input.collection, maxPersonHours: collectionMaxPersonHours });
  const collect = solved.selected.status === "FEASIBLE_SCENARIO" ? solved.selected
    : solved.positions.find((position) => position.status === "FEASIBLE_SCENARIO") ?? solved.selected;
  const collectionHours = finite(collect.requiredPersonHours);
  const remainingCollectionHours = availableHours === null || collectionHours === null
    ? null : Math.max(0, availableHours - collectionHours);
  const gap = collect.deviations;
  const language = input.constraints.language ?? "fr";
  const uncovered = [
    ...(gap.carbon !== null && gap.carbon > 0 ? [language === "fr" ? "carbone" : "carbon"] : []),
    ...(gap.water !== null && gap.water > 0 ? [language === "fr" ? "eau" : "water"] : []),
    ...(gap.butts !== null && gap.butts > 0 ? [language === "fr" ? "mégots" : "butts"] : []),
    ...(input.impacts["operational-carbon"] == null ? [language === "fr" ? "carbone opérationnel IA" : "AI operational carbon"] : []),
    ...(input.impacts.energy == null ? [language === "fr" ? "énergie d'inférence" : "inference energy"] : []),
    ...(input.impacts.water == null ? [language === "fr" ? "eau d'inférence" : "inference water"] : []),
  ];
  return (Object.keys(priorities) as RecommendationStrategyId[]).map((id) => {
    const rank = new Map(priorities[id].map((category, index) => [category, index]));
    const candidates = ENVIRONMENTAL_CONTRIBUTIONS.filter((item) => item.actors.includes(input.constraints.actor)
      && !input.constraints.excludedIds?.includes(item.id)
      && (!input.constraints.allowedCategories || input.constraints.allowedCategories.includes(item.category)));
    candidates.sort((a, b) => (rank.get(a.category) ?? 99) - (rank.get(b.category) ?? 99) || a.id.localeCompare(b.id));
    let remainingBudget = finite(input.constraints.budgetEUR);
    let budgetUncertain = remainingBudget === null;
    let remainingHours = remainingCollectionHours;
    let hoursUncertain = remainingHours === null;
    const groups = new Set<string>();
    const chosen: RecommendationAction[] = [];
    for (const item of candidates) {
      if (item.incompatibilityGroup && groups.has(item.incompatibilityGroup)) continue;
      const candidate = classify(item, input.constraints, remainingBudget, budgetUncertain, remainingHours, hoursUncertain);
      if (!candidate) continue;
      chosen.push(candidate);
      if (candidate.costEUR === null) budgetUncertain = true;
      else if (remainingBudget !== null) remainingBudget -= candidate.costEUR;
      if (candidate.personHours === null) hoursUncertain = true;
      else if (remainingHours !== null) remainingHours = Math.max(0, remainingHours - candidate.personHours);
      if (item.incompatibilityGroup) groups.add(item.incompatibilityGroup);
    }
    const futureReductions = chosen.filter((action) => action.impactClass === "SOURCE_REDUCTION");
    const historicalContributions = chosen.filter((action) => action.impactClass === "PROJECT_FINANCE" || action.impactClass === "FINANCE_VERIFIED_REDUCTION" || action.impactClass === "SEQUESTRATION");
    const assumptions = language === "fr" ? [
      "Les facteurs, quantités et écarts de collecte proviennent exclusivement du solveur V2.",
      "Aucun bénéfice quantitatif n'est inféré d'une action NA.",
      "Le profil professionnel adapte les conseils uniquement; il ne modifie aucun facteur physique.",
      `Période IA déclarée : ${input.constraints.periodDays ?? "inconnue"} jours; horizon d'action : ${input.constraints.actionHorizonDays} jours.`,
    ] : [
      "Collection factors, quantities and gaps come only from solver V2.",
      "No quantitative benefit is inferred from an NA action.",
      "The professional profile only adapts advice; it changes no physical factor.",
      `Declared AI period: ${input.constraints.periodDays ?? "unknown"} days; action horizon: ${input.constraints.actionHorizonDays} days.`,
    ];
    return { id, actions: chosen, collection: collect, collectionHours, residualIndicators: uncovered,
      futureReductions, historicalContributions, assumptions };
  });
}
