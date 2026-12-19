import { useCallback, useEffect, useRef } from 'react'

export const PENDING_GPS_POINT_POLL_INTERVAL_MS = 5_000

type PendingGpsPointPollerOptions = {
  readCount: () => Promise<number>
  onCount: (count: number, ownerId?: string | null) => void
  getOwnerId?: () => string | null
  intervalMs?: number
}

export type PendingGpsPointPoller = {
  start: () => void
  stop: () => void
  setReadCount: (readCount: () => Promise<number>) => boolean
  refresh: () => Promise<void>
  dispose: () => void
  isRunning: () => boolean
}

export function createPendingGpsPointPoller({
  readCount,
  onCount,
  getOwnerId,
  intervalMs = PENDING_GPS_POINT_POLL_INTERVAL_MS,
}: PendingGpsPointPollerOptions): PendingGpsPointPoller {
  let interval: ReturnType<typeof setInterval> | null = null
  let generation = 0
  let running = false
  let disposed = false
  let currentReadCount = readCount

  function clearIntervalIfNeeded() {
    if (interval) clearInterval(interval)
    interval = null
  }

  async function refresh(): Promise<void> {
    if (disposed) return

    const requestGeneration = ++generation
    const requestOwnerId = getOwnerId?.() ?? null
    try {
      const count = await currentReadCount()
      if (disposed || requestGeneration !== generation) return
      if (getOwnerId) onCount(count, requestOwnerId)
      else onCount(count)
    } catch {
      // The storage reader already fails closed. A rejected custom reader must
      // not create an unhandled rejection or disturb the active GPS session.
    }
  }

  function start() {
    if (disposed || running) return

    running = true
    void refresh().catch(() => undefined)
    interval = setInterval(() => void refresh().catch(() => undefined), intervalMs)
  }

  function stop() {
    running = false
    generation += 1
    clearIntervalIfNeeded()
  }

  function setReadCount(nextReadCount: () => Promise<number>): boolean {
    if (disposed || currentReadCount === nextReadCount) return false

    currentReadCount = nextReadCount
    generation += 1
    onCount(0)
    return true
  }

  function dispose() {
    stop()
    disposed = true
    generation += 1
  }

  return {
    start,
    stop,
    setReadCount,
    refresh,
    dispose,
    isRunning: () => running,
  }
}

export function usePendingGpsPointCountPolling({
  isVisible,
  readCount,
  onCount,
  getOwnerId,
}: {
  isVisible: boolean
  readCount: () => Promise<number>
  onCount: (count: number, ownerId?: string | null) => void
  getOwnerId?: () => string | null
}): () => Promise<void> {
  const pollerRef = useRef<PendingGpsPointPoller | null>(null)

  if (pollerRef.current === null) {
    pollerRef.current = createPendingGpsPointPoller({
      readCount,
      onCount,
      getOwnerId,
    })
  }

  const refresh = useCallback(async () => {
    await pollerRef.current?.refresh()
  }, [])

  useEffect(() => {
    const poller = pollerRef.current
    if (!poller) return
    const readCountChanged = poller.setReadCount(readCount)
    if (isVisible) {
      poller.start()
      if (readCountChanged) void poller.refresh().catch(() => undefined)
    } else {
      poller.stop()
    }
  }, [isVisible, readCount])

  useEffect(() => () => pollerRef.current?.dispose(), [])

  return refresh
}
