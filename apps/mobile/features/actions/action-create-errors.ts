import type { MobileActionDraftPayload } from './mobile-actions-service'
import { SPONTANEOUS_PENDING_ORGANIZER_LABEL } from './mobile-actions-service'
import type { PendingOrganizerOrigin } from './action-create-persistence'

export function getOrganizerSelectionError(
  payload: MobileActionDraftPayload,
  pendingOrganizerOrigin: PendingOrganizerOrigin | null,
): string | null {
  if (payload.organizerType !== 'spontaneous') return null
  const hasOrganizerAccount = (payload.organizerAccounts?.length ?? 0) > 0
  const hasPendingOrganizer = payload.organizerName?.trim() === SPONTANEOUS_PENDING_ORGANIZER_LABEL
  if (hasOrganizerAccount && payload.organizerName?.trim() && !hasPendingOrganizer) {
    return 'Un nom libre ne rattache pas un compte organisateur. Sélectionnez le compte identifié sans nom libre.'
  }
  if (!hasOrganizerAccount && hasPendingOrganizer && pendingOrganizerOrigin !== 'explicit') {
    return 'Resélectionnez explicitement « Organisateur en attente de compte » pour confirmer ce choix.'
  }
  if (!hasOrganizerAccount && !hasPendingOrganizer) {
    return 'Pour une action spontanée, sélectionnez un compte organisateur ou « Organisateur en attente de compte ».'
  }
  return null
}

export function getDayBriefingError(value: unknown, onSessionExpired: () => void): string | null {
  const status = getErrorStatus(value)
  if (status === 401) {
    onSessionExpired()
    return null
  }
  if (status === 403) return 'Accès refusé pour cette action.'
  return value instanceof Error ? value.message : 'Les informations Préparer / Jour J n’ont pas pu être chargées.'
}

export function getErrorStatus(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null || !('status' in value)) return undefined
  const status: unknown = Reflect.get(value, 'status')
  return typeof status === 'number' ? status : undefined
}
