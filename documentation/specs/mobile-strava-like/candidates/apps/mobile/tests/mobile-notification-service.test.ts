import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ getOwner: vi.fn(), getClient: vi.fn() }))
vi.mock('../shared/lib/supabase', () => ({ getClerkUserId: state.getOwner, getAuthenticatedSupabaseClient: state.getClient }))
import { loadNotificationInbox, markInboxNotificationRead } from '../features/notifications/mobile-notification-service'

const row = { id: '00000000-0000-4000-8000-000000000001', title: 'Action', content: 'Information', type: 'action_event', created_at: '2026-11-20T12:00:00+00:00', read_at: null, seen_at: null }

function client(result: unknown) {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(), maybeSingle: vi.fn(async () => result),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  }
  return { query, from: vi.fn(() => query) }
}

describe('notification owner boundary', () => {
  beforeEach(() => { state.getOwner.mockReset().mockResolvedValue('owner-a'); state.getClient.mockReset() })

  it('limits and scopes reads without loading private event payloads', async () => {
    const c = client({ data: [row], error: null })
    state.getClient.mockResolvedValue(c)
    expect((await loadNotificationInbox('owner-a')).notifications).toEqual([row])
    expect(c.from).toHaveBeenCalledWith('app_notifications')
    expect(c.query.eq).toHaveBeenCalledWith('user_id', 'owner-a')
    expect(c.query.limit).toHaveBeenCalledWith(21)
    expect(c.query.select).toHaveBeenCalledWith('id,type,title,content,created_at,read_at,seen_at')
  })

  it('refuses foreign owner and discards a result after session change', async () => {
    state.getOwner.mockResolvedValueOnce('owner-b')
    await expect(loadNotificationInbox('owner-a')).rejects.toThrow('Session modifiée')
    expect(state.getClient).not.toHaveBeenCalled()
    const c = client({ data: [row], error: null })
    state.getClient.mockResolvedValue(c)
    state.getOwner.mockResolvedValueOnce('owner-a').mockResolvedValueOnce('owner-a').mockResolvedValueOnce('owner-b')
    await expect(loadNotificationInbox('owner-a')).rejects.toThrow('Session modifiée')
  })

  it('marks only read and seen receipts and requires the returned server row', async () => {
    const receipt = { ...row, read_at: row.created_at, seen_at: row.created_at }
    const c = client({ data: receipt, error: null })
    state.getClient.mockResolvedValue(c)
    expect(await markInboxNotificationRead('owner-a', row.id)).toEqual(receipt)
    expect(Object.keys(c.query.update.mock.calls[0]?.[0] ?? {}).sort()).toEqual(['read_at', 'seen_at'])
    expect(c.query.eq).toHaveBeenCalledWith('id', row.id)
    expect(c.query.eq).toHaveBeenCalledWith('user_id', 'owner-a')
    expect(c.query.is).toHaveBeenCalledWith('read_at', null)
  })

  it('does not report success if no owner-scoped receipt is returned', async () => {
    const c = client({ data: null, error: null })
    state.getClient.mockResolvedValue(c)
    await expect(markInboxNotificationRead('owner-a', row.id)).rejects.toThrow('Notification indisponible')
  })
})
