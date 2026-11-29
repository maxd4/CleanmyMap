import { useCallback, useEffect, useRef, useState } from 'react'
import type { PublicEvent } from './public-discovery-contract'
import { loadPublicEvents } from './public-discovery-service'

type EventsState = {
  phase: 'upcoming' | 'past'; items: PublicEvent[]; nextCursor: string | null
  loading: boolean; error: string | null; loaded: boolean
}
function initial(phase: EventsState['phase']): EventsState {
  return { phase, items: [], nextCursor: null, loading: false, error: null, loaded: false }
}

export function usePublicEvents(phase: EventsState['phase'], active: boolean) {
  const [state, setState] = useState(() => initial(phase))
  const stateRef = useRef(state)
  const pending = useRef<AbortController | null>(null)
  const scope = useRef<{ phase: EventsState['phase']; active: boolean }>({ phase, active })
  scope.current = { phase, active }
  const commit = useCallback((next: EventsState) => { stateRef.current = next; setState(next) }, [])
  const request = useCallback(async (reset: boolean) => {
    if (!active || scope.current.phase !== phase || !scope.current.active) return
    if (!reset && pending.current) return
    const before = reset || stateRef.current.phase !== phase ? initial(phase) : stateRef.current
    if (!reset && !before.nextCursor) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    commit({ ...before, loading: true, error: null })
    try {
      const page = await loadPublicEvents(phase, before.nextCursor, controller.signal)
      if (controller.signal.aborted || pending.current !== controller || scope.current.phase !== phase || !scope.current.active) return
      const ids = new Set(before.items.map(item => item.id))
      if (page.items.some(item => ids.has(item.id)) || (page.nextCursor !== null && (page.nextCursor === before.nextCursor || page.items.length === 0))) {
        throw new Error('Les événements ont changé. Actualisez la liste.')
      }
      commit({ phase, items: [...before.items, ...page.items], nextCursor: page.nextCursor, loading: false, error: null, loaded: true })
    } catch (error) {
      if (!controller.signal.aborted && pending.current === controller && scope.current.phase === phase && scope.current.active) {
        commit({ ...before, loading: false, error: error instanceof Error ? error.message : 'Événements indisponibles.' })
      }
    } finally { if (pending.current === controller) pending.current = null }
  }, [active, phase, commit])
  useEffect(() => {
    if (active) void request(true)
    return () => { pending.current?.abort(); pending.current = null }
  }, [active, request])
  return { state: state.phase === phase ? state : initial(phase), refresh: () => request(true), loadMore: () => request(false) }
}
