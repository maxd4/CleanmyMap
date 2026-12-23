import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callTestHandler, testProp } from './test-renderer-helpers'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const state = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  randomUUID: vi.fn(() => 'request-1'),
}))

function nativeComponent(name: string) {
  return function NativeComponent({ children, ...props }: { children?: React.ReactNode; [key: string]: unknown }) {
    return React.createElement(name, props, children)
  }
}

vi.mock('react-native', () => ({
  Text: nativeComponent('Text'),
  TouchableOpacity: nativeComponent('TouchableOpacity'),
  View: nativeComponent('View'),
}))
vi.mock('expo-crypto', () => ({ randomUUID: state.randomUUID }))
vi.mock('../features/actions/collection-distribution', () => ({
  loadMobileCollectionView: state.load,
  saveMobileCollectionDecision: state.save,
}))

import { MobileCollectionPartChoice } from '../features/actions/collection-part-choice'

const collectionView = {
  sourceRevision: 'a'.repeat(32),
  expectedRevision: 7,
  decision: 'collective' as const,
  organizationId: null,
  wasteKg: 4.5,
  butts: 18,
  wasteKind: 'quote_part' as const,
  buttsKind: 'individual' as const,
  options: [{ id: 'org-1', name: 'Structure locale' }],
}

function textContent(node: TestRenderer.ReactTestInstance): string {
  const collect = (value: unknown): string => {
    if (typeof value === 'string' || typeof value === 'number') return String(value)
    if (Array.isArray(value)) return value.map(collect).join('')
    if (value && typeof value === 'object' && 'props' in value) {
      return collect((value as { props: { children?: unknown } }).props.children)
    }
    return ''
  }
  return collect(node.children?.length ? node.children : node.props.children)
}

function findButton(renderer: TestRenderer.ReactTestRenderer, label: string) {
  return renderer.root.findAll(node => String(node.type) === 'TouchableOpacity')
    .find(node => textContent(node).includes(label))
}

async function settle() {
  await Promise.resolve()
  await Promise.resolve()
}

async function renderChoice() {
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => { renderer = TestRenderer.create(<MobileCollectionPartChoice actionId="action-1" />) })
  return renderer
}

async function loadChoice(renderer: TestRenderer.ReactTestRenderer) {
  await act(async () => {
    callTestHandler(findButton(renderer, 'Consulter ma part'), 'onPress')
    await settle()
  })
}

describe('mobile collection part choice runtime', () => {
  beforeEach(() => {
    state.load.mockReset().mockResolvedValue(collectionView)
    state.save.mockReset().mockResolvedValue({ ...collectionView, decision: 'personal' })
    state.randomUUID.mockReset().mockReturnValue('request-1')
  })

  it('distinguishes individual measures from quoted shares before a personal attribution', async () => {
    const renderer = await renderChoice()
    await loadChoice(renderer)

    expect(textContent(renderer.root)).toContain('Déchets 4.5 kg (quote-part estimée)')
    expect(textContent(renderer.root)).toContain('Mégots 18 (mesure individuelle)')

    await act(async () => { callTestHandler(findButton(renderer, 'Récupérer pour mon compte'), 'onPress') })
    await act(async () => { callTestHandler(findButton(renderer, 'Confirmer mon choix'), 'onPress'); await settle() })

    expect(state.save).toHaveBeenCalledWith('action-1', {
      requestId: 'request-1',
      sourceRevision: 'a'.repeat(32),
      expectedRevision: 7,
      decision: 'personal',
      organizationId: null,
    })
  })

  it('requires an explicit organization selection and sends its identifier', async () => {
    const renderer = await renderChoice()
    await loadChoice(renderer)
    await act(async () => { callTestHandler(findButton(renderer, 'Apporter à une structure'), 'onPress') })
    expect(findButton(renderer, 'Confirmer mon choix')).toBeUndefined()

    await act(async () => { callTestHandler(findButton(renderer, 'Structure locale'), 'onPress') })
    await act(async () => { callTestHandler(findButton(renderer, 'Confirmer mon choix'), 'onPress'); await settle() })

    expect(state.save).toHaveBeenCalledWith('action-1', expect.objectContaining({
      decision: 'organization', organizationId: 'org-1', sourceRevision: 'a'.repeat(32), expectedRevision: 7,
    }))
  })

  it('keeps absent measurements as NA and offers no organization choice when no options exist', async () => {
    state.load.mockResolvedValueOnce({
      ...collectionView, wasteKg: null, butts: null, wasteKind: null, buttsKind: null, options: [],
    })
    const renderer = await renderChoice()
    await loadChoice(renderer)

    expect(textContent(renderer.root)).toContain('Déchets NA (NA) · Mégots NA (NA)')
    await act(async () => { callTestHandler(findButton(renderer, 'Apporter à une structure'), 'onPress') })
    expect(findButton(renderer, 'Confirmer mon choix')).toBeUndefined()
    expect(state.save).not.toHaveBeenCalled()
  })

  it('retains the same idempotency key when an unconfirmed decision is retried', async () => {
    state.save.mockRejectedValueOnce(new Error('network unavailable')).mockResolvedValueOnce(collectionView)
    const renderer = await renderChoice()
    await loadChoice(renderer)
    await act(async () => { callTestHandler(findButton(renderer, 'Récupérer pour mon compte'), 'onPress') })

    await act(async () => { callTestHandler(findButton(renderer, 'Confirmer mon choix'), 'onPress'); await settle() })
    expect(textContent(renderer.root)).toContain('Choix non confirmé. Rechargez la participation si elle a changé.')
    const retry = findButton(renderer, 'Confirmer mon choix')
    expect(retry).toBeDefined()
    await act(async () => { callTestHandler(retry, 'onPress'); await settle() })

    expect(state.save).toHaveBeenCalledTimes(2)
    expect(state.save.mock.calls.map(([, command]) => command.requestId)).toEqual(['request-1', 'request-1'])
  })

  it('keeps unavailable metrics explicit and reports a failed load without inventing a choice', async () => {
    state.load.mockRejectedValueOnce(new Error('offline'))
    const renderer = await renderChoice()
    await loadChoice(renderer)

    const alert = renderer.root.findAll(node => testProp(node, 'accessibilityRole') === 'alert')
    expect(alert.map(textContent).join('')).toContain('Attribution indisponible.')
    expect(textContent(renderer.root)).toContain('Consulter ma part')
    expect(textContent(renderer.root)).not.toContain('Confirmer mon choix')
  })
})
