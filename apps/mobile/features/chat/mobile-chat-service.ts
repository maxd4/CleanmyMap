import { getClerkUserId } from '../../shared/lib/supabase'
import { mobileRequest } from '../../shared/lib/mobile-api-client'
import { decodeChatInbox, decodeChatMessage, decodeChatPage, encodeChatText, scopeQuery, type ChatCursor, type ChatScope } from './chat-contract'

async function ownerRequest(owner: string, path: string, init?: RequestInit): Promise<unknown> {
  if (!owner || await getClerkUserId() !== owner) throw new Error('Session modifiée.')
  const result = await mobileRequest<unknown>(path, init)
  if (await getClerkUserId() !== owner) throw new Error('Session modifiée.')
  return result
}
export async function loadMobileChatInbox(owner: string) {
  return decodeChatInbox(await ownerRequest(owner, '/api/chat/inbox'))
}
export async function loadMobileChatPage(owner: string, scope: ChatScope, cursor: ChatCursor | null = null) {
  const query = new URLSearchParams(scopeQuery(scope))
  if (cursor) { query.set('beforeCreatedAt', cursor.createdAt); query.set('beforeId', cursor.id) }
  return decodeChatPage(await ownerRequest(owner, '/api/chat?' + query.toString()), owner, scope)
}
export async function sendMobileChatText(owner: string, scope: ChatScope, content: string) {
  const value = await ownerRequest(owner, '/api/chat', { method: 'POST', body: JSON.stringify(encodeChatText(scope, content)) })
  if (!value || typeof value !== 'object' || !('status' in value) || value.status !== 'sent' || !('message' in value)) throw new Error('Envoi non confirmé.')
  const message = decodeChatMessage(value.message, owner, scope)
  if (!message.mine) throw new Error('Accusé d’envoi incohérent.')
  return message
}
export async function markMobileChatRead(owner: string, peerId: string) {
  const value = await ownerRequest(owner, '/api/chat/inbox', { method: 'PATCH', body: JSON.stringify({ peerId }) })
  if (!value || typeof value !== 'object' || !('status' in value) || value.status !== 'read'
    || !('peerId' in value) || value.peerId !== peerId || !('lastReadAt' in value)
    || typeof value.lastReadAt !== 'string' || !Number.isFinite(Date.parse(value.lastReadAt))) throw new Error('Lecture non confirmée.')
}
