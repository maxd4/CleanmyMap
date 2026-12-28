import { describe, expect, it } from 'vitest'
import { decodePublicFeed, decodePublicActionDetail, decodeEventPage, decodePublicPartners, publicActionWebPath } from '../features/discovery/public-discovery-contract'

const action = { id: 'a', source: 'actions', status: 'pending', location_label: 'Paris', action_date: '2027-01-01',
  contract: { type: 'action', source: 'actions', publishedAt: '2026-11-30', metadata: { actionPhase: 'pre_action', preparationData: { actionTitle: 'Parc' } } } }
describe('public discovery', () => {
  it('accepts only explicitly published future actions and never turns pending into a completed action', () => {
    const snapshot = { status: 'ok', count: 2, partialSource: false, items: [action, { ...action, id: 'b', contract: { ...action.contract, publishedAt: null } }] }
    expect(decodePublicFeed(snapshot, 'future').actions.map(item => item.id)).toEqual(['a'])
    expect(decodePublicFeed(snapshot, 'future').partial).toBe(true)
    expect(decodePublicFeed(snapshot, 'past').actions).toEqual([])
  })
  it('rejects invalid public identity and does not expose unpublished retrospectives', () => {
    const reference = { id: 'a', shareKind: 'result', title: 'Parc', actionDate: '2026-11-01', locationLabel: 'Paris', organizerLabel: 'Collectif', retrospective: { thanksMessage: 'Privé' } }
    expect(() => decodePublicActionDetail({ reference }, 'b')).toThrow()
    expect(decodePublicActionDetail({ reference }, 'a').retrospective).toEqual([])
    expect(decodePublicActionDetail({ reference: { ...reference, retrospective: { ...reference.retrospective, publishedAt: '2026-11-02' } } }, 'a').retrospective).toEqual([{ label: 'Remerciements', text: 'Privé' }])
    expect(publicActionWebPath({ id: 'a&b', kind: 'invitation' })).toBe('/sections/rejoindre-une-action?actionId=a%26b')
  })
  it('uses the exact public route and marks unsupported geometry unavailable without changing a line into an area', () => {
    const reference = { id: 'a', shareKind: 'result', title: 'Parc', actionDate: '2026-11-01', locationLabel: 'Paris', organizerLabel: 'Collectif',
      route: { kind: 'polyline', geojson: JSON.stringify({ type: 'LineString', coordinates: [[2,48],[2.1,48.1]] }) } }
    expect(decodePublicActionDetail({ reference }, 'a').geometry).toEqual({ kind: 'line', lines: [[{ longitude: 2, latitude: 48 }, { longitude: 2.1, latitude: 48.1 }]] })
    const unsupported = decodePublicActionDetail({ reference: { ...reference, route: { ...reference.route, geojson: JSON.stringify({ type: 'LineString', coordinates: [[179,48],[-179,48]] }) } } }, 'a')
    expect(unsupported.geometry).toBeNull()
    expect(unsupported.geometryUnavailable).toBe(true)
  })
  it('keeps event pagination explicit and rejects malformed cursor responses', () => {
    const item = { id: 'e', title: 'Événement', eventDate: '2026-11-30', locationLabel: 'Paris' }
    const page = { status: 'ok', count: 1, items: [item], hasMore: true, nextCursor: 'cursor' }
    expect(decodeEventPage(page).nextCursor).toBe('cursor')
    expect(() => decodeEventPage({ ...page, nextCursor: null })).toThrow()
    expect(() => decodeEventPage({ ...page, count: 2, items: [item, item] })).toThrow()
  })
  it('only projects public partner display fields', () => {
    const items = [{ id: 'p', name: 'Collectif', internalAdminContact: { email: 'private' }, websiteUrl: 'https://example.test' }]
    expect(decodePublicPartners({ status: 'ok', count: 1, items })).toEqual([{ id: 'p', name: 'Collectif', description: null, location: null, kind: null }])
    expect(() => decodePublicPartners({ status: 'ok', count: 2, items })).toThrow()
  })
})
