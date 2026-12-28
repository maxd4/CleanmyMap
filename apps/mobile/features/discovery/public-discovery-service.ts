import { mobilePublicRequest } from '../../shared/lib/mobile-public-api'
import { decodePublicFeed, decodePublicActionDetail, decodeEventPage, decodePublicPartners, PUBLIC_FEED_LIMIT, EVENT_PAGE_LIMIT, type FeedTab } from './public-discovery-contract'

export async function loadPublicFeed(tab: FeedTab, signal: AbortSignal) {
  const query = new URLSearchParams({ limit: String(PUBLIC_FEED_LIMIT), status: 'approved', types: 'action' })
  if (tab === 'future') query.set('view', 'future')
  return decodePublicFeed(await mobilePublicRequest('/api/actions?' + query.toString(), signal), tab)
}
export async function loadPublicActionReference(actionId: string, signal: AbortSignal) {
  return decodePublicActionDetail(await mobilePublicRequest('/api/actions/' + encodeURIComponent(actionId) + '/public', signal), actionId)
}
export async function loadPublicEvents(phase: 'upcoming' | 'past', cursor: string | null, signal: AbortSignal) {
  const query = new URLSearchParams({ limit: String(EVENT_PAGE_LIMIT), phase })
  if (cursor) query.set('cursor', cursor)
  return decodeEventPage(await mobilePublicRequest('/api/community/events?' + query.toString(), signal))
}
export async function loadPublicPartners(signal: AbortSignal) {
  return decodePublicPartners(await mobilePublicRequest('/api/partners/published-directory', signal))
}
