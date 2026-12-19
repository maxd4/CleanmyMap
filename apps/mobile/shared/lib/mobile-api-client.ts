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

export async function mobileRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const origin = getMobileApiBaseUrl()
  if (!origin) throw new Error('URL du site web absente.')
  const token = await getClerkSupabaseAccessToken()
  if (!token) {
    const error = new Error('Session Clerk expirée ou indisponible.')
    ;(error as Error & { status?: number }).status = 401
    throw error
  }

  const response = await fetch(`${origin}${path}`, {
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
