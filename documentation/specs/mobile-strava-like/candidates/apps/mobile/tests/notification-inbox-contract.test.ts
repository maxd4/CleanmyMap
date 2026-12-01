import { describe, expect, it } from 'vitest'
import { appendInboxPage, inboxCursorFilter, parseInboxNotification, parseInboxPage } from '../features/notifications/notification-inbox-contract'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const row = (n: number) => ({ id: id(n), title: 'Action', content: 'Information', type: 'action_event', created_at: '2026-11-20T12:00:00+00:00', read_at: null, seen_at: null })

describe('private notification inbox contract', () => {
  it('takes a stable cursor from the last displayed row, not the lookahead', () => {
    const page = parseInboxPage(Array.from({ length: 21 }, (_, n) => row(n)))
    expect(page.notifications).toHaveLength(20)
    expect(page.nextCursor).toEqual({ createdAt: row(19).created_at, id: id(19) })
    expect(parseInboxPage([row(0)]).nextCursor).toBeNull()
  })

  it('does not project payload or owner information into the UI', () => {
    expect(parseInboxNotification({ ...row(1), user_id: 'other', payload: { decision: 'accepted' } })).toEqual(row(1))
  })

  it('rejects malformed or injected cursor and rows, not a false empty inbox', () => {
    expect(() => inboxCursorFilter({ id: 'a),user_id.eq.other', createdAt: row(1).created_at })).toThrow()
    expect(() => inboxCursorFilter({ id: id(1), createdAt: '2026-01-01,other.eq.x' })).toThrow()
    expect(() => parseInboxPage(null)).toThrow()
    expect(() => parseInboxPage([{ ...row(1), read_at: 'invalid' }])).toThrow()
    expect(() => parseInboxPage([row(1), row(1)])).toThrow()
  })

  it('rejects pagination duplicates without removing already displayed receipts', () => {
    expect(appendInboxPage([row(1)], parseInboxPage([row(2)]))).toEqual([row(1), row(2)])
    expect(() => appendInboxPage([row(1)], parseInboxPage([row(1)]))).toThrow()
  })
  it('distinguishes an empty inbox from an oversized page and serializes the exact cursor', () => {
    expect(parseInboxPage([])).toEqual({ notifications: [], nextCursor: null })
    expect(() => parseInboxPage(Array.from({ length: 22 }, (_, n) => row(n)))).toThrow()
    expect(inboxCursorFilter({ id: id(1), createdAt: row(1).created_at })).toBe(
      `created_at.lt.${row(1).created_at},and(created_at.eq.${row(1).created_at},id.lt.${id(1)})`,
    )
  })
})
