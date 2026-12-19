import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { commonNativeComponents } from './support/native-component'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const service = vi.hoisted(() => ({ load: vi.fn() }))
vi.mock('react-native', () => commonNativeComponents())
vi.mock('../features/tracking/completed-mission-track', () => ({ loadCompletedMissionTrack: service.load }))
vi.mock('../shared/ui/geometry-preview-map', () => ({ GeometryPreviewMap: () => React.createElement('Map') }))

import { CompletedMissionTrackPanel } from '../features/tracking/completed-mission-track-panel'
import { callTestHandler } from './test-renderer-helpers'

function buttons(renderer: TestRenderer.ReactTestRenderer) {
  return renderer.root.findAll(node => String(node.type) === 'TouchableOpacity')
}
function text(node: TestRenderer.ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('')
}

describe('completed mission track panel', () => {
  it('retries a failed load and ignores an obsolete owner response', async () => {
    let finishOld!: (value: { geometry: null; pointCount: number }) => void
    const old = new Promise<{ geometry: null; pointCount: number }>(resolve => { finishOld = resolve })
    service.load.mockReturnValueOnce(old).mockRejectedValueOnce(new Error('Tracé refusé'))
      .mockResolvedValueOnce({ geometry: null, pointCount: 4 })
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<CompletedMissionTrackPanel ownerId="owner-a" missionId="mission-a" />) })
    await act(async () => { callTestHandler(buttons(renderer)[0], 'onPress') })
    await act(async () => { renderer.update(<CompletedMissionTrackPanel ownerId="owner-b" missionId="mission-b" />) })
    expect(text(renderer.root)).toContain('Tracé refusé')
    await act(async () => { finishOld({ geometry: null, pointCount: 99 }); await old })
    expect(text(renderer.root)).not.toContain('99 point')
    await act(async () => { callTestHandler(buttons(renderer)[1], 'onPress') })
    expect(text(renderer.root)).toContain('4 point(s)')
    expect(service.load).toHaveBeenLastCalledWith('owner-b', 'mission-b')
    await act(async () => { renderer.unmount() })
  })
})
