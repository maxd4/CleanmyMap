import { COLLECTION_ASSUMPTIONS_PROVENANCE, COLLECTION_ASSUMPTIONS_VERSION, COLLECTION_PROFILES, collectionProfile, type CollectionProfileId, type ScenarioLevel } from "./collection-scenario-parameters";
import { projectCollectionClimateBalance, type CollectionClimateScenario } from "./collection-treatment-ledger";

/** Pure successor of ai-cleanwalk-goal-solver.ts, with no UI or database dependency.
 * Registry adapter must resolve qualified factors from the existing owner; no second BNR registry.
 * Fixed mix and grid, not a global mixed-integer optimum. Positive goals are minimum thresholds.
 */
export const COLLECTION_SCIENCE_VERSION = 'collection-comparison-v2.2';
export type Target = {
    mode: 'DISABLED';
} | {
    mode: 'UNKNOWN';
} | {
    mode: 'ACTIVE';
    value: number;
};
export type Metric = 'carbon' | 'water' | 'butts';
export type Destination = 'RECYCLING' | 'REUSE' | 'INCINERATION_WITH_RECOVERY' | 'INCINERATION_NO_RECOVERY' | 'LANDFILL' | 'SPECIALIZED' | 'NO_RECYCLING_CREDIT' | 'UNKNOWN';
export type Factor = {
    value: number;
    id: string;
    version: string;
    solidity: number;
    source: string;
    unit: string;
    scope: string;
};
export type MaterialFlow = {
    id: string;
    material: string;
    share: number;
    destination: Destination;
    collectionAllowed: boolean;
    /** Conditional admission after orientation. Absent for historical composite rates. */
    admissionFraction?: number | null;
    treatedFraction?: number | null;
    incorporationYield: number | null;
    carbonPerKgMpr: Factor | null;
    waterPerKgMpr: Factor | null;
    fossilEnergyPerKgMpr?: Factor | null;
};
export type ButtFlow = {
    id: string;
    share: number;
    destination: Destination;
    treatedFraction: number | null;
    acceptsComparability: boolean;
    carbonPerTreatedButt: Factor | null;
    waterPerTreatedButt: Factor | null;
};
export type Input = {
    targets: Record<Metric, Target>;
    materials: readonly MaterialFlow[];
    buttFlows: readonly ButtFlow[];
    wasteRate: number;
    buttRate: number;
    rateVersion: string;
    preferredPercent: number;
    collectionProfileId?: CollectionProfileId;
    maxPersonHours?: number | null;
    timeAvailabilityUnknown?: boolean;
    availabilityUnknown?: boolean;
    maxWasteKg?: number | null;
    maxButts?: number | null;
    availableByMaterialKg?: Readonly<Record<string, number>>;
    riskLitersPerButt: Factor;
    /** User-selected residual route retained when its current fraction is zero. */
    residualDestination?: Destination;
    /** Provenance supplied by the scenario owner; never inferred from output values. */
    scientificContext?: { readonly scenarioLevel: ScenarioLevel; readonly provenance: string };
    /** Opt-in signed scenario projection; historical carbon targets retain their reference basis. */
    climateScenario?: CollectionClimateScenario;
    collectionClimateReferenceVersion?: string;
};
type Quantity = {
    knownContribution: number;
    total: number | null;
    coverage: number | null;
};
type Status = 'FEASIBLE_SCENARIO' | 'INFEASIBLE' | 'UNKNOWN' | 'OVER_BUDGET' | 'NOT_FOUND';
export type Position = {
    climateBalance?: ReturnType<typeof projectCollectionClimateBalance>;
    percent: number;
    actualButtPercent: number | null;
    status: Status;
    requiredPersonHours: number | null;
    wasteKg: number | null;
    buttsCount: number | null;
    carbon: Quantity | null;
    water: Quantity | null;
    coverageByStream: {
        wasteCarbon: number | null;
        buttCarbon: number | null;
        wasteWater: number | null;
        buttWater: number | null;
    } | null;
    fossilEnergy: Quantity | null;
    waterRiskLiters: number | null;
    theoreticalTarget: Record<Metric, number | null>;
    projectedTarget: Record<Metric, number | null>;
    realizableTarget: Record<Metric, number | null>;
    deviations: Record<Metric, number | null>;
    constraints: Record<Metric, 'DISABLED' | 'UNKNOWN' | 'MET' | 'UNMET'>;
    reasons: string[];
    materials: {
        id: string;
        material: string;
        collectedKg: number;
        orientedKg: number | null;
        admittedKg?: number | null;
        treatedKg: number | null;
        incorporatedKg: number | null;
        recyclingCarbon: number | null;
        netWaterSavings: number | null;
        fossilEnergySavings: number | null;
        treatmentEmissionsKgCo2e: null;
        netTreatmentClimateKgCo2e: null;
    }[];
    buttFlows: {
        id: string;
        destination: Destination;
        expectedAllocatedCount: number;
        expectedTreatedCount: number | null;
        carbonKnownContributionKgCo2e: number | null;
    }[];
};
const metrics: readonly Metric[] = ['carbon', 'water', 'butts'];
function buildScientificTrace(i: Input, operation: "TARGET_SOLVE" | "CARBON_BUDGET_SCAN", selection: { selectedPercent: number; optimalPercent: number | null; status: string; selectedResult: Position }) {
    const level = i.scientificContext?.scenarioLevel;
    const factors = [i.riskLitersPerButt, ...i.materials.flatMap(row => [row.carbonPerKgMpr, row.waterPerKgMpr, row.fossilEnergyPerKgMpr]), ...i.buttFlows.flatMap(row => [row.carbonPerTreatedButt, row.waterPerTreatedButt])]
        .filter((factor): factor is Factor => factor != null);
    const versionedRate = (key: "wasteRate" | "buttRate", usedValue: number) => {
        const profile = collectionProfile(i.collectionProfileId ?? 'central');
        const canonicalScenarioValue = key === 'wasteRate' ? profile.wasteKgPerPersonHour : profile.buttsPerPersonHour;
        return { id: key === 'wasteRate' ? 'waste-rate' : 'butt-rate', version: i.rateVersion, value: usedValue, canonicalScenarioValue, unit: key === 'wasteRate' ? 'kg/person-hour' : 'butts/person-hour', solidity: 2, provenance: i.scientificContext?.provenance ?? COLLECTION_ASSUMPTIONS_PROVENANCE, scope: 'Fixed mixed collection profile; uncalibrated hypothesis.', sources: ['documentation/product/SCIENTIFIC_PROTOCOL.md'], matchesVersionedScenario: i.rateVersion === COLLECTION_ASSUMPTIONS_VERSION && canonicalScenarioValue === usedValue };
    };
    return {
        schemaVersion: "collection-solver-trace-v1" as const,
        chain: "COLLECTION_TARGETS" as const,
        engine: { id: "ai-cleanwalk-goal-solver-v2", version: COLLECTION_SCIENCE_VERSION, operation },
        qualification: "HYPOTHESIS_PROXY_UNCALIBRATED" as const,
        provenance: i.scientificContext?.provenance ?? COLLECTION_ASSUMPTIONS_PROVENANCE,
        scenarioLevel: level ?? null,
        scenarioAssumptionsVersion: i.rateVersion,
        inputs: structuredClone(i),
        assumptions: {
            wasteProductivity: versionedRate("wasteRate", i.wasteRate),
            buttProductivity: versionedRate("buttRate", i.buttRate),
            collectionProfileId: i.collectionProfileId ?? "central",
            targets: structuredClone(i.targets),
            limits: { maxPersonHours: i.maxPersonHours ?? null, maxWasteKg: i.maxWasteKg ?? null, maxButts: i.maxButts ?? null, availableByMaterialKg: structuredClone(i.availableByMaterialKg ?? null) },
            materialCompositionAndRoutes: structuredClone(i.materials),
            buttDestinations: structuredClone(i.buttFlows),
            waterRiskProxy: structuredClone(i.riskLitersPerButt),
        },
        factors: [...new Map(factors.map(factor => [`${factor.id}@${factor.version}`, structuredClone(factor)])).values()],
        equations: [
            "Déchets collectés = masse projetée × parts massiques des flux.",
            "Durée de collecte simultanée = max(masse projetée / wasteRate, mégots entiers / buttRate); les deux flux partagent les mêmes heures-personnes.",
            "Mégots entiers = discrétisation entière appliquée par le solveur V2; les flux/fractions de traitement s'appliquent ensuite aux quantités traitées.",
            "Contributions carbone/eau/énergie fossile connues = quantités × facteurs de filière et rendements; toute part inconnue conserve le total à NA.",
            operation === "TARGET_SOLVE" ? "Le solveur compare les objectifs aux résultats compatibles de chacun des trois profils mixtes." : "Le mode budget compare les trois profils mixtes sous le plafond et ne constitue pas un optimum global continu/discret.",
        ],
        resultSelection: selection,
        selectedResult: structuredClone(selection.selectedResult),
        warning: {
            fr: "Les objectifs de collecte reposent sur des profils élaborés par GPT-6.2 Sol en raisonnement élevé le 14 décembre 2026. Ces hypothèses ne sont pas calibrées expérimentalement. EcoLogits ne calcule ni ne valide ces objectifs. Ils ne constituent pas une preuve de compensation environnementale.",
            en: "Collection goals rely on profiles developed by GPT-6.2 Sol in high reasoning mode on December 14, 2026. These assumptions have not been experimentally calibrated. EcoLogits neither calculates nor validates these goals. They are not evidence of environmental compensation.",
        },
        limits: [
            "Cette trace porte exclusivement sur les objectifs de collecte; EcoLogits ne calcule, ne valide ni ne compense ces résultats.",
            "Les profils mixtes versionnés proviennent de GPT-6.2 Sol en raisonnement élevé le 14 décembre 2026; ils ne sont pas calibrés expérimentalement.",
            "Les facteurs environnementaux conservent leurs références externes indépendamment des hypothèses de productivité et de collecte.",
            "Les masses, filières, traitements ou facteurs manquants demeurent inconnus; les totaux incomplets ne sont pas ramenés à zéro.",
        ],
    };
}
const TOL = 1e-10;
function assertNumber(n: number, label: string, max = Number.MAX_SAFE_INTEGER) { if (!Number.isFinite(n) || n < 0 || n > max)
    throw new Error(`Invalid ${label}`); }
