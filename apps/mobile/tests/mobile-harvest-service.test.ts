import { beforeEach, describe, expect, it, vi } from 'vitest'

const request = vi.hoisted(() => vi.fn())
vi.mock('../shared/lib/mobile-api-client', () => ({ mobileRequest: request }))

import { loadMobileHarvest, saveMobileHarvest } from '../features/actions/mobile-harvest-service'

describe('mobile quantitative action report transport', () => {
  beforeEach(() => request.mockReset())

  const routing = { status: 'unknown', destination: 'unknown', destinationName: null, treatment: 'unknown', verificationReference: null }
  const baseProjection = { id: 'action-1', revision: 'r1', actionPhase: 'pre_action', finalizationEligible: true,
    wasteKg: null, wasteMeasurementMethod: null, wasteBreakdown: null, volunteersCount: null, durationMinutes: null, collectorsCount: null }
  const declaration = (mode: 'simple' | 'detailed') => ({
    version: 1,
    mode,
    simpleKg: { recyclablesKg: mode === 'simple' ? 1 : null, glassKg: mode === 'simple' ? 2 : null, householdWasteKg: mode === 'simple' ? 0 : null },
    detailedKg: mode === 'detailed' ? { plastic: 1, glass: 2, mixed_residual: 0 } : {},
    remainderKg: mode === 'detailed' ? 0 : null,
    specialKg: null,
    wasteRouting: routing,
    buttsRouting: routing,
  })

  it('keeps unknown measurements unknown and requires server eligibility and revision', async () => {
    request.mockResolvedValue({ action: { id: 'action-1', revision: 'r1', actionPhase: 'pre_action', finalizationEligible: true, wasteKg: null } })
    await expect(loadMobileHarvest('action-1')).resolves.toMatchObject({ wasteKg: null, revision: 'r1', finalizationEligible: true })
    request.mockResolvedValue({ action: { id: 'action-1', actionPhase: 'pre_action', finalizationEligible: true } })
    await expect(loadMobileHarvest('action-1')).rejects.toThrow('Révision ou éligibilité')
  })

  it.each(['simple', 'detailed'] as const)('round trips the canonical %s declaration without false mismatch', async (mode) => {
    const requested = declaration(mode)
    const serverRead = { ...requested, detailedKg: { ...requested.detailedKg }, wasteRouting: { ...routing }, buttsRouting: { ...routing } }
    request.mockResolvedValueOnce({ status: 'ok' }).mockResolvedValueOnce({ action: {
      id: 'action-1', revision: 'r2', actionPhase: 'post_action_draft', finalizationEligible: true,
      wasteKg: 3, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: serverRead },
    } })
    const saved = await saveMobileHarvest('action-1', baseProjection, {
      actionPhase: 'post_action_draft', wasteKg: 3, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: requested },
    })
    expect(saved.revision).toBe('r2')
    expect(request).toHaveBeenNthCalledWith(1, '/api/actions/action-1', {
      method: 'PATCH', body: JSON.stringify({ actionPhase: 'post_action_draft', wasteKg: 3, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: requested }, expectedRevision: 'r1' }),
    })
  })

  it('rejects a reloaded declaration that differs from the submitted masses', async () => {
    const requested = declaration('simple')
    request.mockResolvedValueOnce({ status: 'ok' }).mockResolvedValueOnce({ action: {
      id: 'action-1', revision: 'r2', actionPhase: 'post_action_draft', finalizationEligible: true,
      wasteKg: 3, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: { ...requested, simpleKg: { ...requested.simpleKg, glassKg: 1.9 } } },
    } })
    await expect(saveMobileHarvest('action-1', baseProjection, {
      actionPhase: 'post_action_draft', wasteKg: 3, wasteMeasurementMethod: 'balance_suspendue', wasteBreakdown: { collectionDeclaration: requested },
    })).rejects.toThrow('Le bilan relu ne correspond pas')
  })
})
