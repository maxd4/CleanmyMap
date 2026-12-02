export const INBOX_PAGE_SIZE = 20

export type InboxNotification = {
  id: string
  title: string
  content: string
  type: string
  created_at: string
  read_at: string | null
  seen_at: string | null
}
export type InboxCursor = { createdAt: string; id: string }
export type InboxPage = { notifications: InboxNotification[]; nextCursor: InboxCursor | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && TIMESTAMP.test(value) && Number.isFinite(Date.parse(value))
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Notification invalide.')
  return value as Record<string, unknown>
}

export function validateNotificationId(id: string): void {
  if (!UUID.test(id)) throw new Error('Identifiant de notification invalide.')
}

export function parseInboxNotification(value: unknown): InboxNotification {
  const row = record(value)
  const { id, title, content, type, created_at, read_at, seen_at } = row
  if (typeof id !== 'string' || typeof title !== 'string' || typeof content !== 'string' ||
      typeof type !== 'string' || !validTimestamp(created_at) ||
      (read_at !== null && !validTimestamp(read_at)) ||
      (seen_at !== null && !validTimestamp(seen_at))) throw new Error('Notification invalide.')
  validateNotificationId(id)
  return { id, title, content, type, created_at, read_at, seen_at }
}

export function inboxCursorFilter(cursor: InboxCursor): string {
  validateNotificationId(cursor.id)
  if (!validTimestamp(cursor.createdAt)) throw new Error('Curseur de notification invalide.')
  return `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`
}

export function parseInboxPage(value: unknown): InboxPage {
  if (!Array.isArray(value) || value.length > INBOX_PAGE_SIZE + 1) throw new Error('Page de notifications invalide.')
  const rows = value.map(parseInboxNotification)
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Page de notifications dupliquée.')
  const notifications = rows.slice(0, INBOX_PAGE_SIZE)
  const last = notifications[notifications.length - 1]
  return {
    notifications,
    nextCursor: rows.length > INBOX_PAGE_SIZE && last ? { createdAt: last.created_at, id: last.id } : null,
  }
}

export function appendInboxPage(current: InboxNotification[], page: InboxPage): InboxNotification[] {
  const ids = new Set(current.map(row => row.id))
  if (page.notifications.some(row => ids.has(row.id))) throw new Error('La boîte a changé. Actualisez les notifications.')
  return [...current, ...page.notifications]
}
