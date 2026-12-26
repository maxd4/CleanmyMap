import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { getClerkUserId, subscribeToClerkIdentityChanges } from '../../shared/lib/supabase'
import {
  loadMobileTerritorialLegendConsent,
  loadMobileTerritorialLegendOverview,
  updateMobileTerritorialLegendConsent,
  type MobileTerritorialLegendConsent,
  type MobileTerritorialLegendOverview,
} from './mobile-territorial-legends-service'

type TerritorialLegendsControllerProps = {
  ownerId: string | null
  shouldLoadOverview: boolean
  onSessionExpired: () => void
}

function isUnauthorized(value: unknown): boolean {
  return (value as { status?: number }).status === 401
}

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : 'Les Légendes territoriales sont indisponibles.'
}

function useCurrentLegendRequest(requestGeneration: React.MutableRefObject<number>) {
  return useCallback(async (expectedOwnerId: string, generation: number) => {
    if (requestGeneration.current !== generation) return false
    const currentOwnerId = await getClerkUserId()
    return requestGeneration.current === generation && currentOwnerId === expectedOwnerId
  }, [requestGeneration])
}

function syncLegendControllerScope(previous: { ownerId: string | null; shouldLoadOverview: boolean }, current: { ownerId: string | null; shouldLoadOverview: boolean }, apply: () => void) {
  if (previous.ownerId === current.ownerId && previous.shouldLoadOverview === current.shouldLoadOverview) return
  apply()
}

function useSetTerritorialLegendConsent({ ownerId, savingConsent, shouldLoadOverview, requestGeneration, isCurrentRequest, setConsent, setOverview, setError, setMessage, setSavingConsent, onSessionExpired }: {
  ownerId: string | null
  savingConsent: boolean
  shouldLoadOverview: boolean
  requestGeneration: MutableRefObject<number>
  isCurrentRequest: (ownerId: string, generation: number) => Promise<boolean>
  setConsent: Dispatch<SetStateAction<MobileTerritorialLegendConsent | null>>
  setOverview: Dispatch<SetStateAction<MobileTerritorialLegendOverview | null>>
  setError: Dispatch<SetStateAction<string | null>>
  setMessage: Dispatch<SetStateAction<string | null>>
  setSavingConsent: Dispatch<SetStateAction<boolean>>
  onSessionExpired: () => void
}) {
  return useCallback(async (enabled: boolean) => {
    if (!ownerId || savingConsent) return
    const generation = requestGeneration.current
    setSavingConsent(true)
    setError(null)
    setMessage(null)
    try {
      const nextConsent = await updateMobileTerritorialLegendConsent(enabled)
      if (!(await isCurrentRequest(ownerId, generation))) return
      setConsent(nextConsent)
      setMessage(enabled ? 'Consentement territorial activé.' : 'Consentement territorial révoqué.')
      if (shouldLoadOverview) {
        const nextOverview = await loadMobileTerritorialLegendOverview()
        if (await isCurrentRequest(ownerId, generation)) setOverview(nextOverview)
      }
    } catch (value) {
      if (!(await isCurrentRequest(ownerId, generation))) return
      if (isUnauthorized(value)) onSessionExpired()
      else setError(errorMessage(value))
    } finally {
      if (requestGeneration.current === generation) setSavingConsent(false)
    }
  }, [isCurrentRequest, onSessionExpired, ownerId, requestGeneration, savingConsent, setConsent, setError, setMessage, setOverview, setSavingConsent, shouldLoadOverview])
}

export function useTerritorialLegendsController({ ownerId, shouldLoadOverview, onSessionExpired }: TerritorialLegendsControllerProps) {
  const [overview, setOverview] = useState<MobileTerritorialLegendOverview | null>(null)
  const [consent, setConsent] = useState<MobileTerritorialLegendConsent | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(Boolean(ownerId && shouldLoadOverview))
  const [consentLoading, setConsentLoading] = useState(Boolean(ownerId))
  const [savingConsent, setSavingConsent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const requestGeneration = useRef(0)

  const isCurrentRequest = useCurrentLegendRequest(requestGeneration)

  const refresh = useCallback(async () => {
    if (!ownerId) return
    const generation = ++requestGeneration.current
    setError(null)
    setMessage(null)
    setConsentLoading(true)
    if (shouldLoadOverview) setOverviewLoading(true)
    try {
      const [nextConsent, nextOverview] = await Promise.all([
        loadMobileTerritorialLegendConsent(),
        shouldLoadOverview ? loadMobileTerritorialLegendOverview() : Promise.resolve(null),
      ])
      if (!(await isCurrentRequest(ownerId, generation))) return
      setConsent(nextConsent)
      if (nextOverview) setOverview(nextOverview)
    } catch (value) {
      if (!(await isCurrentRequest(ownerId, generation))) return
      if (isUnauthorized(value)) onSessionExpired()
      else setError(errorMessage(value))
    } finally {
      if (requestGeneration.current === generation) {
        setConsentLoading(false)
        setOverviewLoading(false)
      }
    }
  }, [isCurrentRequest, onSessionExpired, ownerId, shouldLoadOverview])

  const [previousScope, setPreviousScope] = useState({ ownerId, shouldLoadOverview })
  syncLegendControllerScope(previousScope, { ownerId, shouldLoadOverview }, () => {
    setPreviousScope({ ownerId, shouldLoadOverview })
    setOverview(null)
    setConsent(null)
    setError(null)
    setMessage(null)
    setOverviewLoading(Boolean(ownerId && shouldLoadOverview))
    setConsentLoading(Boolean(ownerId))
    setSavingConsent(false)
  })

  useEffect(() => {
    const generation = ++requestGeneration.current
    if (!ownerId) return
    const unsubscribe = subscribeToClerkIdentityChanges((nextOwnerId) => {
      if (nextOwnerId === ownerId) return
      requestGeneration.current += 1
      setOverview(null)
      setConsent(null)
      setMessage(null)
      setOverviewLoading(false)
      setConsentLoading(false)
      setSavingConsent(false)
      setError('Le compte Clerk a changé. Rechargez les données du compte courant.')
    })
    void (async () => {
      try {
        const [nextConsent, nextOverview] = await Promise.all([
          loadMobileTerritorialLegendConsent(),
          shouldLoadOverview ? loadMobileTerritorialLegendOverview() : Promise.resolve(null),
        ])
        if (!(await isCurrentRequest(ownerId, generation))) return
        setConsent(nextConsent)
        if (nextOverview) setOverview(nextOverview)
      } catch (value) {
        if (!(await isCurrentRequest(ownerId, generation))) return
        if (isUnauthorized(value)) onSessionExpired()
        else setError(errorMessage(value))
      } finally {
        if (requestGeneration.current === generation) {
          setConsentLoading(false)
          setOverviewLoading(false)
        }
      }
    })()
    return () => {
      requestGeneration.current += 1
      unsubscribe()
    }
  }, [isCurrentRequest, onSessionExpired, ownerId, shouldLoadOverview])

  const setTerritorialLegendConsent = useSetTerritorialLegendConsent({
    ownerId, savingConsent, shouldLoadOverview, requestGeneration, isCurrentRequest,
    setConsent, setOverview, setError, setMessage, setSavingConsent, onSessionExpired,
  })

  return {
    overview,
    consent,
    overviewLoading,
    consentLoading,
    savingConsent,
    error,
    message,
    refresh,
    setTerritorialLegendConsent,
  }
}

export type TerritorialLegendsController = ReturnType<typeof useTerritorialLegendsController>
