/** Sensitivity of each output at a fixed preference or the best scanned position. */
import { maximizeCarbonInBudgetV2, solveAiCleanwalkGoalsV2, type Input, type Position } from './ai-cleanwalk-goal-solver-v2';
import { evaluateSensitivity, weightedSolidity } from './collection-sensitivity';
export type OutputMetric = 'hours' | 'mass' | 'butts' | 'carbon' | 'water' | 'fossilEnergy';
const metrics: readonly OutputMetric[] = ['hours', 'mass', 'butts', 'carbon', 'water', 'fossilEnergy'];
export type Variation = {
    id: string;
    solidity: number;
    low: Input;
    high: Input;
    compatibilityIssue?: string;
};
export type SensitivityOperation = 'TARGET_SOLVE' | 'CARBON_BUDGET_SCAN';
function read(p: Position | null, m: OutputMetric) {
    const value = p === null ? null : m === 'hours' ? p.requiredPersonHours : m === 'mass' ? p.wasteKg : m === 'butts' ? p.buttsCount : p[m]?.total ?? null;
    return { value, status: p?.status ?? 'NO_FEASIBLE_CANDIDATE' };
}
export function analyzeCollectionSensitivity(central: Input, variations: readonly Variation[], selection: 'PREFERRED' | 'OPTIMAL' = 'PREFERRED', operation: SensitivityOperation = 'TARGET_SOLVE') {
    const select = (i: Input) => {
        if (operation === 'CARBON_BUDGET_SCAN') {
            const budgetInput: Input = { ...i, targets: { carbon: { mode: 'DISABLED' }, water: { mode: 'DISABLED' }, butts: { mode: 'DISABLED' } } };
            const result = maximizeCarbonInBudgetV2(budgetInput);
            return selection === 'PREFERRED' ? result.selected : result.optimal;
        }
        const result = solveAiCleanwalkGoalsV2(i);
        return selection === 'PREFERRED' ? result.selected : result.optimal;
    };
    const c = select(central);
    const comparisons = variations.map(v => v.compatibilityIssue
        ? { ...v, low: null, high: null }
        : { ...v, low: select(v.low), high: select(v.high) });
    return Object.fromEntries(metrics.map(m => {
        const assumptions = comparisons.map(v => v.compatibilityIssue
            ? { id: v.id, solidity: v.solidity, deviation: null, influence: null, priority: null, feasibilityChanged: false, reason: v.compatibilityIssue }
            : evaluateSensitivity(v.id, v.solidity, read(c, m), read(v.low, m), read(v.high, m)));
        return [m, { central: read(c, m), assumptions, weightedSolidity: weightedSolidity(assumptions) }];
    })) as Record<OutputMetric, {
        central: ReturnType<typeof read>;
        assumptions: ReturnType<typeof evaluateSensitivity>[];
        weightedSolidity: ReturnType<typeof weightedSolidity>;
    }>;
}
