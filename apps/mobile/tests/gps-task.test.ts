import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSupabaseMock } from './support/tracking-mocks'
import { getClerkUserId } from '../shared/lib/supabase'

type GpsClient = { from: (table: string) => { upsert: ReturnType<typeof vi.fn> } }

const state = vi.hoisted(() => ({
  task: null as ((input: { data?: unknown; error?: Error }) => Promise<void>) | null,
  missionId: 'mission-1' as string | null,
  ownerId: 'user_123' as string | null,
  contextOwnerId: 'user_123' as string | null,
  client: null as GpsClient | null,
  currentUserId: 'user_123' as string | null,
  bufferedPoints: [] as unknown[],
  flushCount: 0,
}))

vi.mock('expo-task-manager', () => ({
  defineTask: vi.fn((_name: string, task: typeof state.task) => {
    state.task = task
  }),
}))

vi.mock('expo-location', () => ({}))

vi.mock('../features/tracking/tracking-service', () => ({ GPS_TASK_NAME: 'GPS_TRACKING' }))

vi.mock('../shared/lib/supabase', () => ({
  ...createSupabaseMock(() => state.client),
  getClerkUserId: vi.fn(async () => state.currentUserId),
}))

vi.mock('../shared/lib/storage', () => ({
  GPS_POINT_UPSERT_BATCH_SIZE: 100,
  getStoredActiveMissionContext: vi.fn(async () => state.missionId && state.contextOwnerId ? { missionId: state.missionId, ownerId: state.contextOwnerId } : null),
  bufferPoint: vi.fn(async (...args: [string, unknown]) => {
    const point = args[1]
    state.bufferedPoints.push(point)
  }),
  flushBuffer: vi.fn(async () => {
    state.flushCount += 1
  }),
}))

import '../tasks/gps-task'

const location = {
  coords: { latitude: 48.8566, longitude: 2.3522, accuracy: 5, altitude: 35 },
  timestamp: Date.parse('2026-10-02T10:00:00.000Z'),
}

async function runGpsTaskWithInsert(
  upsert: ReturnType<typeof vi.fn>,
) {
  state.client = { from: vi.fn(() => ({ upsert })) }
  await state.task?.({ data: { locations: [location] } })
}

function expectGpsPointInsert(insert: ReturnType<typeof vi.fn>) {
  const call = (insert.mock.calls as unknown[][])[0]
  const rows = call?.[0] as Record<string, unknown>[] | undefined
  const payload = rows?.[0]
  expect(payload).toMatchObject({
    mission_id: 'mission-1', latitude: 48.8566, longitude: 2.3522,
    accuracy_m: 5, altitude_m: 35, recorded_at: '2026-10-02T10:00:00.000Z',
  })
  expect(typeof payload?.client_point_id).toBe('string')
  expect(call?.[1]).toEqual({ onConflict: 'mission_id,client_point_id', ignoreDuplicates: true })
}

