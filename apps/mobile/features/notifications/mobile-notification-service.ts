import { getAuthenticatedSupabaseClient, getClerkUserId } from '../../shared/lib/supabase'
import { INBOX_PAGE_SIZE, inboxCursorFilter, parseInboxNotification, parseInboxPage, validateNotificationId, type InboxCursor, type InboxPage, type InboxNotification } from './notification-inbox-contract'

const COLUMNS = 'id,type,title,content,created_at,read_at,seen_at'

async function assertOwner(ownerId: string) {
  if (!ownerId || await getClerkUserId() !== ownerId) throw new Error('Session modifiée. Rouvrez votre compte.')
}

async function ownerClient(ownerId: string) {
  await assertOwner(ownerId)
  const client = await getAuthenticatedSupabaseClient()
  if (!client) throw new Error('Session indisponible.')
  await assertOwner(ownerId)
  return client
}

export async function loadNotificationInbox(ownerId: string, cursor: InboxCursor | null = null): Promise<InboxPage> {
  const filter = cursor ? inboxCursorFilter(cursor) : null
  const client = await ownerClient(ownerId)
  let query = client.from('app_notifications').select(COLUMNS)
    .eq('user_id', ownerId).order('created_at', { ascending: false })
    .order('id', { ascending: false }).limit(INBOX_PAGE_SIZE + 1)
  if (filter) query = query.or(filter)
  const { data, error } = await query
  await assertOwner(ownerId)
  if (error) throw new Error('Notifications indisponibles.')
  return parseInboxPage(data)
}

export async function markInboxNotificationRead(ownerId: string, id: string): Promise<InboxNotification> {
  validateNotificationId(id)
  const client = await ownerClient(ownerId)
  const now = new Date().toISOString()
  const { data, error } = await client.from('app_notifications')
    .update({ read_at: now, seen_at: now })
    .eq('user_id', ownerId).eq('id', id).is('read_at', null).select(COLUMNS).maybeSingle()
  await assertOwner(ownerId)
  if (error) throw new Error('La lecture n’a pas pu être enregistrée.')
  // A concurrent read may already have recorded the receipt. Verify the persisted row.
  const result = data ? { data, error: null } : await client.from('app_notifications')
    .select(COLUMNS).eq('user_id', ownerId).eq('id', id).maybeSingle()
  await assertOwner(ownerId)
  if (result.error || !result.data) throw new Error('Notification indisponible.')
  const notification = parseInboxNotification(result.data)
  if (notification.id !== id || notification.read_at === null) throw new Error('Lecture non confirmée.')
  return notification
}
