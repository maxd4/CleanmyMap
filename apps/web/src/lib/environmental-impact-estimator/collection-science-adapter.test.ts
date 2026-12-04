import { it } from 'vitest';
import assert from 'node:assert/strict';
import { classifyLocalCollectionCandidates, isOrdinaryCollectionEligible, resolveButtProviderFactor, resolveCollectionMaterialFactors } from './collection-science-adapter';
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
