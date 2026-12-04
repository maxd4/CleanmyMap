/** CANDIDATE: sensitivity of each output, at fixed preference or best scanned position. */
import { solveAiCleanwalkGoalsV2, type Input, type Position } from './ai-cleanwalk-goal-solver-v2';
import { evaluateSensitivity, weightedSolidity } from './collection-sensitivity';
export type OutputMetric = 'hours' | 'mass' | 'butts' | 'carbon' | 'water' | 'fossilEnergy';
const metrics: readonly OutputMetric[] = ['hours', 'mass', 'butts', 'carbon', 'water', 'fossilEnergy'];
export type Variation = {
    id: string;
    solidity: number;
    low: Input;
    high: Input;
};
function read(p: Position | null, m: OutputMetric) {
    const value = p === null ? null : m === 'hours' ? p.requiredPersonHours : m === 'mass' ? p.wasteKg : m === 'butts' ? p.buttsCount : p[m]?.total ?? null;
    return { value, status: p?.status ?? 'NO_FEASIBLE_CANDIDATE' };
}
export function analyzeCollectionSensitivity(central: Input, variations: readonly Variation[], selection: 'PREFERRED' | 'OPTIMAL' = 'PREFERRED') {
    const select = (i: Input) => { const r = solveAiCleanwalkGoalsV2(i); return selection === 'PREFERRED' ? r.selected : r.optimal; };
    const c = select(central);
    const comparisons = variations.map(v => ({ id: v.id, solidity: v.solidity, low: select(v.low), high: select(v.high) }));
    return Object.fromEntries(metrics.map(m => {
        const assumptions = comparisons.map(v => evaluateSensitivity(v.id, v.solidity, read(c, m), read(v.low, m), read(v.high, m)));
        return [m, { central: read(c, m), assumptions, weightedSolidity: weightedSolidity(assumptions) }];
    })) as Record<OutputMetric, {
        central: ReturnType<typeof read>;
        assumptions: ReturnType<typeof evaluateSensitivity>[];
        weightedSolidity: ReturnType<typeof weightedSolidity>;
    }>;
}
