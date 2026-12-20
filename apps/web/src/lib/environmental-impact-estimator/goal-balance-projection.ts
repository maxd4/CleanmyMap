import { z } from "zod";

export const GOAL_METRIC_SCALE = {
  wasteKg: 1_000_000,
  butts: 1,
} as const;

export type GoalMetric = keyof typeof GOAL_METRIC_SCALE;

export type ReconciledGoalSource = {
  metric: GoalMetric;
  quantity: number | null;
  state: "active" | "ineligible";
};

export type ReconciledGoalProgress = {
  progress: {
    wasteKg?: number;
    butts?: number;
  };
};

/** Shared contract for the physical quantities returned by reconciliation.
 * Historical ineligible sources remain in the snapshot without contributing. */
export const reconciledGoalPhysicalBalanceSchema = z.object({
  goals: z.array(z.object({
    progress: z.object({ wasteKg: z.number().nonnegative().optional(), butts: z.number().nonnegative().optional() }),
  })),
  sources: z.array(z.object({
    metric: z.enum(["wasteKg", "butts"]),
    quantity: z.number().int().nonnegative().nullable(),
    state: z.enum(["active", "ineligible"]),
  })),
});

export type GoalMetricBalance = {
  assigned: number | null;
  mobilized: number;
  available: number | null;
  known: number;
  unknown: number;
};

/**
 * Projects assigned, mobilized, and available quantities from a single reconciled
 * `sync_environmental_goal_balance` snapshot without silently converting unknown (`null`)
 * sources into zero.
 */
export function projectGoalMetricBalance(
  sources: readonly ReconciledGoalSource[],
  goals: readonly ReconciledGoalProgress[],
  metric: GoalMetric,
): GoalMetricBalance {
  const metricSources = sources.filter((source) => source.metric === metric && source.state === "active");
  const knownSources = metricSources.filter(
    (source): source is ReconciledGoalSource & { quantity: number } => source.quantity !== null,
  );
  const unknown = metricSources.length - knownSources.length;
  const known = knownSources.length;
  const assigned = known > 0 ? knownSources.reduce((sum, source) => sum + source.quantity, 0) : null;
  const mobilized = goals.reduce((sum, goal) => sum + (goal.progress[metric] ?? 0), 0);
  const available = assigned !== null ? Math.max(0, assigned - mobilized) : null;
  return { assigned, mobilized, available, known, unknown };
}

export function toDisplayGoalMetricBalance(balance: GoalMetricBalance, metric: GoalMetric): GoalMetricBalance {
  const divisor = GOAL_METRIC_SCALE[metric];
  return {
    assigned: balance.assigned !== null ? balance.assigned / divisor : null,
    mobilized: balance.mobilized / divisor,
    available: balance.available !== null ? balance.available / divisor : null,
    known: balance.known,
    unknown: balance.unknown,
  };
}
