import { useCallback, useEffect, useRef, useState } from 'react'

type ResourceState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }
type OwnedResource<T> = { key: string; state: ResourceState<T> }

/** Public read lifecycle. A result from an obsolete query is never rendered. */
export function usePublicResource<T>(key: string, enabled: boolean, load: (signal: AbortSignal) => Promise<T>) {
  const [resource, setResource] = useState<OwnedResource<T>>({ key, state: { status: 'loading' } })
  const pending = useRef<AbortController | null>(null)
  const reload = useCallback(async () => {
    if (!enabled) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setResource({ key, state: { status: 'loading' } })
    try {
      const data = await load(controller.signal)
      if (!controller.signal.aborted && pending.current === controller) setResource({ key, state: { status: 'ready', data } })
    } catch (error) {
      if (!controller.signal.aborted && pending.current === controller) {
        setResource({ key, state: { status: 'error', message: error instanceof Error ? error.message : 'Le service est indisponible.' } })
      }
    }
  }, [key, enabled, load])
  useEffect(() => {
    if (!enabled) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    load(controller.signal).then(data => {
      if (!controller.signal.aborted && pending.current === controller) setResource({ key, state: { status: 'ready', data } })
    }).catch(error => {
      if (!controller.signal.aborted && pending.current === controller) {
        setResource({ key, state: { status: 'error', message: error instanceof Error ? error.message : 'Le service est indisponible.' } })
      }
    })
    return () => { controller.abort(); if (pending.current === controller) pending.current = null }
  }, [key, enabled, load])
  const state: ResourceState<T> = resource.key === key ? resource.state : { status: 'loading' }
  return { state, reload }
}
