import { useCallback, useEffect, useRef, useState } from 'react'
import { INITIAL_DISCOVERY_REGION, regionToBounds, type MapRegion, type DiscoverySnapshot } from './map-discovery-contract'
import { loadDiscoveryMap } from './map-discovery-service'

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; snapshot: DiscoverySnapshot }

export function useMapDiscovery() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const request = useRef<AbortController | null>(null)
  const region = useRef<MapRegion>(INITIAL_DISCOVERY_REGION)
  const search = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const bounds = regionToBounds(region.current)
    if (!bounds) {
      setState({ status: 'error', message: 'Recentrez ou rapprochez la carte pour rechercher cette zone.' })
      return
    }
    setState({ status: 'loading' })
    try {
      const snapshot = await loadDiscoveryMap(bounds, controller.signal)
      if (!controller.signal.aborted && request.current === controller) setState({ status: 'ready', snapshot })
    } catch {
      if (!controller.signal.aborted && request.current === controller) {
        setState({ status: 'error', message: 'Impossible de charger cette zone. Réessayez.' })
      }
    }
  }, [])
  useEffect(() => {
    search().then(() => undefined, () => undefined)
    return () => { request.current?.abort(); request.current = null }
  }, [search])
  return { state, search, setRegion: (next: MapRegion) => { region.current = next } }
}
