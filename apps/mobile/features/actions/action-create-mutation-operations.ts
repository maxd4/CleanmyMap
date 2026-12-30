import {
  createMobileAction,
  publishMobileAction,
  updateMobileAction,
  type MobileActionDraftPayload,
} from './mobile-actions-service'
import { getErrorStatus, getOrganizerSelectionError } from './action-create-errors'
import type { Draft } from './action-create-types'
import {
  captureSession,
  isCurrentSession,
  type PendingOrganizerOrigin,
  type SessionRef,
} from './action-create-persistence'

type MutationState = {
  sessionRef: SessionRef
  onSessionExpired: () => void
  setBusy: (busy: boolean) => void
  setError: (message: string | null) => void
  setMessage: (message: string | null) => void
}

function handleMutationError(value: unknown, state: MutationState) {
  if (getErrorStatus(value) === 401) state.onSessionExpired()
  else if (getErrorStatus(value) === 403) state.setError('Accès refusé pour cette action.')
  else state.setError(value instanceof Error ? value.message : 'La sauvegarde n’a pas abouti.')
}

function isActive(state: MutationState, session: ReturnType<typeof captureSession>) {
  return isCurrentSession(state.sessionRef, session)
}

export async function saveActionDraft({
  blocked,
  actionId,
  payload,
  pendingOrganizerOrigin,
  setActionId,
  sessionRef,
  onSessionExpired,
  setBusy,
  setError,
  setMessage,
}: MutationState & {
  blocked: boolean
  actionId: string | null
  payload: MobileActionDraftPayload
  pendingOrganizerOrigin: PendingOrganizerOrigin | null
  setActionId: React.Dispatch<React.SetStateAction<string | null>>
}) {
  const state = { sessionRef, onSessionExpired, setBusy, setError, setMessage }
  if (blocked) return
  const selectionError = getOrganizerSelectionError(payload, pendingOrganizerOrigin)
  if (selectionError) { state.setError(selectionError); return }
  const session = captureSession(state.sessionRef)
  if (!session) return
  state.setBusy(true); state.setError(null); state.setMessage(null)
  try {
    const result = actionId ? await updateMobileAction(actionId, payload) : await createMobileAction(payload)
    if (!isActive(state, session)) return
    if (!actionId && 'id' in result) setActionId(result.id)
    state.setMessage('Brouillon enregistré sur le serveur. Vous pouvez reprendre plus tard.')
  } catch (value) {
    if (isActive(state, session)) handleMutationError(value, state)
  } finally {
    if (isActive(state, session)) state.setBusy(false)
  }
}

export async function publishActionDraft({
  blocked,
  published,
  actionId,
  payload,
  pendingOrganizerOrigin,
  setActionId,
  setPublished,
  sessionRef,
  onSessionExpired,
  setBusy,
  setError,
  setMessage,
}: MutationState & {
  blocked: boolean
  published: boolean
  actionId: string | null
  payload: MobileActionDraftPayload
  pendingOrganizerOrigin: PendingOrganizerOrigin | null
  setActionId: React.Dispatch<React.SetStateAction<string | null>>
  setPublished: React.Dispatch<React.SetStateAction<boolean>>
}) {
  const state = { sessionRef, onSessionExpired, setBusy, setError, setMessage }
  if (blocked || published) return
  const selectionError = getOrganizerSelectionError(payload, pendingOrganizerOrigin)
  if (selectionError) { state.setError(selectionError); return }
  const session = captureSession(state.sessionRef)
  if (!session) return
  state.setBusy(true); state.setError(null); state.setMessage(null)
  try {
    const currentActionId = actionId ?? (await createMobileAction(payload)).id
    if (!isActive(state, session)) return
    if (!actionId) setActionId(currentActionId)
    if (actionId) await updateMobileAction(actionId, payload)
    if (!isActive(state, session)) return
    await publishMobileAction(currentActionId)
    if (!isActive(state, session)) return
    setPublished(true)
    state.setMessage('Publication confirmée par le serveur.')
  } catch (value) {
    if (isActive(state, session)) handleMutationError(value, state)
  } finally {
    if (isActive(state, session)) state.setBusy(false)
  }
}

export async function linkActionGps({
  draft,
  ownerId,
  actionId,
  onStartAction,
  sessionRef,
  onSessionExpired,
  setBusy,
  setError,
  setMessage,
}: MutationState & {
  draft: Draft
  ownerId: string | null
  actionId: string | null
  onStartAction: (actionId: string, label: string) => void | Promise<void>
}) {
  const state = { sessionRef, onSessionExpired, setBusy, setError, setMessage }
  if (!ownerId || !actionId) {
    state.setError('Enregistrez le brouillon avant de relier une activité GPS.')
    return
  }
  const session = captureSession(state.sessionRef)
  if (!session) return
  state.setBusy(true); state.setError(null)
  try {
    await onStartAction(actionId, draft.title || draft.location || 'Action mobile')
    if (isActive(state, session)) {
      state.setMessage('Suivi GPS démarré pour cette action. La même mission sera finalisée puis réconciliée.')
    }
  } catch (value) {
    if (isActive(state, session)) handleMutationError(value, state)
  } finally {
    if (isActive(state, session)) state.setBusy(false)
  }
}
