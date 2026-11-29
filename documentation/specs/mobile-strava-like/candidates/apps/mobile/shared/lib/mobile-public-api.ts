import { getMobileApiBaseUrl } from './mobile-environment'

export class PublicApiError extends Error {
  readonly status: number
  constructor(status: number) {
    super(status === 404 ? 'Cette ressource n’est plus disponible.' : 'Le service est indisponible. Réessayez.')
    this.name = 'PublicApiError'
    this.status = status
  }
}

/** Dedicated read-only transport; never attaches a private Clerk session. */
export async function mobilePublicRequest(path: string, signal: AbortSignal): Promise<unknown> {
  const origin = getMobileApiBaseUrl()
  if (!origin) throw new Error('Adresse du service indisponible.')
  if (!path.startsWith('/api/') || path.includes('\\') || path.includes('#')) throw new Error('Chemin API public invalide.')
  const response = await fetch(origin + path, { method: 'GET', signal, credentials: 'omit', headers: { Accept: 'application/json' } })
  if (!response.ok) throw new PublicApiError(response.status)
  return await response.json() as unknown
}
