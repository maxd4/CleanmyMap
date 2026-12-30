import { useAuth } from '@clerk/expo'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as Location from 'expo-location'
import { createLocalIdentifier } from '../../shared/lib/local-identifier'
import {
  loadMobileActionDay,
  loadMobileActionEditor,
  type MobileActionDraftPayload,
  type MobileActionDay,
  type MobileOrganizerType,
  SPONTANEOUS_PENDING_ORGANIZER_LABEL,
} from './mobile-actions-service'
import { getDayBriefingError, getErrorStatus } from './action-create-errors'
import { buildMobileActionDraftPayload, normalizeOrganizerAccounts } from './action-create-payload'
import { linkActionGps, publishActionDraft, saveActionDraft } from './action-create-mutation-operations'
import { type Draft, type MobileFormalitySupportNeed, type Section } from './action-create-types'
import {
  EMPTY,
  LEGACY_STORAGE_KEY,
  captureSession,
  invalidateSession,
  isCurrentSession,
  normalizeOrganizerName,
  normalizeOwnerId,
  ownerScopedStorageKey,
  parseStoredDraft,
  queueDraftWrite,
  serializeStoredDraft,
  type BriefingFeedback,
  type PendingOrganizerOrigin,
  type SessionIdentity,
  type SessionRef,
  type SessionToken,
} from './action-create-persistence'

export { MOBILE_FORMALITIES_SUPPORT_NEEDS } from './action-create-types'
export type { Draft, MobileFormalitySupportNeed, Section } from './action-create-types'

export const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: 'essentiel', label: 'Essentiel' },
  { id: 'terrain', label: 'Terrain' },
  { id: 'equipe', label: 'Équipe et logistique' },
  { id: 'verification', label: 'Vérifier et publier' },
]

function useActionCreatePersistence({
  draft,
  actionId,
  section,
  published,
  clientRequestId,
  pendingOrganizerOrigin,
  setPendingOrganizerOrigin,
  resetPendingOrganizerOrigin,
  setDraft,
  setActionId,
  setSection,
  setPublished,
  setClientRequestId,
  ownerId,
  sessionRef,
}: {
  draft: Draft
  actionId: string | null
  section: Section
  published: boolean
  clientRequestId: string
  pendingOrganizerOrigin: PendingOrganizerOrigin | null
  setPendingOrganizerOrigin: (origin: PendingOrganizerOrigin | null) => void
  resetPendingOrganizerOrigin: React.Dispatch<React.SetStateAction<PendingOrganizerOrigin | null>>
  setDraft: React.Dispatch<React.SetStateAction<Draft>>
  setActionId: React.Dispatch<React.SetStateAction<string | null>>
  setSection: React.Dispatch<React.SetStateAction<Section>>
  setPublished: React.Dispatch<React.SetStateAction<boolean>>
  setClientRequestId: React.Dispatch<React.SetStateAction<string>>
  ownerId: string | null
  sessionRef: SessionRef
}) {
  const [draftHydrated, setDraftHydrated] = useState(false)
  const [hydratedOwnerId, setHydratedOwnerId] = useState<string | null>(null)
  const [draftReadAttempt, setDraftReadAttempt] = useState(0)
  const [draftReadError, setDraftReadError] = useState(false)
  const [draftWriteError, setDraftWriteError] = useState(false)
  const [previousScope, setPreviousScope] = useState({ ownerId, draftReadAttempt })
  if (previousScope.ownerId !== ownerId || previousScope.draftReadAttempt !== draftReadAttempt) {
    setPreviousScope({ ownerId, draftReadAttempt })
    setDraftHydrated(false)
    setHydratedOwnerId(null)
    setDraftReadError(false)
    setDraftWriteError(false)
    setDraft(EMPTY)
    setActionId(null)
    setSection('essentiel')
    setPublished(false)
    setClientRequestId(createLocalIdentifier('action-create'))
    resetPendingOrganizerOrigin(null)
  }

  useEffect(() => {
    let active = true
    let readSucceeded = false
    const scopedKey = ownerScopedStorageKey(ownerId)

    if (!scopedKey) return () => { active = false }
    const sessionAtHydration = invalidateSession(sessionRef, ownerId as string)

    const restoreDraft = async () => {
      const isCurrentOwner = () => active && isCurrentSession(sessionRef, sessionAtHydration)
      try {
        const scopedValue = await AsyncStorage.getItem(scopedKey)
        let stored = parseStoredDraft(scopedValue, ownerId)
        if (!scopedValue) {
          // A legacy global draft is migratable only when it carries an exact
          // Clerk owner. An owner-less value is deliberately ignored.
          const legacy = parseStoredDraft(await AsyncStorage.getItem(LEGACY_STORAGE_KEY))
          if (legacy.ownerId === ownerId) stored = legacy
        }
        if (!isCurrentOwner()) return
        if (stored.draft) setDraft(stored.draft)
        if (stored.actionId) setActionId(stored.actionId)
        if (stored.section) setSection(stored.section)
        if (stored.published) setPublished(true)
        if (stored.clientRequestId) setClientRequestId(stored.clientRequestId)
        if (stored.pendingOrganizerOrigin) setPendingOrganizerOrigin(stored.pendingOrganizerOrigin)
        readSucceeded = true
        setHydratedOwnerId(ownerId)
      } catch {
        if (isCurrentOwner()) setDraftReadError(true)
      } finally {
        if (isCurrentOwner() && readSucceeded) setDraftHydrated(true)
      }
    }
    restoreDraft().catch(() => {
      if (active && isCurrentSession(sessionRef, sessionAtHydration)) setDraftReadError(true)
    })
    return () => { active = false }
  }, [draftReadAttempt, ownerId, sessionRef, setActionId, setClientRequestId, setDraft, setPendingOrganizerOrigin, setPublished, setSection])

  useEffect(() => {
    const scopedKey = ownerScopedStorageKey(ownerId)
    if (!draftHydrated || hydratedOwnerId !== ownerId || !scopedKey || !ownerId) return
    const sessionAtStart = captureSession(sessionRef)
    if (!sessionAtStart) return
    let active = true
    const storedValue = serializeStoredDraft(ownerId, { draft, actionId, section, published, clientRequestId, pendingOrganizerOrigin })
    queueDraftWrite(
      scopedKey,
      storedValue,
      () => active && isCurrentSession(sessionRef, sessionAtStart) && hydratedOwnerId === sessionAtStart.ownerId,
      (key, value) => AsyncStorage.setItem(key, value),
    ).then(() => {
      if (active && isCurrentSession(sessionRef, sessionAtStart)) setDraftWriteError(false)
    }, () => {
      if (active && isCurrentSession(sessionRef, sessionAtStart)) setDraftWriteError(true)
    })
    return () => { active = false }
  }, [actionId, clientRequestId, draft, draftHydrated, hydratedOwnerId, ownerId, pendingOrganizerOrigin, published, section, sessionRef])

  return { draftHydrated, hydratedOwnerId, draftReadError, draftWriteError, retryDraftRead: () => { setPendingOrganizerOrigin(null); setDraftReadAttempt((attempt) => attempt + 1) } }
}

