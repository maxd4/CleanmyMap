import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  token: 'clerk-session-token' as string | null,
}))

vi.mock('../shared/lib/supabase', () => ({
  getClerkSupabaseAccessToken: vi.fn(async () => state.token),
}))

import { mobileRequest } from '../shared/lib/mobile-api-client'

describe('mobile HTTP boundary client', () => {
  beforeEach(() => {
    state.token = 'clerk-session-token'
    process.env.EXPO_PUBLIC_WEB_APP_URL = 'https://cleanmymap.test/'
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('sends the Clerk Bearer token and returns the server payload', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(mobileRequest<{ status: string }>('/api/mobile/account')).resolves.toEqual({ status: 'ok' })
    const request = fetchMock.mock.calls[0] as unknown as [string, RequestInit] | undefined
    expect(request?.[0]).toBe('https://cleanmymap.test/api/mobile/account')
    expect(request?.[1].headers).toEqual({
      Authorization: 'Bearer clerk-session-token',
      'Content-Type': 'application/json',
    })
  })

  it('preserves the Clerk token when callers supply authorization headers', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const attempts: HeadersInit[] = [
      new Headers({ Authorization: 'Bearer caller-token' }),
      [['authorization', 'Bearer caller-token']],
      { Authorization: 'Bearer caller-token', 'Idempotency-Key': 'request-1' },
    ]
    for (const headers of attempts) {
      await mobileRequest('/api/mobile/account', { headers })
    }
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>
    for (const [, request] of calls) {
      expect(new Headers(request.headers).get('authorization')).toBe('Bearer clerk-session-token')
    }
    expect(new Headers(calls[2][1].headers).get('idempotency-key')).toBe('request-1')
  })

  it('fails closed when the web origin is not configured', async () => {
    delete process.env.EXPO_PUBLIC_WEB_APP_URL

    await expect(mobileRequest('/api/mobile/account')).rejects.toThrow('URL du site web absente.')
  })

  it('merges Headers and tuple inputs without losing authentication or duplicating names', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await mobileRequest('/api/mobile/account', { headers: new Headers({ 'Content-Type': 'application/custom' }) })
    await mobileRequest('/api/mobile/account', { headers: [['Idempotency-Key', 'request-1']] })
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>
    expect(new Headers(calls[0][1].headers).get('authorization')).toBe('Bearer clerk-session-token')
    expect(new Headers(calls[0][1].headers).get('content-type')).toBe('application/custom')
    expect(new Headers(calls[1][1].headers).get('idempotency-key')).toBe('request-1')
    expect(new Headers(calls[1][1].headers).get('authorization')).toBe('Bearer clerk-session-token')
  })

  it('returns an explicit expired-session error before making a request', async () => {
    state.token = null
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(mobileRequest('/api/mobile/account')).rejects.toMatchObject({
      message: 'Session Clerk expirée ou indisponible.',
      status: 401,
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('preserves the server refusal and status for an authenticated request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })))

    await expect(mobileRequest('/api/account/active-profile', { method: 'POST' })).rejects.toMatchObject({ message: 'Forbidden', status: 403 })
  })

  it('uses the generic error when a refusal has no JSON payload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 500 })))

    await expect(mobileRequest('/api/mobile/account')).rejects.toMatchObject({ message: 'Compte indisponible.', status: 500 })
  })
})
