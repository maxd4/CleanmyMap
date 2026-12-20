import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => fetch(...args) }))
import {
  createMissionIdStorageOptions,
  createPermissionLocationMock,
  createMissionClient,
  type MissionClient,
  createStandaloneExpoConstantsMock,
  createSupabaseMock,
  createTrackingStorageMock,
} from './support/tracking-mocks'

const state = vi.hoisted(() => ({
  client: null as MissionClient | null,
  foreground: 'granted' as string,
  background: 'granted' as string,
  startError: null as Error | null,
  updateErrors: [] as Error[],
  storedMissionId: null as string | null,
  sequence: [] as string[],
}))

vi.mock('expo-constants', () => createStandaloneExpoConstantsMock())

vi.mock('expo-location', () => ({
  ...createPermissionLocationMock({
    foreground: () => state.foreground,
    background: () => state.background,
    onForeground: () => state.sequence.push('permission-foreground'),
    onBackground: () => state.sequence.push('permission-background'),
  }),
  startLocationUpdatesAsync: vi.fn(async () => {
    if (state.startError) throw state.startError
    state.sequence.push('gps-start')
  }),
  stopLocationUpdatesAsync: vi.fn(async () => {
    state.sequence.push('gps-stop')
  }),
}))

vi.mock('expo-task-manager', () => ({
  isTaskRegisteredAsync: vi.fn(async () => false),
}))

vi.mock('../shared/lib/supabase', () => createSupabaseMock(() => state.client))

vi.mock('../features/tracking/gps-permission-rationale', () => ({
  showGpsPermissionRationale: vi.fn(async () => {
    state.sequence.push('permission-rationale')
    return true
  }),
}))

vi.mock('../shared/lib/storage', () => createTrackingStorageMock({
  ...createMissionIdStorageOptions(state),
  clearMissionStartRequestId: (_ownerId: string, requestId?: string) => {
    state.sequence.push(`clear-request:${requestId ?? ''}`)
  },
}))

import * as Location from 'expo-location'
import { startMobileMission } from '../features/tracking/tracking-service'

const pendingMission = {
  id: 'mission-1',
  volunteer_id: 'user_123',
  label: 'Action bénévole mobile',
  status: 'pending' as const,
  started_at: null,
  ended_at: null,
  distance_m: null,
  duration_s: null,
  created_at: '2026-10-02T08:00:00.000Z',
}

const activeMission = { ...pendingMission, status: 'tracking' as const, started_at: '2026-10-02T08:01:00.000Z' }

function missionClient() {
  return createMissionClient({
    data: activeMission,
    insertData: pendingMission,
    updateData: activeMission,
    nextUpdateError: () => state.updateErrors.shift() ?? null,
    sequence: state.sequence,
  })
}

function expectMissionUpdate(payload: unknown, status: string, field: 'started_at' | 'ended_at'): void {
  const update = payload as Record<string, unknown> | undefined
  expect(update?.status).toBe(status)
  expect(typeof update?.[field]).toBe('string')
}

