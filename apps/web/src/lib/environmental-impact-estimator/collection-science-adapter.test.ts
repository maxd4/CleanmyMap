import { it } from 'vitest';
import assert from 'node:assert/strict';
import { buildButtDestinationFlows, classifyLocalCollectionCandidates, COLLECTION_CHARACTERIZATION_CATEGORIES, COLLECTION_TERRAIN_CATEGORIES, collectionMaterialCandidates, isOrdinaryCollectionEligible, resolveButtProviderFactor, resolveCollectionCategorySafety, resolveCollectionMaterialFactors } from './collection-science-adapter';
it('resolves registry entries only for qualified and compatible material identities', () => {
  assert.equal(resolveCollectionMaterialFactors('STEEL','metal',true).carbon?.value,1.578);
  assert.equal(resolveCollectionMaterialFactors('TEXTILE','textile',true).carbon?.value,7.454);
  assert.equal(resolveCollectionMaterialFactors('ALUMINIUM','metal',false).carbon,null);
  assert.equal(resolveCollectionMaterialFactors('GLASS','broken_glass',true).carbon,null);
  assert.equal(resolveCollectionMaterialFactors('PAPER_CARDBOARD','paper_cardboard',true).carbon,null);
  assert.equal(resolveCollectionMaterialFactors('PAPER_CARDBOARD','paper_cardboard',true).fossilEnergy?.value,-2.155);
});
it('retains the declared CO2 unit of the provider, only on acceptance', () => {
  assert.equal(resolveButtProviderFactor(false),null);
  assert.equal(resolveButtProviderFactor(true)?.unit,'kgCO2/butt');
  assert.equal(resolveButtProviderFactor(true)?.value,0.0035);
});
it('gates the provider claim on a selected specialty route and explicit CO2/CO2e comparability acceptance', () => {
  const rejected = buildButtDestinationFlows({ specializedSharePercent: 70, residualDestination: 'UNKNOWN', treatedFraction: 0.6, acceptProviderCarbonComparability: false });
  assert.equal(rejected[0]?.destination, 'SPECIALIZED');
  assert.equal(rejected[0]?.share, 0.7);
  assert.equal(rejected[0]?.carbonPerTreatedButt, null);
  assert.equal(rejected[0]?.acceptsComparability, false);
  assert.ok(Math.abs((rejected[1]?.share ?? 0) - 0.3) < 1e-12);
  assert.equal(rejected.reduce((sum, flow) => sum + flow.share, 0), 1);
  const accepted = buildButtDestinationFlows({ specializedSharePercent: 70, residualDestination: 'LANDFILL', treatedFraction: 0.3, acceptProviderCarbonComparability: true });
  assert.equal(accepted[0]?.treatedFraction, 0.3);
  assert.equal(accepted[0]?.carbonPerTreatedButt?.value, 0.0035);
  assert.equal(accepted[0]?.carbonPerTreatedButt?.unit, 'kgCO2/butt');
  assert.equal(accepted[1]?.carbonPerTreatedButt, null);
  const unselected = buildButtDestinationFlows({ specializedSharePercent: 0, residualDestination: 'UNKNOWN', treatedFraction: 0.9, acceptProviderCarbonComparability: true });
  assert.equal(unselected[0]?.carbonPerTreatedButt, null);
  assert.equal(unselected[1]?.share, 1);
  assert.throws(() => buildButtDestinationFlows({ specializedSharePercent: 101, residualDestination: 'UNKNOWN', treatedFraction: 0.6, acceptProviderCarbonComparability: true }));
});
it('safety policy dominates user priorities, without ranking environmental toxicity', () => {
  assert.equal(isOrdinaryCollectionEligible('sharps'),false);
  assert.equal(isOrdinaryCollectionEligible('battery'),false);
  assert.equal(isOrdinaryCollectionEligible('broken_glass'),false);
  const r=classifyLocalCollectionCandidates(['plastic','sharps','cigarette_butt','battery','plastic'],['sharps','cigarette_butt','plastic']);
  assert.deepEqual(r.eligible,['cigarette_butt','plastic']);
  assert.deepEqual(r.specializedOrReport,['sharps','battery']);
});
it('reuses all canonical field and characterization categories without treating them as proof of material', () => {
  assert.equal(COLLECTION_TERRAIN_CATEGORIES.length, 19);
  assert.equal(COLLECTION_CHARACTERIZATION_CATEGORIES.length, 9);
  assert.deepEqual(collectionMaterialCandidates('metal'), ['ALUMINIUM', 'STEEL']);
  assert.deepEqual(collectionMaterialCandidates('sanitary_medical'), ['OTHER']);
  assert.equal(resolveCollectionCategorySafety('battery').eligible, false);
  assert.equal(resolveCollectionCategorySafety('metal').eligible, true);
  assert.equal(resolveCollectionMaterialFactors('STEEL', 'metal', false).carbon, null);
});