describe('mobile GPS TaskManager task', () => {
  beforeEach(() => {
    state.missionId = 'mission-1'
    state.ownerId = 'user_123'
    state.currentUserId = 'user_123'
    state.contextOwnerId = 'user_123'
    state.client = null
    state.bufferedPoints.length = 0
    state.flushCount = 0
  })

  it('buffers all points when headless Clerk has no valid token', async () => {
    expect(state.task).toBeTypeOf('function')
    await state.task?.({ data: { locations: [location] } })

    const bufferedPoint = state.bufferedPoints[0] as Record<string, unknown> | undefined
    expect(bufferedPoint).toMatchObject({
      mission_id: 'mission-1', latitude: 48.8566, longitude: 2.3522,
      accuracy_m: 5, altitude_m: 35, recorded_at: '2026-10-02T10:00:00.000Z',
    })
    expect(typeof bufferedPoint?.client_point_id).toBe('string')
    expect(state.flushCount).toBe(0)
  })

  it('uses the Clerk-backed client when a later headless wake has a session', async () => {
    const upsert = vi.fn(async () => ({ error: null }))

    await runGpsTaskWithInsert(upsert)

    expectGpsPointInsert(upsert)
    expect(state.bufferedPoints).toEqual([])
    expect(state.flushCount).toBe(1)
  })

  it('persists every point from one OS batch with distinct idempotency keys', async () => {
    const secondLocation = {
      ...location,
      coords: { ...location.coords, latitude: 48.857, longitude: 2.353 },
      timestamp: Date.parse('2026-10-02T10:00:05.000Z'),
    }
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await state.task?.({ data: { locations: [location, secondLocation] } })

    expect(upsert).toHaveBeenCalledOnce()
    const payloads = (upsert.mock.calls as unknown[][])[0]?.[0] as Record<string, unknown>[]
    expect(payloads[0]).toMatchObject({ mission_id: 'mission-1', latitude: 48.8566, recorded_at: '2026-10-02T10:00:00.000Z' })
    expect(payloads[1]).toMatchObject({ mission_id: 'mission-1', latitude: 48.857, recorded_at: '2026-10-02T10:00:05.000Z' })
    expect(payloads[0]?.client_point_id).not.toBe(payloads[1]?.client_point_id)
    expect(state.flushCount).toBe(1)
  })

  it('sends an OS batch in bounded ordered requests and keeps every point once', async () => {
    const locations = Array.from({ length: 205 }, (_, index) => ({
      ...location,
      coords: { ...location.coords, latitude: 48 + index / 10_000 },
      timestamp: location.timestamp + index * 1000,
    }))
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await state.task?.({ data: { locations } })

    expect(upsert).toHaveBeenCalledTimes(3)
    const batches = (upsert.mock.calls as unknown[][]).map((call) => call[0] as Record<string, unknown>[])
    expect(batches.map((batch) => batch.length)).toEqual([100, 100, 5])
    const points = batches.flat()
    expect(points).toHaveLength(205)
    expect(points.map((point) => point.latitude)).toEqual(locations.map((item) => item.coords.latitude))
    expect(new Set(points.map((point) => point.client_point_id)).size).toBe(205)
    expect((upsert.mock.calls as unknown[][])[0]?.[1]).toEqual({
      onConflict: 'mission_id,client_point_id',
      ignoreDuplicates: true,
    })
  })

  it('buffers the whole batch when the Clerk identity disappears before emission', async () => {
    state.currentUserId = null
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await state.task?.({ data: { locations: [location] } })

    expect(upsert).not.toHaveBeenCalled()
    expect(state.bufferedPoints).toHaveLength(1)
    expect(state.flushCount).toBe(0)
  })

  it('buffers points from later lots if the Clerk identity changes during a large task batch', async () => {
    const locations = Array.from({ length: 101 }, (_, index) => ({
      ...location,
      coords: { ...location.coords, latitude: 48 + index / 10_000 },
      timestamp: location.timestamp + index * 1000,
    }))
    const upsert = vi.fn(async () => {
      state.currentUserId = 'user_b'
      return { error: null }
    })
    state.client = { from: vi.fn(() => ({ upsert })) }

    await state.task?.({ data: { locations } })

    const remainingLocation = locations.at(-1)
    if (!remainingLocation) throw new Error('Expected one location after the first GPS batch')
    expect(upsert).toHaveBeenCalledOnce()
    expect((upsert.mock.calls as unknown[][])[0]?.[0]).toHaveLength(100)
    expect(state.bufferedPoints).toHaveLength(1)
    expect(state.bufferedPoints[0]).toMatchObject({
      mission_id: 'mission-1',
      latitude: remainingLocation.coords.latitude,
      recorded_at: new Date(remainingLocation.timestamp).toISOString(),
    })
    expect(state.flushCount).toBe(0)
  })

  it('buffers a point when the headless GPS insert fails', async () => {
    const insertError = new Error('network unavailable')
    const upsert = vi.fn(async () => ({ error: insertError }))

    await runGpsTaskWithInsert(upsert)

    expectGpsPointInsert(upsert)
    expect(state.bufferedPoints).toHaveLength(1)
    const bufferedPoint = state.bufferedPoints[0] as Record<string, unknown> | undefined
    expect(bufferedPoint).toMatchObject({ mission_id: 'mission-1' })
    expect(typeof bufferedPoint?.client_point_id).toBe('string')
    const directPoints = ((upsert.mock.calls as unknown[][])[0]?.[0] as { client_point_id: string }[] | undefined)
    expect((state.bufferedPoints[0] as { client_point_id: string }).client_point_id)
      .toBe(directPoints?.[0]?.client_point_id)
    expect(state.flushCount).toBe(1)
  })

  it('buffers the failed and remaining points after one rejected batch without sending later batches', async () => {
    const locations = Array.from({ length: 205 }, (_, index) => ({
      ...location,
      coords: { ...location.coords, latitude: 48 + index / 10_000 },
      timestamp: location.timestamp + index * 1000,
    }))
    const upsert = vi.fn(async () => ({ error: new Error('network unavailable') }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await state.task?.({ data: { locations } })

    expect(upsert).toHaveBeenCalledOnce()
    expect((upsert.mock.calls as unknown[][])[0]?.[0]).toHaveLength(100)
    expect(state.bufferedPoints).toHaveLength(205)
    expect(state.bufferedPoints.map((point) => (point as { latitude: number }).latitude))
      .toEqual(locations.map((item) => item.coords.latitude))
    expect(new Set(state.bufferedPoints.map((point) => (point as { client_point_id: string }).client_point_id)).size)
      .toBe(205)
    expect(state.flushCount).toBe(1)
  })

  it('does not send owner A points with owner B session', async () => {
    state.currentUserId = 'user_b'
    const upsert = vi.fn(async () => ({ error: null }))
    await runGpsTaskWithInsert(upsert)

    expect(upsert).not.toHaveBeenCalled()
    expect(state.bufferedPoints).toEqual([])
    expect(state.flushCount).toBe(0)
  })

  it('ignores a GPS batch when Clerk changes after the client is resolved', async () => {
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }
    vi.mocked(getClerkUserId).mockClear()
    vi.mocked(getClerkUserId)
      .mockResolvedValueOnce('user_123')
      .mockResolvedValueOnce('user_b')

    await state.task?.({ data: { locations: [location] } })

    expect(getClerkUserId).toHaveBeenCalledTimes(2)
    expect(upsert).not.toHaveBeenCalled()
    expect(state.bufferedPoints).toEqual([])
    expect(state.flushCount).toBe(0)
  })

  it('buffers the same idempotent GPS point when the native client throws during insert', async () => {
    const upsert = vi.fn(async () => { throw 'connection reset' })

    await runGpsTaskWithInsert(upsert)

    expect(upsert).toHaveBeenCalledOnce()
    expect(state.bufferedPoints).toHaveLength(1)
    const attemptedPoints = (upsert.mock.calls as unknown[][])[0]?.[0] as { client_point_id: string }[]
    const bufferedPoint = state.bufferedPoints[0] as { client_point_id: string }
    expect(bufferedPoint.client_point_id).toBe(attemptedPoints[0]?.client_point_id)
    expect(state.flushCount).toBe(1)
  })

  it('ignores an OS task error or an empty wake without touching storage', async () => {
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await state.task?.({ error: new Error('location unavailable') })
    await state.task?.({})

    expect(upsert).not.toHaveBeenCalled()
    expect(state.bufferedPoints).toEqual([])
    expect(state.flushCount).toBe(0)
  })

  it('fails closed when no owner-scoped active mission context is recoverable', async () => {
    state.missionId = null
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await state.task?.({ data: { locations: [location] } })

    expect(upsert).not.toHaveBeenCalled()
    expect(state.bufferedPoints).toEqual([])
    expect(state.flushCount).toBe(0)
  })
})
