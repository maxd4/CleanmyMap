import { beforeEach, describe, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ owner: vi.fn(), mission: vi.fn(), track: vi.fn() }))
vi.mock('../shared/lib/supabase', () => ({ getClerkUserId: state.owner }))
vi.mock('../features/tracking/tracking-service', () => ({ getMission: state.mission, getMissionTrack: state.track }))
import { loadCompletedMissionTrack, projectCompletedTrack } from '../features/tracking/completed-mission-track'

const point = { mission_id: 'mission-a', latitude: 48, longitude: 2, recorded_at: '2026-11-20T12:00:00Z' }
describe('completed private GPS trace', () => {
  beforeEach(() => {
    state.owner.mockReset().mockResolvedValue('owner-a')
    state.mission.mockReset().mockResolvedValue({ ok: true, data: { id: 'mission-a', status: 'completed', volunteer_id: 'owner-a' } })
    state.track.mockReset().mockResolvedValue({ ok: true, data: [point] })
  })
  it('reads only a completed mission of the current owner', async () => {
    expect(await loadCompletedMissionTrack('owner-a', 'mission-a')).toEqual({ geometry: { kind: 'point', point: { latitude: 48, longitude: 2 } }, pointCount: 1 })
    expect(state.track).toHaveBeenCalledWith('mission-a')
  })
  it('never loads a foreign or non-completed mission track', async () => {
    state.mission.mockResolvedValueOnce({ ok: true, data: { id: 'mission-a', status: 'completed', volunteer_id: 'owner-b' } })
    await expect(loadCompletedMissionTrack('owner-a', 'mission-a')).rejects.toThrow()
    state.mission.mockResolvedValueOnce({ ok: true, data: { id: 'mission-a', status: 'tracking', volunteer_id: 'owner-a' } })
    await expect(loadCompletedMissionTrack('owner-a', 'mission-a')).rejects.toThrow()
    expect(state.track).not.toHaveBeenCalled()
  })
  it('discards results after identity change and rejects foreign points', async () => {
    state.owner.mockResolvedValueOnce('owner-a').mockResolvedValueOnce('owner-a').mockResolvedValueOnce('owner-b')
    await expect(loadCompletedMissionTrack('owner-a', 'mission-a')).rejects.toThrow('Session modifiée')
    expect(() => projectCompletedTrack('mission-a', [{ ...point, mission_id: 'mission-b' }])).toThrow()
    expect(projectCompletedTrack('mission-a', [])).toBeNull()
  })
})