function useActionDayBriefing(ownerId: string | null, actionId: string | null, sessionRef: SessionRef, onSessionExpired: () => void) {
  const [briefingBusy, setBriefingBusy] = useState(false)
  const [briefingFeedback, setBriefingFeedback] = useState<BriefingFeedback | null>(null)
  const [dayBriefing, setDayBriefing] = useState<MobileActionDay | null>(null)
  const briefingContextRef = useRef({ ownerId, actionId })
  const briefingGenerationRef = useRef(0)
  const [briefingGeneration, setBriefingGeneration] = useState(0)
  const [previousScope, setPreviousScope] = useState({ ownerId, actionId })
  if (previousScope.ownerId !== ownerId || previousScope.actionId !== actionId) {
    setPreviousScope({ ownerId, actionId })
    setDayBriefing(null)
    setBriefingBusy(false)
    setBriefingFeedback(null)
  }
  useLayoutEffect(() => {
    briefingContextRef.current = { ownerId, actionId }
    briefingGenerationRef.current += 1
  }, [actionId, ownerId])

  function canApply(session: SessionToken | null, expectedActionId: string, generation: number): boolean {
    return isCurrentSession(sessionRef, session)
      && briefingContextRef.current.ownerId === session?.ownerId
      && briefingContextRef.current.actionId === expectedActionId
      && briefingGenerationRef.current === generation
  }

  async function loadDayBriefing() {
    if (!ownerId || !actionId) return
    const session = captureSession(sessionRef)
    if (!session) return
    const requestedActionId = actionId
    const generation = briefingGenerationRef.current + 1
    briefingGenerationRef.current = generation
    setBriefingGeneration(generation)
    setBriefingFeedback(null)
    setBriefingBusy(true)
    try {
      const result = await loadMobileActionDay(requestedActionId)
      if (canApply(session, requestedActionId, generation)) {
        setDayBriefing(result)
        setBriefingFeedback({ ownerId: session.ownerId, actionId: requestedActionId, generation, message: 'Les informations Préparer / Jour J ont été chargées depuis le serveur.', error: null })
      }
    } catch (value) {
      if (canApply(session, requestedActionId, generation)) {
        setDayBriefing(null)
        const message = getDayBriefingError(value, onSessionExpired)
        if (message) setBriefingFeedback({ ownerId: session.ownerId, actionId: requestedActionId, generation, message: null, error: message })
      }
    } finally {
      if (isCurrentSession(sessionRef, session) && briefingGenerationRef.current === generation) setBriefingBusy(false)
    }
  }

  const currentFeedback = briefingFeedback
    && briefingFeedback.ownerId === ownerId
    && briefingFeedback.actionId === actionId
    && briefingFeedback.generation === briefingGeneration ? briefingFeedback : null
  return { briefingBusy, dayBriefing, briefingMessage: currentFeedback?.message ?? null, briefingError: currentFeedback?.error ?? null, loadDayBriefing }
}

