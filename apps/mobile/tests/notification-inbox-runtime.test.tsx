import React, { useEffect } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const service = vi.hoisted(() => ({ load: vi.fn(), markRead: vi.fn() }))
vi.mock('../features/notifications/mobile-notification-service', () => ({
  loadNotificationInbox: service.load,
  markInboxNotificationRead: service.markRead,
}))

import { useNotificationInbox } from '../features/notifications/use-notification-inbox'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

const row: { id: string; title: string; content: string; read_at: string | null } = { id: 'notice-a', title: 'Action', content: 'Confirmée', read_at: null }
let current!: ReturnType<typeof useNotificationInbox>
function Probe({ ownerId }: { ownerId: string }) {
  const value = useNotificationInbox(ownerId)
  useEffect(() => { current = value }, [value])
  return null
}

describe('notification inbox ownership', () => {
  beforeEach(() => { service.load.mockReset(); service.markRead.mockReset() })

  it('discards an old owner response and reads only the new inbox', async () => {
    const oldPage = deferred<{ notifications: typeof row[]; nextCursor: null }>()
    service.load.mockReturnValueOnce(oldPage.promise).mockResolvedValueOnce({
      notifications: [{ ...row, id: 'notice-b' }], nextCursor: null,
    })
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<Probe ownerId="owner-a" />) })
    expect(current.busy).toBe(true)
    await act(async () => { renderer.update(<Probe ownerId="owner-b" />) })
    expect(current.notifications.map(item => item.id)).toEqual(['notice-b'])
    await act(async () => { oldPage.resolve({ notifications: [row], nextCursor: null }); await oldPage.promise })
    expect(current.notifications.map(item => item.id)).toEqual(['notice-b'])
    expect(service.load).toHaveBeenLastCalledWith('owner-b', null)
    await act(async () => { renderer.unmount() })
  })

  it('appends a page and updates only the acknowledged notification', async () => {
    const cursor = { createdAt: '2026-11-20T12:00:00Z', id: 'notice-a' }
    const second = { ...row, id: 'notice-b' }
    service.load.mockResolvedValueOnce({ notifications: [row], nextCursor: cursor })
      .mockResolvedValueOnce({ notifications: [second], nextCursor: null })
    service.markRead.mockResolvedValue({ ...second, read_at: '2026-11-20T13:00:00Z' })
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<Probe ownerId="owner-a" />) })
    expect(current.hasMore).toBe(true)
    await act(async () => { await current.loadMore() })
    expect(service.load).toHaveBeenLastCalledWith('owner-a', cursor)
    expect(current.notifications.map(item => item.id)).toEqual(['notice-a', 'notice-b'])
    expect(current.hasMore).toBe(false)
    await act(async () => { await current.markRead('notice-b') })
    expect(current.notifications[0]?.read_at).toBeNull()
    expect(current.notifications[1]?.read_at).toBe('2026-11-20T13:00:00Z')
    await act(async () => { await current.markRead('notice-b'); await current.loadMore() })
    expect(service.markRead).toHaveBeenCalledTimes(1)
    expect(service.load).toHaveBeenCalledTimes(2)
    await act(async () => { renderer.unmount() })
  })

  it('keeps the first page when a duplicate page is rejected and permits refresh', async () => {
    const cursor = { createdAt: '2026-11-20T12:00:00Z', id: 'notice-a' }
    service.load.mockResolvedValueOnce({ notifications: [row], nextCursor: cursor })
      .mockResolvedValueOnce({ notifications: [row], nextCursor: null })
      .mockResolvedValueOnce({ notifications: [], nextCursor: null })
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<Probe ownerId="owner-a" />) })
    await act(async () => { await current.loadMore() })
    expect(current.error).toContain('La boîte a changé')
    expect(current.notifications.map(item => item.id)).toEqual(['notice-a'])
    await act(async () => { await current.refresh() })
    expect(current.error).toBeNull()
    expect(current.notifications).toEqual([])
    await act(async () => { renderer.unmount() })
  })

  it('ignores a pending read receipt after the owner changes', async () => {
    const receipt = deferred<typeof row>()
    service.load.mockResolvedValueOnce({ notifications: [row], nextCursor: null })
      .mockResolvedValueOnce({ notifications: [{ ...row, id: 'notice-b' }], nextCursor: null })
    service.markRead.mockReturnValueOnce(receipt.promise)
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<Probe ownerId="owner-a" />) })
    let reading!: Promise<void>
    await act(async () => { reading = current.markRead('notice-a') })
    expect(current.busy).toBe(true)
    await act(async () => { await current.refresh() })
    expect(service.load).toHaveBeenCalledTimes(1)
    await act(async () => { renderer.update(<Probe ownerId="owner-b" />) })
    await act(async () => { receipt.resolve({ ...row, read_at: '2026-11-20T13:00:00Z' }); await reading })
    expect(current.notifications.map(item => item.id)).toEqual(['notice-b'])
    expect(current.busy).toBe(false)
    await act(async () => { renderer.unmount() })
  })

  it('reports an unstructured load failure and recovers on refresh', async () => {
    service.load.mockRejectedValueOnce('offline').mockResolvedValueOnce({ notifications: [row], nextCursor: null })
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<Probe ownerId="owner-a" />) })
    expect(current.error).toBe('Notifications indisponibles.')
    await act(async () => { await current.refresh() })
    expect(current.error).toBeNull()
    expect(current.notifications).toHaveLength(1)
    await act(async () => { renderer.unmount() })
  })

  it('keeps the previous unread item when marking it fails', async () => {
    service.load.mockResolvedValue({ notifications: [row], nextCursor: null })
    service.markRead.mockRejectedValue(new Error('Lecture refusée'))
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<Probe ownerId="owner-a" />) })
    await act(async () => { await current.markRead(row.id) })
    expect(current.notifications[0]?.read_at).toBeNull()
    expect(current.error).toBe('Lecture refusée')
    expect(current.busy).toBe(false)
    await act(async () => { renderer.unmount() })
  })
})