function assertFactor(f: Factor | null | undefined, signed: boolean, units: readonly string[]) { if (f == null)
    return; if (!Number.isFinite(f.value) || Math.abs(f.value) > Number.MAX_SAFE_INTEGER || (!signed && f.value < 0) || !f.id || !f.version || !f.source || !f.scope || !units.includes(f.unit) || !Number.isFinite(f.solidity) || f.solidity < 0 || f.solidity > 10)
    throw new Error('Invalid factor/provenance'); }
function assertShares(rows: readonly {
    id: string;
    share: number;
}[]) { const seen = new Set<string>(); let s = 0; for (const r of rows) {
    if (!r.id || seen.has(r.id))
        throw new Error('Duplicate or missing flow id');
    seen.add(r.id);
    assertNumber(r.share, 'share', 1);
    s += r.share;
} if (Math.abs(s - 1) > TOL)
    throw new Error('Flow shares must sum to 1'); }
function assertInput(i: Input) {
    assertNumber(i.wasteRate, 'wasteRate');
    assertNumber(i.buttRate, 'buttRate');
    if (!i.rateVersion)
        throw new Error('Missing rate provenance');
    if (!Number.isInteger(i.preferredPercent) || i.preferredPercent < 0 || i.preferredPercent > 100)
        throw new Error('Invalid percent');
    for (const m of metrics) {
        const t = i.targets[m];
        if (!t || !['ACTIVE', 'UNKNOWN', 'DISABLED'].includes(t.mode))
            throw new Error('Invalid target');
        if (t.mode === 'ACTIVE') {
            assertNumber(t.value, m);
            if (m === 'butts' && !Number.isSafeInteger(t.value))
                throw new Error('Butt target must be integer');
        }
    }
    for (const [name, v] of [['time', i.maxPersonHours], ['mass', i.maxWasteKg], ['butts', i.maxButts]] as const)
        if (v != null) {
            assertNumber(v, name);
            if (name === 'butts' && !Number.isSafeInteger(v))
                throw new Error('Butt availability must be integer');
        }
    for (const [material, v] of Object.entries(i.availableByMaterialKg ?? {})) {
        if (!material)
            throw new Error('Invalid availability material');
        assertNumber(v, 'material availability');
    }
    assertShares(i.materials);
    assertShares(i.buttFlows);
    if (!i.riskLitersPerButt)
        throw new Error('Missing risk factor');
    assertFactor(i.riskLitersPerButt, false, ['L_risk/butt']);
    const destinations: readonly Destination[] = ['RECYCLING', 'REUSE', 'INCINERATION_WITH_RECOVERY', 'INCINERATION_NO_RECOVERY', 'LANDFILL', 'SPECIALIZED', 'NO_RECYCLING_CREDIT', 'UNKNOWN'];
    for (const r of i.materials) {
        if (!destinations.includes(r.destination) || !r.material || typeof r.collectionAllowed !== 'boolean' || (r.share > 0 && !r.collectionAllowed))
            throw new Error('Invalid or unsafe material flow');
        if (r.incorporationYield !== null)
            assertNumber(r.incorporationYield, 'incorporationYield', 1);
        if (r.treatedFraction != null)
            assertNumber(r.treatedFraction, 'treatedFraction', 1);
        if (r.admissionFraction != null)
            assertNumber(r.admissionFraction, 'admissionFraction', 1);
        if (r.destination !== 'RECYCLING' && r.incorporationYield !== null && r.incorporationYield !== 0)
            throw new Error('No incorporation outside recycling');
        assertFactor(r.carbonPerKgMpr, true, ['kgCO2e/kg_MPR']);
        assertFactor(r.waterPerKgMpr, true, ['L_consumed/kg_MPR']);
        assertFactor(r.fossilEnergyPerKgMpr, true, ['kWh_fossil/kg_MPR']);
    }
    for (const r of i.buttFlows) {
        if (!destinations.includes(r.destination) || typeof r.acceptsComparability !== 'boolean')
            throw new Error('Invalid butt flow');
        if (r.treatedFraction !== null)
            assertNumber(r.treatedFraction, 'treatedFraction', 1);
        assertFactor(r.carbonPerTreatedButt, true, ['kgCO2/butt', 'kgCO2e/butt']);
        assertFactor(r.waterPerTreatedButt, true, ['L_consumed/butt']);
    }
}
export function materialFactor(r: MaterialFlow, metric: 'carbon' | 'water' | 'fossilEnergy'): number | null {
    if (r.destination === 'UNKNOWN')
        return null;
    if (r.destination !== 'RECYCLING')
        return metric === 'carbon' || metric === 'fossilEnergy' ? 0 : null;
    if (r.incorporationYield === 0)
        return 0;
    const f = metric === 'carbon' ? r.carbonPerKgMpr : metric === 'water' ? r.waterPerKgMpr : r.fossilEnergyPerKgMpr;
    return r.incorporationYield === null || f == null || r.admissionFraction === null
        || (r.admissionFraction !== undefined && r.treatedFraction == null)
        ? null : (r.admissionFraction ?? 1) * (r.treatedFraction ?? 1) * r.incorporationYield * f.value;
}
function buttFactor(r: ButtFlow, metric: 'carbon' | 'water'): number | null {
    if (r.destination === 'UNKNOWN')
        return null;
    if (r.destination !== 'RECYCLING' && r.destination !== 'SPECIALIZED')
        return metric === 'carbon' ? 0 : null;
    if (r.treatedFraction === 0)
        return 0;
    if ((metric === 'carbon' && !r.acceptsComparability) || r.treatedFraction === null)
        return null;
    const f = metric === 'carbon' ? r.carbonPerTreatedButt : r.waterPerTreatedButt;
    return f == null ? null : r.treatedFraction * f.value;
}
function quantity<T extends {
    share: number;
}>(rows: readonly T[], amount: number, factor: (r: T) => number | null): Quantity {
    if (amount === 0)
        return { knownContribution: 0, total: 0, coverage: null };
    let known = 0, coverage = 0, complete = true;
    for (const r of rows) {
        if (r.share === 0)
            continue;
        const f = factor(r);
        if (f === null) {
            complete = false;
            continue;
        }
        known += amount * r.share * f;
        coverage += r.share;
    }
    if (!Number.isFinite(known))
        throw new Error('Non-finite projection');
    return { knownContribution: known, total: complete ? known : null, coverage: Math.min(1, coverage) };
}
function sum(a: Quantity, b: Quantity): Quantity { const knownContribution = a.knownContribution + b.knownContribution; if (!Number.isFinite(knownContribution))
    throw new Error('Non-finite projection'); return { knownContribution, total: a.total === null || b.total === null ? null : knownContribution, coverage: null }; }
