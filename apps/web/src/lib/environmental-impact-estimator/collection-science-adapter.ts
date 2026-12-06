/** Connect qualified material identities to the existing registry and safety owner.
 * Registry factors are resolved through the canonical scientific registry.
 */
import { getScientificFactor, type ScientificFactorRecord } from './scientific-registry';
import { ACTION_WASTE_CHARACTERIZATION_SLUGS, WASTE_CATEGORY_SLUGS, getWasteCategory, type ActionWasteCharacterizationSlug, type WasteCategorySlug } from '../waste';
import type { Factor } from './ai-cleanwalk-goal-solver-v2';
export type QualifiedMaterial = 'PLASTIC' | 'ALUMINIUM' | 'STEEL' | 'GLASS' | 'TEXTILE' | 'PAPER_CARDBOARD' | 'OTHER';
const ids: Partial<Record<QualifiedMaterial, {
    carbon: string | null;
    energy: string | null;
    category: WasteCategorySlug;
}>> = {
    PLASTIC: { carbon: 'ademe-bnr-plastic-incorporation-2021', energy: 'ademe-bnr-plastic-fossil-energy-2021', category: 'plastic' },
    ALUMINIUM: { carbon: 'ademe-bnr-aluminium-incorporation-2021', energy: 'ademe-bnr-aluminium-fossil-energy-2021', category: 'metal' },
    STEEL: { carbon: 'ademe-bnr-steel-incorporation-2021', energy: 'ademe-bnr-steel-fossil-energy-2021', category: 'metal' },
    GLASS: { carbon: 'ademe-bnr-glass-incorporation-2021', energy: 'ademe-bnr-glass-fossil-energy-2021', category: 'glass' },
    TEXTILE: { carbon: 'ademe-bnr-textile-incorporation-2021', energy: 'ademe-bnr-textile-fossil-energy-2021', category: 'textile' },
    PAPER_CARDBOARD: { carbon: null, energy: 'ademe-bnr-paper-cardboard-fossil-energy-2021', category: 'paper_cardboard' },
};
/** Compatibility candidates only: neither an observed slug nor mass characterization proves composition. */
export const COLLECTION_TERRAIN_CATEGORIES: readonly WasteCategorySlug[] = WASTE_CATEGORY_SLUGS;
export const COLLECTION_CHARACTERIZATION_CATEGORIES: readonly ActionWasteCharacterizationSlug[] = ACTION_WASTE_CHARACTERIZATION_SLUGS;
const compatibleMaterials: Partial<Record<WasteCategorySlug, readonly QualifiedMaterial[]>> = {
    plastic: ['PLASTIC'], metal: ['ALUMINIUM', 'STEEL'], glass: ['GLASS'], textile: ['TEXTILE'], paper_cardboard: ['PAPER_CARDBOARD'],
};
export function collectionMaterialCandidates(category: WasteCategorySlug): readonly QualifiedMaterial[] {
    return compatibleMaterials[category] ?? ['OTHER'];
}
export function resolveCollectionCategorySafety(category: WasteCategorySlug) {
    const entry = getWasteCategory(category);
    return { category, label: entry.labels, eligible: isOrdinaryCollectionEligible(category), hazardLevel: entry.hazardLevel, pickupPolicy: entry.pickupPolicy, prohibitions: entry.prohibitions };
}
function toFactor(f: ScientificFactorRecord, unit: string, solidity: number): Factor | null {
    const historicalProviderUnit = unit === 'kgCO2/butt' && f.id === 'tchaomegot-smet71-provider-carbon-claim-2023' && f.unit === 'kgCO2e/butt';
    if (f.value === null || f.scope !== 'collection_recycling' || !Number.isFinite(f.value) || (!historicalProviderUnit && f.unit !== unit))
        return null;
    return { id: f.id, version: f.version, value: f.value, unit, scope: f.scope, source: f.sourceUrls[0] ?? f.source, solidity };
}
export function isOrdinaryCollectionEligible(category: WasteCategorySlug) {
    const entry = getWasteCategory(category);
    return (entry.pickupPolicy === 'basic_ppe_ok' || entry.pickupPolicy === 'basic_ppe_with_care') && (entry.hazardLevel === 'low' || entry.hazardLevel === 'caution');
}
export function resolveCollectionMaterialFactors(material: QualifiedMaterial, category: WasteCategorySlug, confirmedCompatible: boolean) {
    const entry = ids[material];
    if (!confirmedCompatible || !entry || entry.category !== category || !isOrdinaryCollectionEligible(category))
        return { carbon: null, water: null, fossilEnergy: null };
    const resolve = (id: string | null, unit: string) => id === null ? null : toFactor(getScientificFactor(id, '2021.1'), unit, 8);
    return { carbon: resolve(entry.carbon, 'kgCO2e/kg_MPR'), water: null, fossilEnergy: resolve(entry.energy, 'kWh_fossil/kg_MPR') };
}
export function resolveButtProviderFactor(accepted: boolean): Factor | null {
    if (!accepted)
        return null;
    // Historical registry unit remains unchanged; source explicitly claims CO2, not verified CO2e.
    return toFactor(getScientificFactor('tchaomegot-smet71-provider-carbon-claim-2023', '2023.1'), 'kgCO2/butt', 3);
}

/** Local priorities are explicitly chosen, never inferred from a fabricated ecological score. */
export function classifyLocalCollectionCandidates(observed: readonly WasteCategorySlug[], preferred: readonly WasteCategorySlug[]) {
    const order = new Map(preferred.map((slug, index) => [slug, index]));
    const unique = [...new Set(observed)];
    const eligible = unique.filter(isOrdinaryCollectionEligible).sort((a,b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER));
    const specializedOrReport = unique.filter(slug => !isOrdinaryCollectionEligible(slug));
    return { eligible, specializedOrReport, priorities: 'USER_DECLARED' as const };
}
