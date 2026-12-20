import { it } from 'vitest';
import assert from 'node:assert/strict';
import { COLLECTION_SCIENCE_VERSION, solveAiCleanwalkGoalsV2, maximizeCarbonInBudgetV2, type Factor, type Input, type MaterialFlow, type ButtFlow, type Target } from './ai-cleanwalk-goal-solver-v2';
import { evaluateSensitivity, weightedSolidity } from './collection-sensitivity';
import { analyzeCollectionSensitivity } from './collection-sensitivity-analysis';
import { illustrativeInput, scenarioVariations, type IllustrativeOptions } from './collection-illustrative-model';
const factor = (value: number, unit: string, id = 'fixture'): Factor => ({ value, unit, id, version: 'test', scope: 'collection_recycling', source: 'synthetic test; not scientific evidence', solidity: 1 });
const c = (value: number, id?: string) => factor(value, 'kgCO2e/kg_MPR', id);
const w = (value: number) => factor(value, 'L_consumed/kg_MPR');
const bc = (value: number) => factor(value, 'kgCO2/butt');
const bw = (value: number) => factor(value, 'L_consumed/butt');
const risk = factor(500, 'L_risk/butt');
const disabled: Target = { mode: 'DISABLED' };
const active = (value: number): Target => ({ mode: 'ACTIVE', value });
const unknown: Target = { mode: 'UNKNOWN' };
const material: MaterialFlow = { id: 'plastic', material: 'PLASTIC', share: 1, destination: 'RECYCLING', collectionAllowed: true, incorporationYield: 1, carbonPerKgMpr: c(2.702), waterPerKgMpr: null };
const butts: ButtFlow = { id: 'no-credit', share: 1, destination: 'NO_RECYCLING_CREDIT', treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null };
function input(overrides: Partial<Input> = {}): Input { return { targets: { carbon: active(1), water: disabled, butts: disabled }, materials: [material], buttFlows: [butts], wasteRate: 5, buttRate: 180, rateVersion: 'fixture', preferredPercent: 0, riskLitersPerButt: risk, ...overrides }; }
const close = (a: number | null | undefined, b: number, tol = 1e-8) => { assert.ok(a != null && Math.abs(a - b) <= tol, `${a} != ${b}`); };
it('keeps carbon computable when water target is unknown', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(1), water: unknown, butts: disabled } })); assert.equal(r.selected.status, 'UNKNOWN'); close(r.selected.wasteKg, 1 / 2.702); close(r.selected.carbon?.total, 1); assert.equal(r.independent.carbon?.status, 'FEASIBLE_SCENARIO'); });
it('records the fixed mixed profile assumptions without accepting legacy productivity overrides', () => {
    const provenance = 'Hypothèses élaborées par GPT-6.2 Sol en raisonnement élevé | 2026-12-04 | HYPOTHESIS/PROXY | non calibré expérimentalement';
    const lowRate = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(1), water: disabled, butts: disabled }, wasteRate: 2, rateVersion: 'collection-assumptions-v2.0', scientificContext: { scenarioLevel: 'low', provenance } }));
    const centralRate = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(1), water: disabled, butts: disabled }, wasteRate: 5, rateVersion: 'collection-assumptions-v2.0', scientificContext: { scenarioLevel: 'central', provenance } }));
    assert.equal(lowRate.selected.requiredPersonHours, centralRate.selected.requiredPersonHours);
    assert.equal(lowRate.scientificTrace.assumptions.wasteProductivity.value, 5);
    assert.equal(centralRate.scientificTrace.assumptions.wasteProductivity.value, 5);
    assert.equal(lowRate.scientificTrace.assumptions.wasteProductivity.matchesVersionedScenario, false);
    assert.equal(centralRate.scientificTrace.provenance, provenance);
    assert.equal(lowRate.scientificTrace.qualification, 'HYPOTHESIS_PROXY_UNCALIBRATED');
    assert.equal(lowRate.scientificTrace.chain, 'COLLECTION_TARGETS');
    assert.equal(lowRate.scientificTrace.warning.fr, 'Les objectifs de collecte reposent sur des profils élaborés par GPT-6.2 Sol en raisonnement élevé le 14 décembre 2026. Ces hypothèses ne sont pas calibrées expérimentalement. EcoLogits ne calcule ni ne valide ces objectifs. Ils ne constituent pas une preuve de compensation environnementale.');
    assert.equal(lowRate.scientificTrace.selectedResult.requiredPersonHours, lowRate.selected.requiredPersonHours);
    assert.deepEqual(lowRate.scientificTrace.selectedResult.materials, lowRate.selected.materials);
    assert.ok(lowRate.scientificTrace.factors.some(f => f.id === 'fixture' && f.value === 2.702));
    assert.ok(lowRate.scientificTrace.limits.some(limit => limit.includes('EcoLogits ne calcule, ne valide ni ne compense')));
});
it('keeps discrete corrections inside the declared butt and time ceilings', () => {
    const buttRate = 200;
    const target = (5 * 2.702 + buttRate * .1) * (1.4 / buttRate);
    const r = solveAiCleanwalkGoalsV2(input({ collectionProfileId: 'central', maxButts: 1, maxPersonHours: .01, targets: { carbon: active(target), water: disabled, butts: disabled }, buttFlows: [{ ...butts, destination: 'SPECIALIZED', treatedFraction: 1, acceptsComparability: true, carbonPerTreatedButt: bc(.1) }] })).selected;
    assert.ok(r.buttsCount! <= 1);
    assert.ok(r.requiredPersonHours! <= .01);
    assert.equal(r.status, 'NOT_FOUND');
    assert.equal(r.constraints.carbon, 'UNMET');
});
it('uses the finalized V2.2 identifier for mixed collection profiles', () => { assert.equal(COLLECTION_SCIENCE_VERSION, 'collection-comparison-v2.2'); });
it('does not use 500 L risk as a water constraint', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: disabled, water: active(500), butts: active(1) }, preferredPercent: 100 })); assert.equal(r.selected.status, 'UNKNOWN'); assert.equal(r.selected.buttsCount, 1); assert.equal(r.selected.waterRiskLiters, 500); assert.equal(r.selected.water?.total, null); });
it('keeps an adverse known water contribution incomplete when the simultaneous butt stream is unknown', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(1), water: active(0), butts: disabled }, materials: [{ ...material, waterPerKgMpr: w(-2) }] })); assert.equal(r.selected.status, 'UNKNOWN'); assert.equal(r.selected.constraints.water, 'UNKNOWN'); assert.equal(r.selected.water?.total, null); });
it('zero activity is a known zero even if factors are missing', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(0), water: active(0), butts: active(0) }, materials: [{ ...material, carbonPerKgMpr: null }] })); assert.equal(r.selected.status, 'FEASIBLE_SCENARIO'); assert.equal(r.selected.requiredPersonHours, 0); assert.equal(r.selected.water?.total, 0); });
it('retains floor rounding for whole cigarette butts under a mixed profile', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(.001), water: disabled, butts: disabled }, preferredPercent: 40 })); assert.equal(r.selected.buttsCount, 0); assert.ok(r.selected.wasteKg! > 0); });
it('resolves discrete carbon thresholds after butt flooring for all three profiles', () => {
    for (const [collectionProfileId, buttRate] of [['butts-dominant', 300], ['central', 200], ['waste-dominant', 100]] as const) {
        const buttCarbon = bc(.1);
        const carbonRatePerHour = 5 * 2.702 + buttRate * buttCarbon.value;
        const target = carbonRatePerHour * (1.4 / buttRate);
        const result: ReturnType<typeof solveAiCleanwalkGoalsV2>['selected'] = solveAiCleanwalkGoalsV2(input({
            collectionProfileId,
            targets: { carbon: active(target), water: disabled, butts: disabled },
            buttFlows: [{ ...butts, destination: 'SPECIALIZED', treatedFraction: 1, acceptsComparability: true, carbonPerTreatedButt: buttCarbon }],
        })).selected;
        assert.ok(result.buttsCount! >= 2);
        assert.ok(result.carbon!.total! >= target - 1e-10);
        assert.ok(result.requiredPersonHours! >= 2 / buttRate);
    }
});
it('returns a capped realizable result and retains the unmet target deviation', () => { const i = input({ targets: { carbon: active(10), water: disabled, butts: disabled }, preferredPercent: 40 }); const r = solveAiCleanwalkGoalsV2({ ...i, maxPersonHours: .1 }).selected; assert.equal(r.requiredPersonHours, .1); assert.equal(r.status, 'NOT_FOUND'); assert.ok(r.deviations.carbon! > 0); });
it('keeps projected and theoretical targets distinct from realizable targets when cumulative availability is unknown', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(1), water: disabled, butts: disabled }, timeAvailabilityUnknown: true })).selected; assert.equal(r.status, 'UNKNOWN'); assert.ok(r.reasons.includes('CUMULATIVE_AVAILABILITY_UNKNOWN')); assert.equal(r.theoreticalTarget.carbon, 1); assert.ok(r.projectedTarget.carbon! >= 1); assert.equal(r.realizableTarget.carbon, null); assert.equal(r.deviations.carbon, null); });
it('does not present conditional outputs as realizable when collection availability is unknown', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(1), water: disabled, butts: disabled }, availabilityUnknown: true })).selected; assert.equal(r.status, 'UNKNOWN'); assert.equal(r.projectedTarget.carbon, 1); assert.equal(r.realizableTarget.carbon, null); assert.equal(r.deviations.carbon, null); });
it('preserves active theoretical targets when no position can be resolved', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(7), water: disabled, butts: disabled }, materials: [{ ...material, destination: 'UNKNOWN', carbonPerKgMpr: null, incorporationYield: null }] })).selected; assert.equal(r.status, 'UNKNOWN'); assert.equal(r.theoreticalTarget.carbon, 7); assert.equal(r.projectedTarget.carbon, null); assert.equal(r.realizableTarget.carbon, null); });
it('uses simultaneous elapsed time in the scientific trace equation', () => { const r = solveAiCleanwalkGoalsV2(input()); assert.ok(r.scientificTrace.equations.includes('Durée de collecte simultanée = max(masse projetée / wasteRate, mégots entiers / buttRate); les deux flux partagent les mêmes heures-personnes.')); assert.ok(!r.scientificTrace.equations.some((equation) => equation.includes('temps affecté aux déchets + temps affecté aux mégots'))); });
it('integer butt target uses the simultaneous central profile rather than a single-stream allocation', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: disabled, water: disabled, butts: active(100) }, collectionProfileId: 'central' })); assert.ok(r.selected.buttsCount! >= 100); close(r.selected.requiredPersonHours, .5); close(r.selected.wasteKg, 2.5); });
it('unknown environmental factors leave a positive target unresolved rather than claiming infeasibility', () => { assert.equal(solveAiCleanwalkGoalsV2(input({ materials: [{ ...material, destination: 'UNKNOWN', incorporationYield: null, carbonPerKgMpr: null }] })).selected.status, 'UNKNOWN'); });
it('known contribution survives mixed unknown destination without claiming total', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: disabled, water: disabled, butts: active(180) }, collectionProfileId: 'central', preferredPercent: 40, materials: [{ ...material, share: .7, incorporationYield: .8 }, { ...material, id: 'unknown', share: .3, destination: 'UNKNOWN', incorporationYield: null, carbonPerKgMpr: null }] })); assert.equal(r.selected.status, 'FEASIBLE_SCENARIO'); close(r.selected.wasteKg, 4.5); close(r.selected.carbon?.knownContribution, 4.5 * .7 * .8 * 2.702); assert.equal(r.selected.carbon?.total, null); close(r.selected.coverageByStream?.wasteCarbon, .7); });
it('several routes for one material preserve the mass and MPR balance', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: active(15.1312), water: disabled, butts: disabled }, materials: [{ ...material, share: .7, incorporationYield: .8 }, { ...material, id: 'incin', share: .3, destination: 'INCINERATION_WITH_RECOVERY', incorporationYield: 0 }] })); close(r.selected.wasteKg, 10); close(r.selected.materials[0].incorporatedKg, 5.6); close(r.selected.materials.reduce((a, x) => a + x.collectedKg, 0), 10); assert.equal(r.selected.materials[1].treatmentEmissionsKgCo2e, null); });
it('distinguishes collected, routed, treated and incorporated mass', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: disabled, water: disabled, butts: active(1) }, preferredPercent: 50, materials: [{ ...material, share: .5, treatedFraction: .5, incorporationYield: .8 }, { ...material, id: 'unknown-route', share: .5, destination: 'UNKNOWN', treatedFraction: null, incorporationYield: null, carbonPerKgMpr: null }] })); const [known, unknown] = r.selected.materials; close(known.collectedKg, r.selected.wasteKg! * .5); close(known.orientedKg, known.collectedKg); close(known.treatedKg, known.collectedKg * .5); close(known.incorporatedKg, known.treatedKg! * .8); close(unknown.collectedKg, r.selected.wasteKg! * .5); assert.equal(unknown.orientedKg, null); assert.equal(unknown.treatedKg, null); assert.equal(unknown.incorporatedKg, null); assert.equal(r.selected.carbon?.total, null); });
it('qualified butt fraction applies only to treated count alongside the simultaneous waste stream', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: disabled, water: disabled, butts: active(100) }, collectionProfileId: 'central', buttFlows: [{ ...butts, id: 'qualified', destination: 'SPECIALIZED', treatedFraction: .6, acceptsComparability: true, carbonPerTreatedButt: bc(.0035) }] })); close(r.selected.carbon?.total, r.selected.wasteKg! * 2.702 + r.selected.buttsCount! * .6 * .0035); close(r.selected.buttFlows[0].expectedTreatedCount, r.selected.buttsCount! * .6); });
it('provider carbon requires acceptance and known water contribution remains distinct from an incomplete total', () => { const r = solveAiCleanwalkGoalsV2(input({ targets: { carbon: disabled, water: disabled, butts: active(100) }, preferredPercent: 100, buttFlows: [{ ...butts, id: 'qualified', destination: 'SPECIALIZED', treatedFraction: .6, acceptsComparability: false, carbonPerTreatedButt: bc(.0035), waterPerTreatedButt: bw(1) }] })); assert.equal(r.selected.carbon?.total, null); close(r.selected.water?.knownContribution, r.selected.buttsCount! * .6); assert.equal(r.selected.water?.total, null); });
it('signed energy is preserved and does not become an electric-energy offset', () => { const r = solveAiCleanwalkGoalsV2(input({ materials: [{ ...material, fossilEnergyPerKgMpr: factor(-2.155, 'kWh_fossil/kg_MPR') }] })); close(r.selected.fossilEnergy?.total, -2.155 / 2.702); });
it('rejects unsafe material, invalid units, duplicate flows and invalid input', () => { assert.throws(() => solveAiCleanwalkGoalsV2(input({ materials: [{ ...material, collectionAllowed: false }] }))); assert.throws(() => solveAiCleanwalkGoalsV2(input({ materials: [{ ...material, carbonPerKgMpr: factor(1, 'L_risk/butt') }] }))); assert.throws(() => solveAiCleanwalkGoalsV2(input({ materials: [{ ...material, share: .5 }, { ...material, share: .5 }] }))); assert.throws(() => solveAiCleanwalkGoalsV2(input({ wasteRate: NaN }))); assert.throws(() => solveAiCleanwalkGoalsV2(input({ targets: { carbon: disabled, water: disabled, butts: active(.5) } }))); });
it('zero-share unknown route does not poison known contribution', () => { const r = solveAiCleanwalkGoalsV2(input({ materials: [material, { ...material, id: 'unknown', share: 0, destination: 'UNKNOWN', incorporationYield: null, carbonPerKgMpr: null }] })); close(r.selected.carbon?.total, 1); assert.equal(r.selected.status, 'FEASIBLE_SCENARIO'); });
it('availability is summed by material across its destinations', () => { const r = solveAiCleanwalkGoalsV2(input({ materials: [{ ...material, share: .5 }, { ...material, id: 'second', share: .5 }], availableByMaterialKg: { PLASTIC: .1 } })); assert.equal(r.selected.status, 'NOT_FOUND'); });
it('evaluates only the three fixed mixed profiles and uses central when selected', () => { const r = solveAiCleanwalkGoalsV2(input({ preferredPercent: 40, collectionProfileId: 'central' })); assert.equal(r.positions.length, 3); assert.equal(r.selected.percent, 40); assert.deepEqual(r.positions.map(({ percent }) => percent), [60, 40, 20]); });
it('budget mode respects whole-butt floor, material availability and the time cap', () => { const r = maximizeCarbonInBudgetV2(input({ targets: { carbon: disabled, water: disabled, butts: disabled }, maxPersonHours: .01, maxWasteKg: .02, collectionProfileId: 'central' })); assert.equal(r.positions.length, 3); assert.ok(r.selected.buttsCount! <= 2); assert.ok(r.selected.requiredPersonHours! <= .01); close(r.optimal?.wasteKg, .02); assert.equal(r.scientificTrace.engine.operation, 'CARBON_BUDGET_SCAN'); assert.equal(r.scientificTrace.assumptions.limits.maxPersonHours, .01); });
it('legacy productivity overrides outside the accepted input range are rejected', () => { assert.throws(() => solveAiCleanwalkGoalsV2(input({ wasteRate: 1e-300, maxPersonHours: 1e100, targets: { carbon: active(1e10), water: disabled, butts: disabled } }))); });
it('sensitivity and research priority use uncapped deviations for weighting', () => { const v = (value: number) => ({ value, status: 'FEASIBLE_SCENARIO' }); const a = evaluateSensitivity('a', 2, v(10), v(5), v(25)); const b = evaluateSensitivity('b', 1, v(10), v(5), v(12)); close(a.deviation, 1.5); close(a.influence, 10); close(a.priority, 8); close(weightedSolidity([a, b]).value, 1.75); });
it('zero central, missing data and changed status prevent a spurious aggregated note', () => { const v = (value: number | null, status = 'FEASIBLE_SCENARIO') => ({ value, status }); for (const s of [evaluateSensitivity('a', 2, v(0), v(0), v(1)), evaluateSensitivity('b', 2, v(1), v(null), v(1)), evaluateSensitivity('c', 2, v(1), v(1, 'UNKNOWN'), v(2))]) {
    assert.equal(s.influence, null);
    assert.equal(weightedSolidity([s]).value, null);
} });
const options: IllustrativeOptions = { targets: { carbon: active(10), water: disabled, butts: active(100) }, preferredPercent: 50, maxPersonHours: null, useRecyclingScenario: true, useQualifiedButtScenario: false, residualDestination: 'NO_RECYCLING_CREDIT', unqualifiedButtDestination: 'NO_RECYCLING_CREDIT', factors: { plastic: c(2.702, 'plastic'), aluminium: c(6.407, 'aluminium'), glass: c(1.948, 'glass'), providerButt: null, risk } };
it('central profile, independent butt target and one-at-a-time sensitivity are reproducible', () => { const i = illustrativeInput(options); const r = solveAiCleanwalkGoalsV2(i); assert.equal(r.selected.status, 'FEASIBLE_SCENARIO'); assert.ok(r.selected.wasteKg! > 0); assert.ok(r.selected.buttsCount! >= 100); const a = analyzeCollectionSensitivity(i, scenarioVariations(options)); assert.equal(a.hours.assumptions.length, 3); assert.ok(a.hours.weightedSolidity.value != null); assert.equal(a.water.weightedSolidity.value, null); });
it('all parameter mixes remain normalized and each candidate preserves final constraints', () => { for (const mix of ['plasticHeavy', 'central', 'metalRich'] as const)
    for (const level of ['low', 'central', 'high'] as const) {
        const i = illustrativeInput({ ...options, mix }, level);
        close(i.materials.reduce((a, r) => a + r.share, 0), 1);
        const s = solveAiCleanwalkGoalsV2(i);
        for (const [index, p] of [...s.positions.entries()].filter((entry) => entry[1].status === 'FEASIBLE_SCENARIO')) {
            assert.ok(p.carbon!.total! >= 10 - 1e-9);
            assert.ok(p.buttsCount! >= 100);
            const profileRate = [300, 200, 100][index];
            assert.ok(p.requiredPersonHours! + 1e-10 >= Math.max(p.wasteKg! / 5, p.buttsCount! / profileRate));
        }
    } });
