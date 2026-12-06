import { it } from 'vitest';
import assert from 'node:assert/strict';
import { classifyLocalCollectionCandidates, COLLECTION_CHARACTERIZATION_CATEGORIES, COLLECTION_TERRAIN_CATEGORIES, collectionMaterialCandidates, isOrdinaryCollectionEligible, resolveButtProviderFactor, resolveCollectionCategorySafety, resolveCollectionMaterialFactors } from './collection-science-adapter';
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
