import { beforeEach, expect, it, vi } from 'vitest'
import { storageTestState as state } from './support/storage-test-setup'

function createStorageSupabaseMock() { return {
  getAuthenticatedSupabaseClient: vi.fn(async () => state.client),
  getClerkUserId: vi.fn(async () => state.currentUserId),
} }

vi.mock('../shared/lib/supabase', createStorageSupabaseMock)

import {
  bufferPoint,
  clearStoredMissionId,
  clearMissionStartRequestId,
  enqueuePendingLinkedMissionReconciliation,
  flushBuffer,
  getPendingGpsPointCount,
  getPendingLinkedMissionReconciliationIds,
  getOrCreateMissionStartRequestId,
  getStoredActiveMissionContext,
  getStoredMissionId,
  getStoredMissionOwnerId,
  removePendingLinkedMissionReconciliation,
  setStoredMissionId,
  GPS_POINT_UPSERT_BATCH_SIZE,
} from '../shared/lib/storage'

const point = {
  client_point_id: 'point-1',
  mission_id: 'mission-1',
  latitude: 48.8566,
  longitude: 2.3522,
  accuracy_m: 5,
  altitude_m: null,
  recorded_at: '2026-09-28T10:00:00.000Z',
}
const ownerId = 'user_123'

function resetStorageState() {
  state.client = null
  state.currentUserId = 'user_123'
  state.values.clear()
  vi.clearAllMocks()
}

function createGpsClient(options: {
  upsertError?: Error | null
  upsertErrors?: Array<Error | null>
  persistedPointKeys?: string[]
  readError?: Error | null
  changeUserIdOnRead?: string
}) {
  let upsertIndex = 0
  const upsert = vi.fn<(rows: unknown[], options: unknown) => Promise<{ error: Error | null }>>(
    async () => ({ error: options.upsertErrors?.[upsertIndex++] ?? resolveUpsertError(options) }),
  )
  const select = vi.fn(() => buildGpsSelectMock())

  function buildGpsSelectMock() {
    return {
      eq: vi.fn((column: string, value: string) => buildMissionQueryMock(column, value)),
    }
  }

  function buildMissionQueryMock(column: string, value: string) {
    expect(column).toBe('mission_id')
    return {
      eq: vi.fn((clientPointColumn: string, clientPointId: string) => buildPointLookupMock(clientPointColumn, value, clientPointId)),
    }
  }

  function buildPointLookupMock(clientPointColumn: string, value: string, clientPointId: string) {
    expect(clientPointColumn).toBe('client_point_id')
    return { maybeSingle: vi.fn(async () => readPersistedPoint(options, value, clientPointId)) }
  }

  return { from: vi.fn(() => ({ upsert, select })), upsert }
}

function resolveUpsertError(options: Parameters<typeof createGpsClient>[0]) {
  return options.upsertError ?? null
}

function readPersistedPoint(options: Parameters<typeof createGpsClient>[0], value: string, clientPointId: string) {
  const result = {
    data: options.persistedPointKeys?.includes(`${value}:${clientPointId}`)
      ? { mission_id: value, client_point_id: clientPointId }
      : null,
    error: options.readError ?? null,
  }
  if (options.changeUserIdOnRead) state.currentUserId = options.changeUserIdOnRead
  return result
}

beforeEach(resetStorageState)

async function replaysOfflinePoint() {
  await bufferPoint(ownerId, point)
  expect(await getPendingGpsPointCount(ownerId)).toBe(1)

  const upsert = vi.fn(async () => ({ error: null }))
  state.client = { from: vi.fn(() => ({ upsert })) }

  await flushBuffer(ownerId)

  expect(upsert).toHaveBeenCalledWith([point], {
    onConflict: 'mission_id,client_point_id',
    ignoreDuplicates: true,
  })
  expect(await getPendingGpsPointCount(ownerId)).toBe(0)
}

it('keeps mission and reconciliation state scoped to the Clerk owner', async () => {
    await setStoredMissionId('user_a', 'mission-a')

    await expect(getStoredMissionId('user_a')).resolves.toBe('mission-a')
    await expect(getStoredMissionId('user_b')).resolves.toBeNull()
    await expect(getStoredActiveMissionContext()).resolves.toEqual({ ownerId: 'user_a', missionId: 'mission-a' })
    await expect(getStoredMissionOwnerId('mission-a')).resolves.toBe('user_a')
    await expect(getStoredMissionOwnerId('mission-b')).resolves.toBeNull()

    await enqueuePendingLinkedMissionReconciliation('user_a', 'mission-a')
    await enqueuePendingLinkedMissionReconciliation('user_a', 'mission-a')
    await enqueuePendingLinkedMissionReconciliation('user_a', '  ')
    await expect(getPendingLinkedMissionReconciliationIds('user_a')).resolves.toEqual(['mission-a'])
    await removePendingLinkedMissionReconciliation('user_a', 'mission-a')
    await expect(getPendingLinkedMissionReconciliationIds('user_a')).resolves.toEqual([])

    await clearStoredMissionId('user_a')
    await expect(getStoredActiveMissionContext()).resolves.toBeNull()
})

