import { describe, expect, it } from 'vitest'
import { progressionView, recentMissionMonths } from '../features/account/progression-view'
import type { MobileAccountPayload } from '../features/account/mobile-account-service'
describe('native personal statistics', () => {
  it('does not turn an unknown mass into a measured zero', () => {
    const account = { progression: { totalKg: 0, wasteKnownActions: 0, validationRatio: 0.5, wasteCoverageRate: 20 } } as MobileAccountPayload
    expect(progressionView(account)).toMatchObject({ mass: null, validationRatio: 0.5, coverage: 20 })
    expect(progressionView({ ...account, progression: { totalKg: 0, wasteKnownActions: 1 } }).mass).toBe(0)
  })
  it('summarizes only completed dated missions and counts missing distances', () => {
    const base = { id: 'a', label: 'a', action_id: null, created_at: '2026-11-01T00:00:00Z', started_at: '2026-11-01T00:00:00Z', ended_at: null, duration_s: null }
    expect(recentMissionMonths([{ ...base, status: 'completed', distance_m: 1000 }, { ...base, id: 'b', status: 'completed', distance_m: null }, { ...base, id: 'c', status: 'tracking', distance_m: 400 }])).toEqual([{ month: '2026-11', distanceM: 1000, known: 1, count: 2 }])
  })
})
