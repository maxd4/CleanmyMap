import { getClerkUserId } from '../../shared/lib/supabase'
import { mobileRequest } from '../../shared/lib/mobile-api-client'
import { decodeRetrospective, encodeRetrospectiveDraft, type RetrospectiveDraft, type RetrospectiveEditor } from './retrospective-contract'

async function assertOwner(ownerId: string) {
  if (!ownerId || await getClerkUserId() !== ownerId) throw new Error('Votre session a changé. Rouvrez votre compte.')
}
async function request(ownerId: string, actionId: string, init?: RequestInit) {
  await assertOwner(ownerId)
  const response = await mobileRequest<unknown>('/api/actions/' + encodeURIComponent(actionId) + '/retrospective', init)
  await assertOwner(ownerId)
  return decodeRetrospective(response)
}
export function loadMobileRetrospective(ownerId: string, actionId: string) {
  return request(ownerId, actionId)
}
export async function saveMobileRetrospective(ownerId: string, actionId: string, fields: RetrospectiveDraft): Promise<RetrospectiveEditor> {
  const result = await request(ownerId, actionId, { method: 'PUT', body: JSON.stringify(encodeRetrospectiveDraft(fields)) })
  if (!result) throw new Error('Enregistrement non confirmé.')
  return result
}
export async function publishMobileRetrospective(ownerId: string, actionId: string): Promise<RetrospectiveEditor> {
  const result = await request(ownerId, actionId, { method: 'POST' })
  if (!result?.publishedAt) throw new Error('Publication non confirmée.')
  return result
}
