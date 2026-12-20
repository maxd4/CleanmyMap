import { fetch as expoFetch } from 'expo/fetch'
import { getClerkSupabaseAccessToken } from './supabase'
import { getMobileApiBaseUrl } from './mobile-environment'

export function mobileRequestHeaders(token: string, supplied?: HeadersInit): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
  new Headers(supplied).forEach((value, key) => {
    // The session owns Authorization; caller-supplied values are ignored.
    if (key === 'authorization') return
    const existing = Object.keys(headers).find((name) => name.toLowerCase() === key)
    headers[existing ?? key] = value
  })
  return headers
}

function isLocalDevelopmentHost(host: string): boolean {
  if (host === 'localhost' || host === '[::1]' || host === '10.0.2.2') return true
  const parts = host.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false
  const [a, b] = parts.map(Number)
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

/** Resolve only API paths against the configured, explicitly trusted origin. */
function mobileApiDestination(path: string): string {
  const base = getMobileApiBaseUrl()
  if (!base) throw new Error('URL du site web absente.')
  // Exclude credentials, paths, query strings and parser-dependent authorities.
  if (!/^https?:\/\/(?:[a-z0-9.-]+|\[::1\])(?::\d+)?$/i.test(base)) {
    throw new Error('URL du site web invalide.')
  }
  let url: URL
  try { url = new URL(base) } catch { throw new Error('URL du site web invalide.') }
  if (url.hostname !== base.match(/^https?:\/\/(\[[^\]]+\]|[^:]+)(?::\d+)?$/i)?.[1].toLowerCase() ||
      (url.hostname !== '[::1]' && !url.hostname.split('.').every((label) =>
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)))) {
    throw new Error('URL du site web invalide.')
  }
  const development = typeof __DEV__ !== 'undefined' && __DEV__
  if (url.protocol !== 'https:' && !(development && isLocalDevelopmentHost(url.hostname))) {
    throw new Error('URL du site web invalide.')
  }
  if (!path.startsWith('/api/') || /[\\\u0000-\u0020\u007f#]/.test(path)) {
    throw new Error('Chemin API mobile invalide.')
  }
  const pathname = path.split('?', 1)[0]
  if (!/^\/api\/[^/]+(?:\/[^/]+)*\/?$/.test(pathname) ||
      /%(?![\da-f]{2})/i.test(path) || /%(?:5c|25|3f|23|0[0-9a-f]|1[0-9a-f]|7f)/i.test(pathname) ||
      pathname.split('/').some((segment) => {
        const decoded = segment.replace(/%2e/gi, '.').replace(/%2f/gi, '/')
        return decoded.startsWith('/') || decoded.endsWith('/') || decoded.includes('//') ||
          decoded.split('/').some((part) => part === '.' || part === '..')
      })) {
    throw new Error('Chemin API mobile invalide.')
  }
  const destination = new URL(path, url.origin)
  if (destination.origin !== url.origin || !destination.pathname.startsWith('/api/')) {
    throw new Error('Chemin API mobile invalide.')
  }
  return destination.toString()
}

/** Use Expo's native fetch so redirect:error is enforced on Android and iOS. */
export function authenticatedMobileFetch(path: string, token: string, init: RequestInit = {}) {
  const destination = mobileApiDestination(path)
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  new Headers(init.headers).forEach((value, key) => {
    if (key === 'authorization') return
    if (key === 'host' || key === 'proxy-authorization' || key === ':authority') {
      throw new Error('En-tête HTTP mobile interdit.')
    }
    headers[key === 'content-type' ? 'Content-Type' : key === 'idempotency-key' ? 'Idempotency-Key' : key] = value
  })
  return expoFetch(destination, { ...init, headers, redirect: 'error' })
}

export async function mobileRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  mobileApiDestination(path)
  const token = await getClerkSupabaseAccessToken()
  if (!token) {
    const error = new Error('Session Clerk expirée ou indisponible.')
    ;(error as Error & { status?: number }).status = 401
    throw error
  }

  const response = await authenticatedMobileFetch(path, token, {
    ...init,
    headers: mobileRequestHeaders(token, init.headers),
  })
  const payload = await response.json().catch(() => null) as (T & { error?: string }) | null
  if (!response.ok) {
    const error = new Error(payload && typeof payload.error === 'string' ? payload.error : 'Compte indisponible.')
    ;(error as Error & { status?: number }).status = response.status
    throw error
  }
  return payload as T
}
