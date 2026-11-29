import { decodePublicGeometry, type PreviewGeometry } from '../../shared/lib/geometry-preview'

export const PUBLIC_FEED_LIMIT = 24
export const EVENT_PAGE_LIMIT = 20
export type FeedTab = 'future' | 'past'
export type FeedAction = {
  id: string; source: string; key: string; title: string; location: string; date: string
  organizer: string | null; kind: FeedTab
}
export type FeedSnapshot = { actions: FeedAction[]; partial: boolean }
export type PublicActionDetail = {
  id: string; kind: 'invitation' | 'result'; title: string; date: string; location: string
  organizer: string; startTime: string | null; endTime: string | null
  objective: string | null; retrospective: Array<{ label: string; text: string }>
  geometry: PreviewGeometry | null; geometryUnavailable: boolean
}
export type PublicEvent = { id: string; title: string; date: string; location: string; description: string | null }
export type EventPage = { items: PublicEvent[]; nextCursor: string | null }
export type PublicPartner = { id: string; name: string; location: string | null; description: string | null; kind: string | null }

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}
function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}
function rows(value: unknown, max?: number): { envelope: Record<string, unknown>; items: unknown[] } {
  const envelope = record(value)
  if (!envelope || envelope.status !== 'ok' || !Array.isArray(envelope.items)
    || envelope.count !== envelope.items.length || (max !== undefined && envelope.items.length > max)) {
    throw new Error('Réponse publique invalide.')
  }
  return { envelope, items: envelope.items }
}

export function decodePublicFeed(value: unknown, tab: FeedTab): FeedSnapshot {
  const { envelope, items } = rows(value, PUBLIC_FEED_LIMIT)
  if (typeof envelope.partialSource !== 'boolean') throw new Error('État des sources indisponible.')
  const actions: FeedAction[] = []
  const seen = new Set<string>()
  let partial = envelope.partialSource
  for (const raw of items) {
    const item = record(raw)
    const contract = record(item?.contract)
    const metadata = record(contract?.metadata)
    const preparation = record(metadata?.preparationData)
    const source = text(contract?.source ?? item?.source)
    const id = text(item?.id)
    const location = text(item?.location_label)
    const date = text(item?.action_date)
    const phase = metadata?.actionPhase
    // The future endpoint includes published pending actions; status alone is not completion.
    const admissible = contract?.type === 'action' && (tab === 'future'
      ? phase === 'pre_action' && source === 'actions' && Boolean(text(contract.publishedAt))
        && (item?.status === 'pending' || item?.status === 'approved')
      : phase === 'post_action_complete' && item?.status === 'approved')
    if (!admissible || !id || !source || !location || !date) { partial = true; continue }
    const key = JSON.stringify([source, id])
    if (seen.has(key)) { partial = true; continue }
    seen.add(key)
    actions.push({ key, id, source, location, date, kind: tab,
      title: text(preparation?.actionTitle) ?? text(item?.actionTitle) ?? location,
      organizer: text(item?.association_name) ?? text(item?.actor_name) })
  }
  return { actions, partial }
}

const RETROSPECTIVE_FIELDS = [
  ['thanksMessage', 'Remerciements'], ['workedWell', 'Ce qui a fonctionné'],
  ['blockers', 'Difficultés'], ['improveNextTime', 'Pour la prochaine action'],
] as const
export function decodePublicActionDetail(value: unknown, expectedId: string): PublicActionDetail {
  const ref = record(record(value)?.reference)
  const title = text(ref?.title), date = text(ref?.actionDate), location = text(ref?.locationLabel), organizer = text(ref?.organizerLabel)
  if (!ref || ref.id !== expectedId || (ref.shareKind !== 'invitation' && ref.shareKind !== 'result')
    || !title || !date || !location || !organizer) throw new Error('Référence d’action invalide.')
  const retrospective = record(ref.retrospective)
  const published = ref.shareKind === 'result' && Boolean(text(retrospective?.publishedAt))
  let geometry: PreviewGeometry | null = null
  let geometryUnavailable = false
  try { geometry = decodePublicGeometry(ref.route) } catch { geometryUnavailable = true }
  return { id: expectedId, kind: ref.shareKind, title, date, location, organizer, geometry, geometryUnavailable,
    startTime: text(ref.eventStartTime), endTime: text(ref.eventEndTime), objective: text(ref.objective),
    retrospective: published ? RETROSPECTIVE_FIELDS.flatMap(([key, label]) => {
      const content = text(retrospective?.[key])
      return content ? [{ label, text: content }] : []
    }) : [] }
}

export function decodeEventPage(value: unknown): EventPage {
  const { envelope, items } = rows(value, EVENT_PAGE_LIMIT)
  if (typeof envelope.hasMore !== 'boolean' || (envelope.hasMore ? !text(envelope.nextCursor) : envelope.nextCursor !== null)) {
    throw new Error('Pagination événementielle invalide.')
  }
  const seen = new Set<string>()
  return { items: items.map(raw => {
    const item = record(raw)
    const id = text(item?.id), title = text(item?.title), date = text(item?.eventDate), location = text(item?.locationLabel)
    if (!id || !title || !date || !location || seen.has(id)) throw new Error('Événement public invalide.')
    seen.add(id)
    return { id, title, date, location, description: text(item?.description) }
  }), nextCursor: envelope.hasMore ? text(envelope.nextCursor) : null }
}

export function decodePublicPartners(value: unknown): PublicPartner[] {
  const { items } = rows(value)
  const seen = new Set<string>()
  return items.map(raw => {
    const item = record(raw)
    const id = text(item?.id), name = text(item?.name)
    if (!id || !name || seen.has(id)) throw new Error('Partenaire public invalide.')
    seen.add(id)
    // Do not retain internal contacts, owner identifiers, or URLs from the payload.
    return { id, name, location: text(item?.location), description: text(item?.description), kind: text(item?.kind) }
  })
}

export function publicActionWebPath(action: { id: string; kind: 'invitation' | 'result' }): string {
  return action.kind === 'invitation' ? '/sections/rejoindre-une-action?actionId=' + encodeURIComponent(action.id)
    : '/actions/map?actionId=' + encodeURIComponent(action.id)
}
