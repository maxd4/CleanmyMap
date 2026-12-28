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
function repeatedPageId(before: readonly PublicEvent[], items: readonly PublicEvent[]): string | null {
  const existing = new Set(before.map(item => item.id))
  for (const item of items) if (existing.has(item.id)) return item.id
  return null
}
function applyEventPage(page: { items: PublicEvent[]; nextCursor: string | null }, before: EventsState,
  phase: EventsState['phase'], controller: AbortController, pending: AbortController | null,
  scope: { phase: EventsState['phase']; active: boolean }, commit: (next: EventsState) => void): void {
  if (controller.signal.aborted || pending !== controller || scope.phase !== phase || !scope.active) return
  const repeatsCursor = page.nextCursor !== null && page.nextCursor === before.nextCursor
  const emptyContinuation = page.nextCursor !== null && page.items.length === 0
  if (repeatedPageId(before.items, page.items) || repeatsCursor || emptyContinuation) {
    throw new Error('Les événements ont changé. Actualisez la liste.')
  }
  commit({ phase, items: [...before.items, ...page.items], nextCursor: page.nextCursor,
    loading: false, error: null, loaded: true })
}

export function usePublicEvents(phase: EventsState['phase'], active: boolean) {
  const [state, setState] = useState(() => initial(phase))
  const stateRef = useRef(state)
  const pending = useRef<AbortController | null>(null)
  const scope = useRef<{ phase: EventsState['phase']; active: boolean }>({ phase, active })
  useEffect(() => { scope.current = { phase, active } }, [phase, active])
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
      applyEventPage(page, before, phase, controller, pending.current, scope.current, commit)
    } catch (error) {
      if (!controller.signal.aborted && pending.current === controller
        && scope.current.phase === phase && scope.current.active) {
        commit({ ...before, loading: false, error: error instanceof Error ? error.message : 'Événements indisponibles.' })
      }
    } finally { if (pending.current === controller) pending.current = null }
  }, [active, phase, commit])
  useEffect(() => {
    if (active) request(true).then(() => undefined, () => undefined)
    return () => { pending.current?.abort(); pending.current = null }
  }, [active, request])
  return { state: state.phase === phase ? state : initial(phase), refresh: () => request(true), loadMore: () => request(false) }
}
