import { describe, expect, it } from 'vitest'
import { buildActivityHistory, filterActivityHistory } from '../features/account/activity-history'
import { mobileAccount } from './support/mobile-account-fixture'
import type { MobileAccountPayload } from '../features/account/mobile-account-service'

const account: MobileAccountPayload = {
  ...mobileAccount,
  history: [{ id: 'a', actionTitle: 'Parc', location_label: 'Paris', action_date: '2026-11-01',
    actionPhase: 'pre_action', participationStatus: 'pending', joinedAt: null }],
  createdActions: [{ id: 'a', title: 'Parc', actionDate: '2026-11-01', locationLabel: 'Paris',
    status: 'pending', actionPhase: 'pre_action', publishedAt: null, createdAt: '2026-10-01' }],
  missions: [
    { id: 'm', action_id: 'a', label: 'Parc GPS', status: 'completed', created_at: '2026-11-02',
      started_at: '2026-11-02T10:00:00Z', ended_at: '2026-11-02T10:15:00Z', distance_m: 0, duration_s: 900 },
    { id: 'n', action_id: null, label: 'Autre', status: 'tracking', created_at: '2026-11-03',
      started_at: null, ended_at: null, distance_m: 100, duration_s: 10 },
  ],
}

describe('owner projection activity history', () => {
  it('does not collapse an action, its participation and GPS mission into one fact', () => {
    const entries = buildActivityHistory(account)
    expect(entries).toHaveLength(4)
    expect(new Set(entries.map(item => item.key)).size).toBe(4)
    expect(entries[0]?.title).toBe('Autre')
    expect(entries.find(item => item.kind === 'participation')?.status).toBe('pending')
    expect(entries.find(item => item.title === 'Parc GPS')?.distanceM).toBe(0)
    expect(entries.find(item => item.title === 'Autre')?.distanceM).toBeNull()
  })
  it('searches and filters the supplied inventory without changing it', () => {
    const entries = buildActivityHistory(account)
    expect(filterActivityHistory(entries, 'mission', ' PARC ')).toHaveLength(1)
    expect(filterActivityHistory(entries, 'organization', '')).toHaveLength(1)
    expect(filterActivityHistory(entries, 'all', 'introuvable')).toEqual([])
    expect(entries).toHaveLength(4)
  })
  it('retains unknown distance and rejects invalid metrics on completed missions', () => {
    const entries = buildActivityHistory({ ...account, missions: [{ ...account.missions[0], distance_m: null, duration_s: -1 }] })
    const mission = entries.find(item => item.kind === 'mission')
    expect(mission?.distanceM).toBeNull()
    expect(mission?.durationS).toBeNull()
  })
})
