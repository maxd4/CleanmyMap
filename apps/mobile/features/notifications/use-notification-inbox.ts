import { useCallback, useEffect, useRef, useState } from 'react'
import { appendInboxPage, type InboxCursor, type InboxNotification } from './notification-inbox-contract'
import { loadNotificationInbox, markInboxNotificationRead } from './mobile-notification-service'

export function useNotificationInbox(ownerId: string) {
  const [notifications, setNotifications] = useState<InboxNotification[]>([])
  const [nextCursor, setNextCursor] = useState<InboxCursor | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const generation = useRef(0)
  const lock = useRef(false)
  const rows = useRef<InboxNotification[]>([])
  const fetchPage = useCallback(async (cursor: InboxCursor | null, operation: number) => {
    try {
      const page = await loadNotificationInbox(ownerId, cursor)
      if (operation !== generation.current) return
      const next = cursor ? appendInboxPage(rows.current, page) : page.notifications
      rows.current = next
      setNotifications(next)
      setNextCursor(page.nextCursor)
    } catch (value) {
      if (operation === generation.current) setError(value instanceof Error ? value.message : 'Notifications indisponibles.')
    } finally {
      if (operation === generation.current) { lock.current = false; setBusy(false) }
    }
  }, [ownerId])

  const load = useCallback(async (cursor: InboxCursor | null) => {
    if (lock.current) return
    lock.current = true
    const operation = ++generation.current
    setBusy(true)
    setError(null)
    await fetchPage(cursor, operation)
  }, [fetchPage])

  const [previousOwner, setPreviousOwner] = useState(ownerId)
  if (previousOwner !== ownerId) {
    setPreviousOwner(ownerId)
    setNotifications([])
    setNextCursor(null)
    setBusy(true)
    setError(null)
  }

  useEffect(() => {
    rows.current = []
    lock.current = true
    const operation = ++generation.current
    void fetchPage(null, operation)
    return () => { generation.current += 1; lock.current = false }
  }, [fetchPage])

  async function markRead(id: string) {
    if (lock.current || !rows.current.some(row => row.id === id && row.read_at === null)) return
    lock.current = true
    const operation = ++generation.current
    setBusy(true)
    setError(null)
    try {
      const receipt = await markInboxNotificationRead(ownerId, id)
      if (operation !== generation.current) return
      const next = rows.current.map(row => row.id === receipt.id ? receipt : row)
      rows.current = next
      setNotifications(next)
    } catch (value) {
      if (operation === generation.current) setError(value instanceof Error ? value.message : 'Lecture non confirmée.')
    } finally {
      if (operation === generation.current) { lock.current = false; setBusy(false) }
    }
  }

  return { notifications, busy, error, hasMore: nextCursor !== null,
    refresh: () => load(null), loadMore: () => nextCursor ? load(nextCursor) : Promise.resolve(), markRead }
}