it('keeps one pending mission-start request per owner and scope across retries', async () => {
    const first = await getOrCreateMissionStartRequestId('user_a', 'action:action-a')
    const retry = await getOrCreateMissionStartRequestId('user_a', 'action:action-a')
    const otherOwner = await getOrCreateMissionStartRequestId('user_b', 'action:action-a')
    const otherScope = await getOrCreateMissionStartRequestId('user_a', 'action:action-b')

    expect(first).toBeTruthy()
    expect(retry).toBe(first)
    expect(otherOwner).toBeTruthy()
    expect(otherScope).toBeNull()

    await clearMissionStartRequestId('user_a', first ?? undefined)
    await expect(getOrCreateMissionStartRequestId('user_a', 'action:action-b')).resolves.toBeTruthy()
    await expect(getOrCreateMissionStartRequestId('user_a', 'action:action-a')).resolves.toBeNull()
})

it('assigns distinct local record keys to buffered points across appends', async () => {
    await bufferPoint(ownerId, point)
    await bufferPoint(ownerId, { ...point, client_point_id: 'point-2', recorded_at: '2026-09-28T10:01:00.000Z' })

    const index = JSON.parse(state.values.get('_cmm_gps_buffer_index_user_123') ?? '[]') as string[]
    expect(index).toHaveLength(2)
    expect(new Set(index).size).toBe(2)
    expect(index.every((key) => state.values.has(key))).toBe(true)
})

it('rejects invalid mission owners before writing local identity state', async () => {
    await expect(setStoredMissionId('user/a', 'mission-a')).rejects.toThrow('Owner Clerk invalide')
    await clearStoredMissionId('user/a')
    await expect(getStoredActiveMissionContext()).resolves.toBeNull()
})

it('serializes reconciliation queue additions per owner without cross-owner loss', async () => {
    await Promise.all([
      enqueuePendingLinkedMissionReconciliation('user_a', 'mission-a1'),
      enqueuePendingLinkedMissionReconciliation('user_a', 'mission-a2'),
      enqueuePendingLinkedMissionReconciliation('user_b', 'mission-b1'),
    ])

    await expect(getPendingLinkedMissionReconciliationIds('user_a')).resolves.toEqual(['mission-a1', 'mission-a2'])
    await expect(getPendingLinkedMissionReconciliationIds('user_b')).resolves.toEqual(['mission-b1'])
})

it('serializes reconciliation additions and removals for one owner', async () => {
    await enqueuePendingLinkedMissionReconciliation('user_a', 'mission-a1')

    await Promise.all([
      enqueuePendingLinkedMissionReconciliation('user_a', 'mission-a2'),
      removePendingLinkedMissionReconciliation('user_a', 'mission-a1'),
    ])

    await expect(getPendingLinkedMissionReconciliationIds('user_a')).resolves.toEqual(['mission-a2'])
})

it('deduplicates reconciliation ids and keeps the bounded owner queue', async () => {
    for (let index = 0; index < 55; index += 1) {
      await enqueuePendingLinkedMissionReconciliation(ownerId, `mission-${index}`)
    }
    await enqueuePendingLinkedMissionReconciliation(ownerId, 'mission-10')

    const ids = await getPendingLinkedMissionReconciliationIds(ownerId)
    expect(ids).toHaveLength(50)
    expect(new Set(ids).size).toBe(50)
    expect(ids.at(-1)).toBe('mission-49')
})

it('keeps an offline point and replays it once Clerk/Supabase is available', replaysOfflinePoint)