describe('mobile mission startup', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    state.client = missionClient()
    state.foreground = 'granted'
    state.background = 'granted'
    state.startError = null
    state.updateErrors.length = 0
    state.storedMissionId = null
    state.sequence.length = 0
    delete process.env.EXPO_PUBLIC_WEB_APP_URL
    vi.clearAllMocks()
  })

  it('requests permissions once before insert, GPS and activation', async () => {
    const result = await startMobileMission('user_123')

    expect(result).toEqual({ ok: true, data: activeMission })
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledOnce()
    expect(Location.requestBackgroundPermissionsAsync).toHaveBeenCalledOnce()
    expect(state.sequence).toEqual(['permission-rationale', 'permission-foreground', 'permission-background', 'insert', 'gps-start', 'update'])
  })

  it('creates a linked mission through the authenticated web boundary', async () => {
    process.env.EXPO_PUBLIC_WEB_APP_URL = 'https://cleanmymap.test/'
    const linkedMission = { ...pendingMission, action_id: 'action-1' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ mission: linkedMission }), { status: 201 })))

    const result = await startMobileMission('user_123', 'Terrain', 'action-1')

    expect(result).toEqual({ ok: true, data: activeMission })
    expect(fetch).toHaveBeenCalledWith(
      'https://cleanmymap.test/api/missions',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ actionId: 'action-1', label: 'Terrain' }),
      }),
    )
    expect(state.sequence).not.toContain('insert')
  })

  it('resumes an idempotently recovered tracking mission without reinitializing it', async () => {
    process.env.EXPO_PUBLIC_WEB_APP_URL = 'https://cleanmymap.test/'
    const existingTracking = { ...pendingMission, action_id: 'action-1', status: 'tracking' as const, started_at: '2026-10-02T08:01:00.000Z' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ mission: existingTracking }), { status: 200 })))

    const result = await startMobileMission('user_123', 'Terrain', 'action-1')

    expect(result).toEqual({ ok: true, data: existingTracking })
    expect(state.sequence).toEqual(['permission-rationale', 'permission-foreground', 'permission-background', 'gps-start', 'clear-request:mission-start-action:action-1'])
    expect(state.client?.updatePayloads).toHaveLength(0)
  })

  it.each(['completed', 'cancelled'] as const)('clears a confirmed %s idempotent mission for an explicit retry without restarting it', async (status) => {
    process.env.EXPO_PUBLIC_WEB_APP_URL = 'https://cleanmymap.test/'
    const terminalMission = { ...pendingMission, action_id: 'action-1', status, ended_at: '2026-10-02T08:30:00.000Z' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ mission: terminalMission }), { status: 200 })))

    const result = await startMobileMission('user_123', 'Terrain', 'action-1')

    expect(result).toEqual({ ok: false, error: 'La mission précédente est déjà terminée. Une nouvelle tentative explicite est nécessaire.' })
    expect(state.sequence).toEqual(['permission-rationale', 'permission-foreground', 'permission-background', 'clear-request:mission-start-action:action-1'])
    expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled()
    expect(state.client?.updatePayloads).toHaveLength(0)
  })

  it('retains an ambiguous linked creation key until a retry succeeds without duplicating the mission', async () => {
    process.env.EXPO_PUBLIC_WEB_APP_URL = 'https://cleanmymap.test/'
    const linkedMission = { ...pendingMission, action_id: 'action-1' }
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ mission: linkedMission }), { status: 201 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(startMobileMission('user_123', 'Terrain', 'action-1')).resolves.toEqual({
      ok: false,
      error: 'Impossible de joindre le site pour créer la mission liée : network unavailable',
    })
    expect(state.sequence).not.toContain('clear-request:mission-start-action:action-1')

    await expect(startMobileMission('user_123', 'Terrain', 'action-1')).resolves.toEqual({ ok: true, data: activeMission })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(state.sequence).toContain('clear-request:mission-start-action:action-1')
  })

  it('does not create a mission after permission refusal', async () => {
    state.foreground = 'denied'

    const result = await startMobileMission('user_123')

    expect(result).toEqual({ ok: false, error: 'Permission GPS premier plan refusée.' })
    if (!state.client) throw new Error('Mission client was not initialized')
    expect(state.client.from).not.toHaveBeenCalled()
    expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled()
  })

  it('cancels after GPS or activation failure', async () => {
    state.startError = new Error('native GPS unavailable')

    const gpsResult = await startMobileMission('user_123')

    expect(gpsResult).toEqual({ ok: false, error: 'Impossible de démarrer le suivi GPS : native GPS unavailable' })
    if (!state.client) throw new Error('Mission client was not initialized')
    expect(state.client.updatePayloads).toHaveLength(1)
    expectMissionUpdate(state.client.updatePayloads[0], 'cancelled', 'ended_at')

    state.startError = null
    state.updateErrors = [new Error('RLS denied')]
    state.sequence.length = 0
    state.client = missionClient()

    const activationResult = await startMobileMission('user_123')

    expect(activationResult).toEqual({ ok: false, error: 'Impossible de démarrer la mission : RLS denied' })
    expect(state.sequence).toEqual([
      'permission-rationale',
      'permission-foreground',
      'permission-background',
      'insert',
      'gps-start',
      'update',
      'gps-stop',
      'update',
    ])
    if (!state.client) throw new Error('Mission client was not initialized')
    expect(state.client.updatePayloads).toHaveLength(2)
    expectMissionUpdate(state.client.updatePayloads[0], 'tracking', 'started_at')
    expectMissionUpdate(state.client.updatePayloads[1], 'cancelled', 'ended_at')
  })
})
