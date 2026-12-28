import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mobilePublicRequest } from '../shared/lib/mobile-public-api'
import { loadPublicActionReference, loadPublicEvents, loadPublicFeed, loadPublicPartners } from '../features/discovery/public-discovery-service'
import { loadDiscoveryMap } from '../features/discovery/map-discovery-service'

describe('public mobile transport', () => {
  beforeEach(() => { vi.stubEnv('EXPO_PUBLIC_WEB_APP_URL', 'https://cleanmymap.test/') })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  it('uses an anonymous GET and propagates cancellation', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal
    await expect(mobilePublicRequest('/api/actions?status=approved', signal)).resolves.toEqual({ status: 'ok' })
    expect(fetchMock).toHaveBeenCalledWith('https://cleanmymap.test/api/actions?status=approved',
      { method: 'GET', signal, credentials: 'omit', headers: { Accept: 'application/json' } })
  })
  it('does not treat a revoked public reference as valid or an external URL as an API path', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal
    await expect(mobilePublicRequest('/api/actions/a/public', signal)).rejects.toMatchObject({ status: 404 })
    await expect(mobilePublicRequest('https://example.test', signal)).rejects.toThrow('Chemin API')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('uses the existing public discovery endpoints and forwards the opaque event cursor', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url))
      const body = String(url).includes('/api/community/events')
        ? { status: 'ok', count: 0, items: [], hasMore: false, nextCursor: null }
        : String(url).includes('/api/partners/published-directory')
          ? { status: 'ok', count: 0, items: [] }
          : String(url).includes('/public')
            ? { reference: { id: 'action/a', shareKind: 'result', title: 'Parc', actionDate: '2026-11-30', locationLabel: 'Paris', organizerLabel: 'Collectif' } }
            : { status: 'ok', count: 0, partialSource: false, items: [] }
      return new Response(JSON.stringify(body), { status: 200 })
    }))
    const signal = new AbortController().signal
    await loadPublicFeed('future', signal)
    await loadPublicActionReference('action/a', signal)
    await loadPublicPartners(signal)
    await loadPublicEvents('past', 'opaque+/cursor==', signal)
    expect(calls.map(url => new URL(url).pathname)).toEqual([
      '/api/actions', '/api/actions/action%2Fa/public',
      '/api/partners/published-directory', '/api/community/events',
    ])
    expect(new URL(calls[3]).searchParams.get('cursor')).toBe('opaque+/cursor==')
    expect(new URL(calls[3]).searchParams.get('phase')).toBe('past')
  })
  it('sends explicit bounded map coordinates and limit to the public map endpoint', async () => {
    let url = ''
    vi.stubGlobal('fetch', vi.fn(async (value: string | URL | Request) => {
      url = String(value)
      return new Response(JSON.stringify({ status: 'ok', count: 0, items: [], partialSource: false, isTruncated: false }), { status: 200 })
    }))
    await loadDiscoveryMap({ south: 40, west: -5, north: 51, east: 9 }, new AbortController().signal)
    const query = new URL(url).searchParams
    expect(new URL(url).pathname).toBe('/api/actions/map')
    expect(query.get('south')).toBe('40')
    expect(query.get('west')).toBe('-5')
    expect(query.get('north')).toBe('51')
    expect(query.get('east')).toBe('9')
    expect(query.get('limit')).toBe('80')
  })
})
