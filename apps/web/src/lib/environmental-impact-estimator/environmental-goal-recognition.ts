import { CURRENT_INTERSTRUCTURE_COOPERATION } from "@/lib/gamification/progression/current-milestones";

export const ENVIRONMENTAL_GOAL_STEPS = [25, 50, 75, 100] as const;
export type GoalMetric = "wasteKg" | "butts";
export type GoalQuantities = Partial<Record<GoalMetric, number | null>>;

/** Contextual progress is rebuilt from current allocations, including after revocation. */
export function environmentalGoalRecognition(targets: GoalQuantities, progress: GoalQuantities | null) {
  const metrics = (["wasteKg", "butts"] as const).flatMap(metric => {
    const target = targets[metric];
    if (typeof target !== "number" || !Number.isFinite(target) || target <= 0) return [];
    const amount = progress === null || progress[metric] === null ? null : progress[metric] ?? 0;
    const valid = amount !== null && Number.isFinite(amount) && amount >= 0 ? amount : null;
    const percent = valid === null ? null : Math.min(100, 100 * valid / target);
    return [{ metric, percent, steps: ENVIRONMENTAL_GOAL_STEPS.filter(step => percent !== null && percent >= step),
      complete: percent === 100 }];
  });
  const firstMobilization = progress !== null && (["wasteKg", "butts"] as const)
    .some(metric => typeof progress[metric] === "number" && Number.isFinite(progress[metric]) && progress[metric]! > 0);
  return { metrics, firstMobilization,
    complete: metrics.length > 0 && metrics.every(m => m.complete) };
}

export function interstructureRecognitionText(locale: "fr" | "en") {
  return locale === "fr"
    ? { title: CURRENT_INTERSTRUCTURE_COOPERATION.label, description: CURRENT_INTERSTRUCTURE_COOPERATION.description }
    : { title: "Interstructure cooperation", description: "An eligible completed action with at least two explicitly selected contributing structures." };
}
