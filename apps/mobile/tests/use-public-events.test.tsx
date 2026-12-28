import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler } from './test-renderer-helpers'
import { nativeComponent } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type Event = {
  id: string
  title: string
  date: string
  location: string
  description: string | null
}
type Page = { items: Event[]; nextCursor: string | null }
const state = vi.hoisted(() => ({
  requests: [] as Array<{ phase: 'upcoming' | 'past'; cursor: string | null; signal: AbortSignal }>,
  load: vi.fn(async (phase: 'upcoming' | 'past', cursor: string | null, signal: AbortSignal): Promise<Page> => {
    state.requests.push({ phase, cursor, signal })
    return { items: [], nextCursor: null }
  }),
}))

vi.mock('react-native', () => ({ Text: nativeComponent('Text'), TouchableOpacity: nativeComponent('TouchableOpacity'), View: nativeComponent('View') }))
vi.mock('../features/discovery/public-discovery-service', () => ({ loadPublicEvents: state.load }))

function event(id: string): Event { return { id, title: id, date: '2027-01-01', location: 'Paris', description: null } }
function textContent(node: TestRenderer.ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : textContent(child)).join(' ')
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(accept => { resolve = accept })
  return { promise, resolve }
}
function EventsHarness({ phase }: { phase: 'upcoming' | 'past' }) {
  const { state: result, loadMore } = useEvents(phase)
  return <>
    <TextView>{result.error ?? `${result.phase}:${result.items.map(item => item.id).join(',')}:${result.loaded}`}</TextView>
    <TouchableView onPress={() => { loadMore().then(() => undefined, () => undefined) }} />
  </>
}
function useEvents(phase: 'upcoming' | 'past') { return usePublicEvents(phase, true) }
function TextView({ children }: { children: string }) { return React.createElement('TextView', null, children) }
function TouchableView({ onPress }: { onPress: () => void }) { return React.createElement('TouchableView', { onPress }) }
import { usePublicEvents } from '../features/discovery/use-public-events'

describe('public event pagination lifecycle', () => {
  beforeEach(() => {
    state.requests.length = 0
    state.load.mockReset().mockImplementation(async (phase, cursor, signal) => {
      state.requests.push({ phase, cursor, signal })
      return { items: [event('event-1')], nextCursor: 'cursor-1' }
    })
  })

  it('aborts and ignores an upcoming page that resolves after switching to past events', async () => {
    const pending: Array<{ phase: 'upcoming' | 'past'; cursor: string | null; signal: AbortSignal; resolve: (page: Page) => void }> = []
    state.load.mockImplementation((phase, cursor, signal) => new Promise(resolve => pending.push({ phase, cursor, signal, resolve })))
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(EventsHarness, { phase: 'upcoming' })); await Promise.resolve() })
    expect(pending.map(item => [item.phase, item.cursor])).toEqual([['upcoming', null]])
    await act(async () => { renderer.update(React.createElement(EventsHarness, { phase: 'past' })); await Promise.resolve() })
    expect(pending).toHaveLength(2)
    expect(pending[0]!.signal.aborted).toBe(true)
    expect(pending[1]!.signal.aborted).toBe(false)
    await act(async () => { pending[1]!.resolve({ items: [event('past-1')], nextCursor: null }); await Promise.resolve() })
    await act(async () => { pending[0]!.resolve({ items: [event('stale-upcoming')], nextCursor: null }); await Promise.resolve() })
    expect(renderer.root.findAll(node => node.children.includes('past:past-1:true'))).not.toHaveLength(0)
    expect(renderer.root.findAll(node => textContent(node).includes('stale-upcoming'))).toHaveLength(0)
    act(() => renderer.unmount())
  })

  it.each([
    { name: 'repeated cursor', nextCursor: 'cursor-1', items: [event('event-2')] },
    { name: 'empty page with cursor', nextCursor: 'cursor-2', items: [] },
    { name: 'duplicate event identifier', nextCursor: null, items: [event('event-1')] },
  ])('rejects a $name continuation', async ({ nextCursor, items }) => {
    state.load.mockReset()
      .mockResolvedValueOnce({ items: [event('event-1')], nextCursor: 'cursor-1' })
      .mockResolvedValueOnce({ items, nextCursor })
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(EventsHarness, { phase: 'upcoming' })); await new Promise(resolve => setTimeout(resolve, 0)) })
    await act(async () => { callTestHandler(renderer.root.findAll(node => String(node.type) === 'TouchableView')[0]!, 'onPress'); await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(state.load).toHaveBeenNthCalledWith(1, 'upcoming', null, expect.any(AbortSignal))
    expect(state.load).toHaveBeenNthCalledWith(2, 'upcoming', 'cursor-1', expect.any(AbortSignal))
    expect(renderer.root.findAll(node => node.children.includes('Les événements ont changé. Actualisez la liste.'))).not.toHaveLength(0)
    act(() => renderer.unmount())
  })

  it('keeps only one concurrent pagination request in flight', async () => {
    const next = deferred<Page>()
    state.load.mockReset().mockResolvedValueOnce({ items: [event('event-1')], nextCursor: 'cursor-1' }).mockReturnValueOnce(next.promise)
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(React.createElement(EventsHarness, { phase: 'upcoming' })); await new Promise(resolve => setTimeout(resolve, 0)) })
    const more = renderer.root.findAll(node => String(node.type) === 'TouchableView')[0]!
    await act(async () => { callTestHandler(more, 'onPress'); callTestHandler(more, 'onPress'); await Promise.resolve() })
    expect(state.load).toHaveBeenCalledTimes(2)
    await act(async () => { next.resolve({ items: [event('event-2')], nextCursor: null }); await Promise.resolve() })
    expect(renderer.root.findAll(node => node.children.includes('upcoming:event-1,event-2:true'))).not.toHaveLength(0)
    act(() => renderer.unmount())
  })
})