function empty(percent: number, status: Status, reason: string, i: Input): Position { const theoreticalTarget = Object.fromEntries(metrics.map((m) => [m, i.targets[m].mode === 'ACTIVE' ? i.targets[m].value : null])) as Position['theoreticalTarget']; return { percent, actualButtPercent: null, status, requiredPersonHours: null, wasteKg: null, buttsCount: null, carbon: null, water: null, coverageByStream: null, fossilEnergy: null, waterRiskLiters: null, theoreticalTarget, projectedTarget: { carbon: null, water: null, butts: null }, realizableTarget: { carbon: null, water: null, butts: null }, deviations: { carbon: null, water: null, butts: null }, constraints: Object.fromEntries(metrics.map(m => [m, i.targets[m].mode === 'DISABLED' ? 'DISABLED' : 'UNKNOWN'])) as Position['constraints'], reasons: [reason], materials: [], buttFlows: [] }; }
function materialMassLimit(i: Input): number {
    const shares = new Map<string, number>();
    for (const row of i.materials)
        shares.set(row.material, (shares.get(row.material) ?? 0) + row.share);
    let limit = i.maxWasteKg ?? Infinity;
    for (const [material, value] of Object.entries(i.availableByMaterialKg ?? {})) {
        const share = shares.get(material) ?? 0;
        if (share > 0)
            limit = Math.min(limit, value / share);
    }
    return limit;
}
function projectReference(i: Input, percent: number, mass: number, n: number): Position {
    const wt = mass === 0 ? 0 : mass / i.wasteRate, bt = n === 0 ? 0 : n / i.buttRate, h = Math.max(wt, bt);
    if (![mass, h, n, n * i.riskLitersPerButt.value].every(Number.isFinite) || !Number.isSafeInteger(n) || mass < 0 || mass > Number.MAX_SAFE_INTEGER || h > Number.MAX_SAFE_INTEGER || n < 0)
        return empty(percent, 'UNKNOWN', 'NUMERIC_LIMIT', i);
    const wasteCarbon = quantity(i.materials, mass, r => materialFactor(r, 'carbon')), buttCarbon = quantity(i.buttFlows, n, r => buttFactor(r, 'carbon'));
    const wasteWater = quantity(i.materials, mass, r => materialFactor(r, 'water')), buttWater = quantity(i.buttFlows, n, r => buttFactor(r, 'water'));
    const carbon = sum(wasteCarbon, buttCarbon), water = sum(wasteWater, buttWater);
    const coverageByStream = { wasteCarbon: wasteCarbon.coverage, buttCarbon: buttCarbon.coverage, wasteWater: wasteWater.coverage, buttWater: buttWater.coverage };
    const fossilEnergy = quantity(i.materials, mass, r => materialFactor(r, 'fossilEnergy'));
    const outputs = { carbon: carbon.total, water: water.total, butts: n };
    const contestedGlass = i.materials.some(row => row.share > 0 && row.destination === 'RECYCLING'
        && row.carbonPerKgMpr?.id === 'ademe-bnr-glass-incorporation-2021-exploratory'
        && row.carbonPerKgMpr.version === '2021.2-exploratory');
    const constraints = Object.fromEntries(metrics.map(m => { const t = i.targets[m], v = outputs[m]; return [m, t.mode === 'DISABLED' ? 'DISABLED' : t.mode === 'UNKNOWN' || v === null || (m === 'carbon' && contestedGlass) ? 'UNKNOWN' : v >= t.value - 1e-12 * Math.abs(t.value) ? 'MET' : 'UNMET']; })) as Position['constraints'];
    const reasons: string[] = [];
    let status: Status = 'FEASIBLE_SCENARIO';
    if (i.maxPersonHours != null && h > i.maxPersonHours + 1e-12 * Math.abs(i.maxPersonHours)) {
        status = 'OVER_BUDGET';
        reasons.push('TIME_CAP');
    }
    if (mass > materialMassLimit(i) || (i.maxButts != null && n > i.maxButts)) {
        status = 'NOT_FOUND';
        reasons.push('AVAILABILITY');
    }
    if (Object.values(constraints).includes('UNMET')) {
        if (status === 'FEASIBLE_SCENARIO')
            status = 'NOT_FOUND';
        reasons.push('UNMET_CONSTRAINT');
    }
    if (Object.values(constraints).includes('UNKNOWN')) {
        if (status === 'FEASIBLE_SCENARIO')
            status = 'UNKNOWN';
        reasons.push('UNKNOWN_CONSTRAINT');
    }
    if (i.timeAvailabilityUnknown) {
        status = 'UNKNOWN';
        reasons.push('CUMULATIVE_AVAILABILITY_UNKNOWN');
    }
    if (i.availabilityUnknown) {
        status = 'UNKNOWN';
        reasons.push('COLLECTION_AVAILABILITY_UNKNOWN');
    }
    const waterRiskLiters = n * i.riskLitersPerButt.value;
    const contribution = (amount: number, factor: number | null) => amount === 0 ? 0 : factor === null ? null : amount * factor;
    const theoreticalTarget = Object.fromEntries(metrics.map((m) => [m, i.targets[m].mode === 'ACTIVE' ? i.targets[m].value : null])) as Position['theoreticalTarget'];
    const projectedTarget = outputs;
    const availabilityUnknown = i.timeAvailabilityUnknown === true || i.availabilityUnknown === true;
    const realizableTarget = availabilityUnknown ? { carbon: null, water: null, butts: null }
        : contestedGlass && i.targets.carbon.mode === 'ACTIVE' ? { ...outputs, carbon: null } : outputs;
    const deviations = Object.fromEntries(metrics.map((m) => [m, theoreticalTarget[m] === null || realizableTarget[m] === null ? null : Math.max(0, theoreticalTarget[m]! - realizableTarget[m]!)])) as Position['deviations'];
    return { percent, actualButtPercent: h === 0 ? null : 100 * bt / h, status, requiredPersonHours: h, wasteKg: mass, buttsCount: n, carbon, water, coverageByStream, fossilEnergy, waterRiskLiters, theoreticalTarget, projectedTarget, realizableTarget, deviations, constraints, reasons, materials: i.materials.map(r => { const collectedKg = mass * r.share; const orientedKg = r.destination === 'UNKNOWN' ? null : collectedKg; const admittedKg = collectedKg === 0 ? 0 : r.destination === 'RECYCLING' && r.admissionFraction != null ? collectedKg * r.admissionFraction : null; const treatedKg = collectedKg === 0 ? 0 : r.destination === 'UNKNOWN' ? null : r.destination === 'RECYCLING' ? (r.admissionFraction === null || (r.admissionFraction !== undefined && r.treatedFraction == null) ? null : (admittedKg ?? collectedKg) * (r.treatedFraction ?? 1)) : r.treatedFraction == null ? null : collectedKg * r.treatedFraction; return { id: r.id, material: r.material, collectedKg, orientedKg, admittedKg, treatedKg, incorporatedKg: collectedKg === 0 ? 0 : r.destination === 'UNKNOWN' ? null : r.destination === 'RECYCLING' ? (r.incorporationYield === null || treatedKg === null ? null : treatedKg * r.incorporationYield) : 0, recyclingCarbon: contribution(collectedKg, materialFactor(r, 'carbon')), netWaterSavings: contribution(collectedKg, materialFactor(r, 'water')), fossilEnergySavings: contribution(collectedKg, materialFactor(r, 'fossilEnergy')), treatmentEmissionsKgCo2e: null, netTreatmentClimateKgCo2e: null }; }), buttFlows: i.buttFlows.map(r => ({ id: r.id, destination: r.destination, expectedAllocatedCount: n * r.share, expectedTreatedCount: n * r.share === 0 ? 0 : r.destination === 'UNKNOWN' || r.treatedFraction === null ? null : n * r.share * r.treatedFraction, carbonKnownContributionKgCo2e: contribution(n * r.share, buttFactor(r, 'carbon')) })) };
}
function project(i: Input, percent: number, mass: number, n: number): Position {
    const position = projectReference(i, percent, mass, n);
    return i.climateScenario && position.wasteKg !== null
        ? { ...position, climateBalance: projectCollectionClimateBalance(i, position, i.climateScenario) }
        : position;
}
function solvePosition(i: Input, percent: number): Position {
    const profile = collectionProfile(i.collectionProfileId ?? (percent >= 50 ? 'butts-dominant' : percent <= 25 ? 'waste-dominant' : 'central'));
    const d = profile.wasteKgPerPersonHour, b = profile.buttsPerPersonHour;
    // Continuous lower bound for the requested split. Unknowns do not erase known objectives.
    const rates = { carbon: sum(quantity(i.materials, d, r => materialFactor(r, 'carbon')), quantity(i.buttFlows, b, r => buttFactor(r, 'carbon'))).total, water: sum(quantity(i.materials, d, r => materialFactor(r, 'water')), quantity(i.buttFlows, b, r => buttFactor(r, 'water'))).total, butts: b };
    let h = 0, solvable = 0, active = 0;
    for (const m of metrics) {
        const t = i.targets[m], r = rates[m];
        if (t.mode !== 'ACTIVE')
            continue;
        active++;
        if (t.value === 0) {
            solvable++;
            continue;
        }
        if (r === null)
            continue;
        if (r <= 0) {
            const wasteOnly = m === 'butts' ? 0 : quantity(i.materials, d, row => materialFactor(row, m)).total;
            const buttOnly = m === 'butts' ? b : quantity(i.buttFlows, b, row => buttFactor(row, m)).total;
            return empty(percent, wasteOnly !== null && buttOnly !== null && wasteOnly <= 0 && buttOnly <= 0 ? 'INFEASIBLE' : 'NOT_FOUND', `NON_POSITIVE_CONTINUOUS_RATE:${m}`, i);
        }
        solvable++;
        h = Math.max(h, t.value / r);
    }
    if (active > 0 && solvable === 0)
        return empty(percent, 'UNKNOWN', 'NO_SOLVABLE_ACTIVE_TARGET', i);
    if (active === 0 && metrics.some(m => i.targets[m].mode === 'UNKNOWN'))
        return empty(percent, 'UNKNOWN', 'NO_KNOWN_TARGET', i);
    if (!Number.isFinite(h) || !Number.isFinite(h * d) || !Number.isSafeInteger(Math.ceil(h * b)))
        return empty(percent, 'UNKNOWN', 'NUMERIC_LIMIT', i);
    if (i.targets.butts.mode === 'ACTIVE' && Math.floor(h * b) < i.targets.butts.value) h = i.targets.butts.value / b;
    const continuousButts = Math.floor(h * b);
    const continuousPreview = project(i, percent, h * d, continuousButts);
    if (metrics.some((metric) => i.targets[metric].mode === 'ACTIVE' && continuousPreview.constraints[metric] === 'UNMET')) {
        // A continuous rate can satisfy the target while floor rounding removes
        // part of the simultaneous butt stream. Advance to its next whole-butt
        // boundary, then apply the same material, butt and time ceilings below.
        const nextButtBoundary = (continuousButts + 1) / b;
        if (Number.isFinite(nextButtBoundary)) h = Math.max(h, nextButtBoundary + TOL * Math.max(1, nextButtBoundary));
    }
    const feasibleHours = Math.min(h, i.maxPersonHours ?? Infinity, materialMassLimit(i) / d, (i.maxButts ?? Infinity) / b);
    const finalMass = feasibleHours * d, finalButts = Math.floor(feasibleHours * b);
    return project({ ...i, collectionProfileId: profile.id, wasteRate: profile.wasteKgPerPersonHour, buttRate: profile.buttsPerPersonHour }, percent, finalMass, finalButts);
}
export function solveAiCleanwalkGoalsV2(i: Input) {
    assertInput(i);
    const positions = COLLECTION_PROFILES.map((profile) => solvePosition({ ...i, collectionProfileId: profile.id, wasteRate: profile.wasteKgPerPersonHour, buttRate: profile.buttsPerPersonHour }, profile.ratio));
    const eligible = positions.filter(p => p.status === 'FEASIBLE_SCENARIO');
    const optimal = eligible.reduce<Position | null>((best, p) => best === null || p.requiredPersonHours! < best.requiredPersonHours! || (p.requiredPersonHours === best.requiredPersonHours && Math.abs(p.percent - i.preferredPercent) < Math.abs(best.percent - i.preferredPercent)) ? p : best, null);
    const independent = Object.fromEntries(metrics.map(m => [m, i.targets[m].mode === 'ACTIVE' ? solvePosition({ ...i, targets: Object.fromEntries(metrics.map(k => [k, k === m ? i.targets[k] : { mode: 'DISABLED' }])) as Input['targets'] }, collectionProfile(i.collectionProfileId ?? 'central').ratio) : null])) as Record<Metric, Position | null>;
    const factorVersions = [i.rateVersion, ...new Set([i.riskLitersPerButt, ...i.materials.flatMap(r => [r.carbonPerKgMpr, r.waterPerKgMpr, r.fossilEnergyPerKgMpr]), ...i.buttFlows.flatMap(r => [r.carbonPerTreatedButt, r.waterPerTreatedButt])].filter((f): f is Factor => f != null).map(f => `${f.id}@${f.version}`))];
    const selectedProfile = i.collectionProfileId ?? 'central';
    const selected = positions.find((position) => position.percent === collectionProfile(selectedProfile).ratio) ?? positions[1];
    const activeProfile = collectionProfile(selectedProfile);
    const effectiveInput = { ...i, collectionProfileId: activeProfile.id, wasteRate: activeProfile.wasteKgPerPersonHour, buttRate: activeProfile.buttsPerPersonHour };
    const overallStatus = eligible.length ? 'HAS_FEASIBLE_POSITION' : positions.some(p => p.status === 'UNKNOWN' || p.status === 'NOT_FOUND') ? 'UNRESOLVED' : 'NO_FEASIBLE_POSITION';
    return { scienceVersion: COLLECTION_SCIENCE_VERSION, factorVersions, scenarioInput: structuredClone(effectiveInput), scientificTrace: buildScientificTrace(effectiveInput, "TARGET_SOLVE", { selectedPercent: selected.percent, optimalPercent: optimal?.percent ?? null, status: overallStatus, selectedResult: selected }), positions, selected, eligiblePercents: eligible.map(p => p.percent), optimal, independent, overallStatus };
}
/** Fixed-mix, fixed-share budget scan. Does not claim a global discrete optimum. */
export function maximizeCarbonInBudgetV2(i: Input) {
    assertInput(i);
    if (i.maxPersonHours == null)
        throw new Error('Budget required');
    const cap = i.maxPersonHours;
    const positions = COLLECTION_PROFILES.map((profile) => {
        const mass = Math.min(cap * profile.wasteKgPerPersonHour, materialMassLimit(i));
        const n = Math.min(Math.floor(cap * profile.buttsPerPersonHour), i.maxButts ?? Infinity);
        return project({ ...i, collectionProfileId: profile.id, wasteRate: profile.wasteKgPerPersonHour, buttRate: profile.buttsPerPersonHour }, profile.ratio, mass, n);
    });
    const zero = project(i, i.preferredPercent, 0, 0);
    const optimal = [...positions, zero].filter(p => p.status === 'FEASIBLE_SCENARIO' && p.carbon?.total != null).reduce<Position | null>((best, p) => best === null || p.carbon!.total! > best.carbon!.total! || (p.carbon!.total === best.carbon!.total && p.requiredPersonHours! < best.requiredPersonHours!) ? p : best, null);
    const selected = positions.find((position) => position.percent === collectionProfile(i.collectionProfileId ?? 'central').ratio) ?? positions[1];
    return { positions, optimal, selected, hasUnknownCarbonCandidates: positions.some(p => p.carbon?.total == null), scientificTrace: buildScientificTrace(i, "CARBON_BUDGET_SCAN", { selectedPercent: selected.percent, optimalPercent: optimal?.percent ?? null, status: selected.status, selectedResult: selected }) };
}