function useActionCreateMutations({
  draft,
  actionId,
  published,
  payload,
  pendingOrganizerOrigin,
  draftHydrated,
  draftReadError,
  ownerId,
  onSessionExpired,
  onStartAction,
  setActionId,
  setPublished,
  sessionRef,
}: {
  draft: Draft
  actionId: string | null
  published: boolean
  payload: MobileActionDraftPayload
  pendingOrganizerOrigin: PendingOrganizerOrigin | null
  draftHydrated: boolean
  draftReadError: boolean
  ownerId: string | null
  onSessionExpired: () => void
  onStartAction: (actionId: string, label: string) => void | Promise<void>
  setActionId: React.Dispatch<React.SetStateAction<string | null>>
  setPublished: React.Dispatch<React.SetStateAction<boolean>>
  sessionRef: SessionRef
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const briefing = useActionDayBriefing(ownerId, actionId, sessionRef, onSessionExpired)
  const [previousScope, setPreviousScope] = useState({ ownerId, actionId })
  if (previousScope.ownerId !== ownerId || previousScope.actionId !== actionId) {
    setPreviousScope({ ownerId, actionId })
    if (previousScope.ownerId !== ownerId) {
      setBusy(false)
      setMessage(null)
      setError(null)
    }
  }
  const mutationsBlocked = !ownerId || !draftHydrated || draftReadError || busy || briefing.briefingBusy

  const mutationState = { sessionRef, onSessionExpired, setBusy, setError, setMessage }
  const saveDraft = () => saveActionDraft({
    blocked: mutationsBlocked,
    actionId,
    payload,
    pendingOrganizerOrigin,
    setActionId,
    ...mutationState,
  })
  const publish = () => publishActionDraft({
    blocked: mutationsBlocked,
    published,
    actionId,
    payload,
    pendingOrganizerOrigin,
    setActionId,
    setPublished,
    ...mutationState,
  })
  const linkGps = () => linkActionGps({ draft, ownerId, actionId, onStartAction, ...mutationState })

  return {
    busy: busy || briefing.briefingBusy,
    message,
    error,
    briefingMessage: briefing.briefingMessage,
    briefingError: briefing.briefingError,
    dayBriefing: briefing.dayBriefing,
    setError,
    setMessage,
    mutationsBlocked,
    saveDraft,
    publish,
    linkGps,
    loadDayBriefing: briefing.loadDayBriefing,
  }
}

type ActionCreateControllerProps = { onSessionExpired: () => void; onStartAction: (actionId: string, label: string) => void | Promise<void> }

export function useActionCreateController({ onSessionExpired, onStartAction }: ActionCreateControllerProps) {
  const { isLoaded, isSignedIn, userId } = useAuth()
  const ownerId = isLoaded && isSignedIn ? normalizeOwnerId(userId) : null
  const sessionRef = useRef<SessionIdentity>({ ownerId, generation: 0 })
  useLayoutEffect(() => {
    if (sessionRef.current.ownerId !== ownerId) {
      sessionRef.current = { ownerId, generation: sessionRef.current.generation + 1 }
    }
  }, [ownerId])
  const [section, setSection] = useState<Section>('essentiel')
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [clientRequestId, setClientRequestId] = useState(() => createLocalIdentifier('action-create'))
  const [actionId, setActionId] = useState<string | null>(null)
  const [published, setPublished] = useState(false)
  const autoPendingOrganizerRef = useRef(false)
  const [pendingOrganizerOrigin, setPendingOrganizerOriginState] = useState<PendingOrganizerOrigin | null>(null)
  const setPendingOrganizerOrigin = useCallback((origin: PendingOrganizerOrigin | null) => {
    autoPendingOrganizerRef.current = origin === 'automatic'
    setPendingOrganizerOriginState(origin)
  }, [])
  useLayoutEffect(() => {
    autoPendingOrganizerRef.current = false
  }, [ownerId])
  const persistence = useActionCreatePersistence({ draft, actionId, section, published, clientRequestId, pendingOrganizerOrigin, setPendingOrganizerOrigin, resetPendingOrganizerOrigin: setPendingOrganizerOriginState, setDraft, setActionId, setSection, setPublished, setClientRequestId, ownerId, sessionRef })
  const ownerHydrated = Boolean(ownerId && persistence.draftHydrated && persistence.hydratedOwnerId === ownerId)
  const ownerSessionRef = useRef({ ownerId: null as string | null, hydrated: false })
  useLayoutEffect(() => {
    ownerSessionRef.current = { ownerId, hydrated: ownerHydrated }
  }, [ownerId, ownerHydrated])
  const visibleDraft = ownerHydrated ? draft : EMPTY
  const visibleActionId = ownerHydrated ? actionId : null
  const visiblePublished = ownerHydrated ? published : false
  const visibleSection = ownerHydrated ? section : 'essentiel'
  const visibleClientRequestId = ownerHydrated ? clientRequestId : ''
  const payload = useMemo(() => buildMobileActionDraftPayload(visibleDraft, visibleClientRequestId), [visibleClientRequestId, visibleDraft])
  const mutations = useActionCreateMutations({ draft: visibleDraft, actionId: visibleActionId, published: visiblePublished, payload, pendingOrganizerOrigin: ownerHydrated ? pendingOrganizerOrigin : null, draftHydrated: ownerHydrated, draftReadError: persistence.draftReadError, ownerId, onSessionExpired, onStartAction, setActionId, setPublished, sessionRef })

  useEffect(() => {
    if (!visibleActionId || !ownerId) return
    let active = true
    const sessionAtStart = captureSession(sessionRef)
    loadMobileActionEditor(visibleActionId).catch((value) => {
      if (active && isCurrentSession(sessionRef, sessionAtStart) && getErrorStatus(value) === 401) onSessionExpired()
    })
    return () => { active = false }
  }, [onSessionExpired, ownerId, visibleActionId])

  async function getCurrentPosition() {
    const sessionAtStart = captureSession(sessionRef)
    const isCurrentOwnerHydrated = () => isCurrentSession(sessionRef, sessionAtStart)
      && ownerSessionRef.current.ownerId === sessionAtStart?.ownerId
      && ownerSessionRef.current.hydrated
    if (!isCurrentOwnerHydrated()) return
    const permission = await Location.requestForegroundPermissionsAsync()
    if (!isCurrentOwnerHydrated()) return
    if (permission.status !== 'granted') { mutations.setError('La permission de localisation est nécessaire pour utiliser la position actuelle.'); return }
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
    if (!isCurrentOwnerHydrated()) return
    setDraft((current) => {
      if (!isCurrentOwnerHydrated()) return current
      return { ...current, latitude: position.coords.latitude.toFixed(6), longitude: position.coords.longitude.toFixed(6) }
    })
    mutations.setMessage('Position actuelle ajoutée. Vérifiez-la avant de sauvegarder.')
  }

  const update = (key: keyof Draft, value: string) => {
    if (!ownerHydrated) return
    setDraft((current) => {
      if (key === 'organizerName') {
        setPendingOrganizerOrigin(value.trim() === SPONTANEOUS_PENDING_ORGANIZER_LABEL ? 'explicit' : null)
        return { ...current, [key]: value }
      }
      if (key === 'coorganizers') {
        const hasOrganizerAccounts = normalizeOrganizerAccounts(value).length > 0
        const clearImplicitPending = current.organizerType === 'spontaneous'
          && !hasOrganizerAccounts
          && autoPendingOrganizerRef.current
          && current.organizerName.trim() === SPONTANEOUS_PENDING_ORGANIZER_LABEL
        if (clearImplicitPending) {
          setPendingOrganizerOrigin(null)
          return { ...current, coorganizers: value, organizerName: '' }
        }
      }
      return { ...current, [key]: value }
    })
  }
  const updateOrganizerType = (organizerType: MobileOrganizerType) => {
    if (ownerHydrated) {
      setDraft((current) => {
        if (current.organizerType === organizerType) return current
        const hasOrganizerAccounts = normalizeOrganizerAccounts(current.coorganizers).length > 0
        setPendingOrganizerOrigin(organizerType === 'spontaneous' && hasOrganizerAccounts ? 'automatic' : null)
        return {
          ...current,
          organizerType,
          organizerName: normalizeOrganizerName(organizerType, '', current.coorganizers),
        }
      })
    }
  }
  const toggleFormalitiesSupportNeed = (need: MobileFormalitySupportNeed) => {
    if (!ownerHydrated) return
    setDraft(current => ({
      ...current,
      formalitiesSupportNeeds: current.formalitiesSupportNeeds.includes(need)
        ? current.formalitiesSupportNeeds.filter(item => item !== need)
        : [...current.formalitiesSupportNeeds, need],
    }))
  }
  return { section: visibleSection, setSection, draft: visibleDraft, update, updateOrganizerType, toggleFormalitiesSupportNeed, actionId: visibleActionId, published: visiblePublished, sectionIndex: SECTIONS.findIndex((item) => item.id === visibleSection), getCurrentPosition, ...persistence, ...mutations, setActionId, setPublished }
}
