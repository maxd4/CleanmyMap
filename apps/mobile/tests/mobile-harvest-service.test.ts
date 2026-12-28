import { beforeEach, describe, expect, it, vi } from 'vitest'

const request = vi.hoisted(() => vi.fn())
vi.mock('../shared/lib/mobile-api-client', () => ({ mobileRequest: request }))

import { loadMobileHarvest, saveMobileHarvest } from '../features/actions/mobile-harvest-service'

describe('mobile quantitative action report transport', () => {
  beforeEach(() => request.mockReset())

  it('keeps unknown measurements unknown and requires server eligibility and revision', async () => {
    request.mockResolvedValue({ action: { id: 'action-1', revision: 'r1', actionPhase: 'pre_action', finalizationEligible: true, wasteKg: null } })
    await expect(loadMobileHarvest('action-1')).resolves.toMatchObject({ wasteKg: null, revision: 'r1', finalizationEligible: true })
    request.mockResolvedValue({ action: { id: 'action-1', actionPhase: 'pre_action', finalizationEligible: true } })
    await expect(loadMobileHarvest('action-1')).rejects.toThrow('Révision ou éligibilité')
  })

  it('sends the exact loaded revision and verifies a fresh server projection after saving', async () => {
    request.mockResolvedValueOnce({ status: 'ok' }).mockResolvedValueOnce({ action: {
      id: 'action-1', revision: 'r2', actionPhase: 'post_action_draft', finalizationEligible: true,
      wasteKg: 4.2, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: { version: 1 } },
    } })
    const saved = await saveMobileHarvest('action-1', {
      id: 'action-1', revision: 'r1', actionPhase: 'pre_action', finalizationEligible: true,
      wasteKg: null, wasteMeasurementMethod: null, wasteBreakdown: null,
      volunteersCount: null, durationMinutes: null, collectorsCount: null,
    }, { actionPhase: 'post_action_draft', wasteKg: 4.2, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: { version: 1 } } })
    expect(saved.revision).toBe('r2')
    expect(request).toHaveBeenNthCalledWith(1, '/api/actions/action-1', {
      method: 'PATCH', body: JSON.stringify({ actionPhase: 'post_action_draft', wasteKg: 4.2, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: { version: 1 } }, expectedRevision: 'r1' }),
    })
  })
})
