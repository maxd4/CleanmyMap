import { describe, expect, it } from 'vitest'
import { buildHarvestPatch, decodeHarvest, initialHarvestFields, verifyHarvestReceipt } from '../features/actions/harvest-contract'
const projection = decodeHarvest({ status: 'ok', action: { id: 'a', actionPhase: 'pre_action', status: 'approved',
  finalizationEligible: true, wasteKg: 0, wasteMeasurementMethod: null, volunteersCount: 30, durationMinutes: 90,
  collectorsCount: null, volunteerParticipation: null, reviewState: 'not_required', publishedAt: null } }, 'a')
describe('native harvest', () => {
  it('never imports planned numbers as observed results', () => {
    expect(initialHarvestFields(projection)).toMatchObject({ mass: '', participants: '', duration: '', collectors: '' })
    expect(() => buildHarvestPatch(initialHarvestFields(projection), projection, true)).toThrow()
  })
  it('distinguishes unknown mass from zero and omits final-only fields in draft', () => {
    expect(buildHarvestPatch(initialHarvestFields(projection), projection, false)).toEqual({ wasteKg: null, wasteMeasurementMethod: null, actionPhase: 'post_action_draft' })
    expect(buildHarvestPatch({ ...initialHarvestFields(projection), mass: '0', method: 'balance_au_sol' }, projection, false).wasteKg).toBe(0)
  })
  it('requires coherent measured declarations and preserves unknown categories', () => {
    const fields = { ...initialHarvestFields(projection), mass: '12,3', method: 'balance_suspendue' as const, participants: '10', duration: '60' }
    expect(buildHarvestPatch(fields, projection, true)).toMatchObject({ wasteKg: 12.3, volunteersCount: 10, durationMinutes: 60, collectorsCount: null, collectorsCountProvenance: 'user_unknown', volunteerParticipation: { childrenCount: null, retiredCount: null } })
    expect(() => buildHarvestPatch({ ...fields, collectors: '11' }, projection, true)).toThrow()
    expect(() => buildHarvestPatch({ ...fields, children: '6', retired: '5' }, projection, true)).toThrow()
    expect(() => buildHarvestPatch({ ...fields, mass: '1.23' }, projection, true)).toThrow()
    expect(() => buildHarvestPatch(fields, { ...projection, eligible: false }, true)).toThrow()
  })
  it('does not treat a wrong action or phase as a save receipt', () => {
    const patch = buildHarvestPatch(initialHarvestFields(projection), projection, false)
    expect(() => verifyHarvestReceipt({ status: 'ok', actionId: 'b', actionPhase: patch.actionPhase }, 'a', patch)).toThrow()
  })
})
