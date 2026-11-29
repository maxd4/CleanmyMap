import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mobilePublicRequest } from '../shared/lib/mobile-public-api'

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
})