it('does not discard the buffer when Supabase replay fails', async () => {
    await bufferPoint(ownerId, point)
    const upsert = vi.fn(async () => ({ error: new Error('network unavailable') }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await flushBuffer(ownerId)

    expect(upsert).toHaveBeenCalledWith([point], expect.any(Object))
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('acknowledges a replay after finalization only when the owner can read the exact persisted point', async () => {
    await bufferPoint(ownerId, point)
    state.client = createGpsClient({
      upsertError: new Error('GPS mission is not accepting points.'),
      persistedPointKeys: ['mission-1:point-1'],
    })

    await expect(flushBuffer(ownerId)).resolves.toEqual({ ok: true, data: undefined })
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('acknowledges a replay after cancellation without inserting a duplicate', async () => {
    await bufferPoint(ownerId, point)
    const client = createGpsClient({
      upsertError: new Error('GPS mission is not accepting points.'),
      persistedPointKeys: ['mission-1:point-1'],
    })
    state.client = client

    await expect(flushBuffer(ownerId)).resolves.toEqual({ ok: true, data: undefined })
    expect(client.from).toHaveBeenCalledTimes(2)
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('keeps a new point buffered when a terminal mission rejects it without a persisted row', async () => {
    await bufferPoint(ownerId, point)
    state.client = createGpsClient({
      upsertError: new Error('GPS mission is not accepting points.'),
    })

    await expect(flushBuffer(ownerId)).resolves.toEqual({
      ok: false,
      error: 'Synchronisation GPS impossible : GPS mission is not accepting points.',
    })
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('does not acknowledge a point found only under another mission identity', async () => {
    await bufferPoint(ownerId, point)
    state.client = createGpsClient({
      upsertError: new Error('GPS mission is not accepting points.'),
      persistedPointKeys: ['mission-other:point-1'],
    })

    await expect(flushBuffer(ownerId)).resolves.toMatchObject({ ok: false })
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('keeps all unconfirmed points when a batch contains confirmed and rejected replays', async () => {
    const secondPoint = { ...point, client_point_id: 'point-2', recorded_at: '2026-09-28T10:01:00.000Z' }
    await bufferPoint(ownerId, point)
    await bufferPoint(ownerId, secondPoint)
    state.client = createGpsClient({
      upsertError: new Error('GPS mission is not accepting points.'),
      persistedPointKeys: ['mission-1:point-1'],
    })

    await expect(flushBuffer(ownerId)).resolves.toMatchObject({ ok: false })
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('keeps the buffer when confirmation lookup fails', async () => {
    await bufferPoint(ownerId, point)
    state.client = createGpsClient({
      upsertError: new Error('GPS mission is not accepting points.'),
      readError: new Error('read unavailable'),
    })

    await expect(flushBuffer(ownerId)).resolves.toMatchObject({ ok: false })
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('keeps a confirmed replay buffered if the Clerk identity changes during verification', async () => {
    await bufferPoint(ownerId, point)
    state.client = createGpsClient({
      upsertError: new Error('GPS mission is not accepting points.'),
      persistedPointKeys: ['mission-1:point-1'],
      changeUserIdOnRead: 'user_other',
    })

    await expect(flushBuffer(ownerId)).resolves.toMatchObject({ ok: false })
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('keeps the buffer when the Clerk session is unavailable', async () => {
    await bufferPoint(ownerId, point)

    await expect(flushBuffer(ownerId)).resolves.toEqual({
      ok: false,
      error: 'Connexion Clerk requise pour synchroniser les données.',
    })

    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('never exposes or replays one owner buffer through another owner namespace', async () => {
    await bufferPoint('user_a', point)
    expect(await getPendingGpsPointCount('user_a')).toBe(1)
    expect(await getPendingGpsPointCount('user_b')).toBe(0)

    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }
    await flushBuffer('user_b')

    expect(upsert).not.toHaveBeenCalled()
    expect(await getPendingGpsPointCount('user_a')).toBe(1)
    state.currentUserId = 'user_a'
    await flushBuffer('user_a')
    expect(upsert).toHaveBeenCalledWith([point], expect.any(Object))
})

it('fails closed for empty or unsafe owner identifiers', async () => {
    await bufferPoint('user/a', point)
    await bufferPoint('   ', point)

    expect(await getPendingGpsPointCount('user/a')).toBe(0)
    expect(await getPendingGpsPointCount('   ')).toBe(0)
    expect(state.values.size).toBe(0)
})

it('removes malformed records without replaying them or discarding valid owner data', async () => {
    state.values.set('_cmm_gps_buffer_index_user_123', JSON.stringify(['bad-record', 'valid-record']))
    state.values.set('bad-record', '{not-json')
    state.values.set('valid-record', JSON.stringify(point))
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await flushBuffer(ownerId)

    expect(upsert).toHaveBeenCalledWith([point], expect.any(Object))
    expect(state.values.has('bad-record')).toBe(false)
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('ignores an absent, corrupt, or partially valid GPS index without losing valid records', async () => {
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
    state.values.set('_cmm_gps_buffer_index_user_123', '{not-json')
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)

    state.values.set('_cmm_gps_buffer_index_user_123', JSON.stringify(['valid-record', 42, null]))
    state.values.set('valid-record', JSON.stringify(point))
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await flushBuffer(ownerId)

    expect(upsert).toHaveBeenCalledWith([point], expect.any(Object))
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('assigns an identity to a valid point with a missing client id and preserves it on retry', async () => {
    const pointWithoutId = { ...point, client_point_id: undefined } as unknown as typeof point
    const upsert = vi.fn<(points: unknown[], options: unknown) => Promise<{ error: Error | null }>>()
      .mockResolvedValueOnce({ error: new Error('temporary failure') })
      .mockResolvedValueOnce({ error: null })
    state.client = { from: vi.fn(() => ({ upsert })) }

    await bufferPoint(ownerId, pointWithoutId)
    await flushBuffer(ownerId)
    await flushBuffer(ownerId)

    const firstPayload = upsert.mock.calls[0]?.[0]
    const secondPayload = upsert.mock.calls[1]?.[0]
    if (!Array.isArray(firstPayload) || !Array.isArray(secondPayload)) throw new Error('GPS replay payloads were not recorded')
    const firstId = (firstPayload[0] as { client_point_id?: string } | undefined)?.client_point_id
    expect(firstId).toEqual(expect.any(String))
    expect((secondPayload[0] as { client_point_id?: string } | undefined)?.client_point_id).toBe(firstId)
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('keeps owner data when the replay request throws before confirmation', async () => {
    await bufferPoint(ownerId, point)
    const upsert = vi.fn(async () => { throw new Error('connection reset') })
    state.client = { from: vi.fn(() => ({ upsert })) }

    await expect(flushBuffer(ownerId)).resolves.toEqual({
      ok: false,
      error: 'Synchronisation GPS impossible : connection reset',
    })
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('replays a large GPS buffer in bounded ordered batches', async () => {
  const points = Array.from({ length: GPS_POINT_UPSERT_BATCH_SIZE * 2 + 5 }, (_, index) => ({
    ...point,
    client_point_id: `point-${index}`,
    latitude: 48 + index / 10_000,
    recorded_at: new Date(Date.parse(point.recorded_at) + index * 1000).toISOString(),
  }))
  for (const bufferedPoint of points) await bufferPoint(ownerId, bufferedPoint)
  const client = createGpsClient({})
  state.client = client

  await flushBuffer(ownerId)

  expect(client.upsert).toHaveBeenCalledTimes(3)
  const sentBatches = client.upsert.mock.calls.map(([rows]) => rows as typeof points)
  expect(sentBatches.map((batch) => batch.length)).toEqual([GPS_POINT_UPSERT_BATCH_SIZE, GPS_POINT_UPSERT_BATCH_SIZE, 5])
  expect(sentBatches.flat().map((entry) => entry.client_point_id)).toEqual(points.map((entry) => entry.client_point_id))
  expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('keeps failed and unconfirmed batch points for an idempotent later replay', async () => {
  const points = Array.from({ length: GPS_POINT_UPSERT_BATCH_SIZE * 2 + 1 }, (_, index) => ({
    ...point,
    client_point_id: `point-${index}`,
    latitude: 48 + index / 10_000,
  }))
  for (const bufferedPoint of points) await bufferPoint(ownerId, bufferedPoint)
  const partiallyPersisted = points.slice(GPS_POINT_UPSERT_BATCH_SIZE, GPS_POINT_UPSERT_BATCH_SIZE + 3)
    .map((entry) => `${entry.mission_id}:${entry.client_point_id}`)
  const failedClient = createGpsClient({
    upsertErrors: [null, new Error('partial batch acknowledgement failed')],
    persistedPointKeys: partiallyPersisted,
  })
  state.client = failedClient

  await expect(flushBuffer(ownerId)).resolves.toMatchObject({ ok: false })

  expect(failedClient.upsert).toHaveBeenCalledTimes(2)
  expect(failedClient.upsert.mock.calls.map(([rows]) => (rows as typeof points).length))
    .toEqual([GPS_POINT_UPSERT_BATCH_SIZE, GPS_POINT_UPSERT_BATCH_SIZE])
  expect(await getPendingGpsPointCount(ownerId)).toBe(GPS_POINT_UPSERT_BATCH_SIZE - 2)

  const retryClient = createGpsClient({})
  state.client = retryClient
  await flushBuffer(ownerId)

  const retriedPoints = retryClient.upsert.mock.calls.flatMap(([rows]) => rows as typeof points)
  expect(retriedPoints.map((entry) => entry.client_point_id)).toEqual([
    ...points.slice(GPS_POINT_UPSERT_BATCH_SIZE + 3).map((entry) => entry.client_point_id),
  ])
  const persistedIds = new Set([
    ...points.slice(0, GPS_POINT_UPSERT_BATCH_SIZE).map((entry) => entry.client_point_id),
    ...points.slice(GPS_POINT_UPSERT_BATCH_SIZE, GPS_POINT_UPSERT_BATCH_SIZE + 3).map((entry) => entry.client_point_id),
    ...retriedPoints.map((entry) => entry.client_point_id),
  ])
  expect(persistedIds.size).toBe(points.length)
  expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('retries a point after a lost acknowledgement with the same stable identity', async () => {
    await bufferPoint(ownerId, point)
    const acceptedPointIds: string[] = []
    const upsert = vi.fn()
      .mockImplementationOnce(async (rows: typeof point[]) => {
        acceptedPointIds.push(rows[0].client_point_id)
        throw new Error('ack lost after commit')
      })
      .mockImplementationOnce(async (rows: typeof point[]) => {
        acceptedPointIds.push(rows[0].client_point_id)
        return { error: null }
      })
    state.client = { from: vi.fn(() => ({ upsert })) }

    await flushBuffer(ownerId)
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
    await flushBuffer(ownerId)

    expect(acceptedPointIds).toEqual(['point-1', 'point-1'])
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('persists an identity for a legacy buffered point before a restart/retry', async () => {
    const legacyPoint = { ...point, client_point_id: undefined }
    state.values.set('_cmm_gps_buffer_index_user_123', JSON.stringify(['legacy-record']))
    state.values.set('legacy-record', JSON.stringify(legacyPoint))
    const acceptedPointIds: string[] = []
    const upsert = vi.fn()
      .mockImplementationOnce(async (rows: typeof point[]) => {
        acceptedPointIds.push(rows[0].client_point_id)
        return { error: new Error('ack lost after commit') }
      })
      .mockImplementationOnce(async (rows: typeof point[]) => {
        acceptedPointIds.push(rows[0].client_point_id)
        return { error: null }
      })
    state.client = { from: vi.fn(() => ({ upsert })) }

    await flushBuffer(ownerId)
    const persistedAfterFirstAttempt = JSON.parse(state.values.get('legacy-record') ?? '{}') as { client_point_id?: string }
    expect(persistedAfterFirstAttempt.client_point_id).toEqual(expect.any(String))
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)

    await flushBuffer(ownerId)

    expect(acceptedPointIds).toHaveLength(2)
    expect(acceptedPointIds[1]).toBe(acceptedPointIds[0])
    expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})

it('refuses replay after the Clerk account changes without touching the owner buffer', async () => {
    await bufferPoint(ownerId, point)
    state.currentUserId = 'user_other'
    const upsert = vi.fn(async () => ({ error: null }))
    state.client = { from: vi.fn(() => ({ upsert })) }

    await expect(flushBuffer(ownerId)).resolves.toEqual({
      ok: false,
      error: 'Identité Clerk obsolète : synchronisation interrompue.',
    })
    expect(upsert).not.toHaveBeenCalled()
    expect(await getPendingGpsPointCount(ownerId)).toBe(1)
})

it('keeps a point buffered while an earlier replay is in flight', async () => {
  const pointB = { ...point, latitude: 48.857, recorded_at: '2026-09-28T10:00:05.000Z' }
  await bufferPoint(ownerId, point)

  let releaseFirstInsert!: () => void
  const upsert = vi.fn()
    .mockImplementationOnce(
      () => new Promise<{ error: null }>((resolve) => {
        releaseFirstInsert = () => resolve({ error: null })
      }),
    )
    .mockResolvedValue({ error: null })
  state.client = { from: vi.fn(() => ({ upsert })) }

  const firstFlush = flushBuffer(ownerId)
  await vi.waitFor(() => expect(upsert).toHaveBeenCalledOnce())
  const concurrentFlush = flushBuffer(ownerId)

  await bufferPoint(ownerId, pointB)
  releaseFirstInsert()
  await Promise.all([firstFlush, concurrentFlush])

  expect(upsert).toHaveBeenLastCalledWith([point], expect.any(Object))
  expect(await getPendingGpsPointCount(ownerId)).toBe(1)

  await flushBuffer(ownerId)

  expect(upsert).toHaveBeenCalledTimes(2)
  expect(upsert).toHaveBeenLastCalledWith([pointB], expect.any(Object))
  expect(await getPendingGpsPointCount(ownerId)).toBe(0)
})
