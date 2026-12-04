/** CANDIDATE: target apps/web/src/lib/environmental-impact-estimator/collection-sensitivity.ts */
export type SensitivityValue = {
    value: number | null;
    status: string;
};
export type Sensitivity = {
    id: string;
    solidity: number;
    deviation: number | null;
    influence: number | null;
    priority: number | null;
    feasibilityChanged: boolean;
    reason: string | null;
};
export function evaluateSensitivity(id: string, solidity: number, central: SensitivityValue, low: SensitivityValue, high: SensitivityValue): Sensitivity {
    if (!Number.isFinite(solidity) || solidity < 0 || solidity > 10)
        throw new Error('Invalid solidity');
    const feasibilityChanged = low.status !== central.status || high.status !== central.status;
    const empty = { id, solidity, feasibilityChanged, deviation: null, influence: null, priority: null };
    if (feasibilityChanged)
        return { ...empty, reason: 'STATUS_CHANGED' };
    const [c, l, h] = [central.value, low.value, high.value];
    if (c === null || l === null || h === null || ![c, l, h].every(Number.isFinite))
        return { ...empty, reason: 'UNKNOWN_OR_NON_FINITE' };
    if (c === 0)
        return { ...empty, reason: 'ZERO_BASELINE' };
    const deviation = Math.max(Math.abs((l - c) / c), Math.abs((h - c) / c));
    if (!Number.isFinite(deviation))
        return { ...empty, reason: 'NON_FINITE_DEVIATION' };
    const influence = 10 * Math.min(1, deviation);
    return { id, solidity, feasibilityChanged, deviation, influence, priority: (10 - solidity) * influence / 10, reason: null };
}
export function weightedSolidity(values: readonly Sensitivity[]): {
    value: number | null;
    reason: string | null;
} {
    if (values.length === 0 || values.some(v => v.deviation === null || v.feasibilityChanged))
        return { value: null, reason: 'INCOMPLETE_SENSITIVITY' };
    const max = Math.max(...values.map(v => v.deviation!));
    if (max === 0)
        return { value: null, reason: 'NO_VARIATION' };
    const denominator = values.reduce((a, v) => a + v.deviation! / max, 0);
    const numerator = values.reduce((a, v) => a + v.solidity * v.deviation! / max, 0);
    return { value: numerator / denominator, reason: null };
}
