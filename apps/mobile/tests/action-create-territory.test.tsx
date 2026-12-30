import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { callTestHandler, enableTestRendererActEnvironment } from './test-renderer-helpers'
import { ActionCountryField, ACTION_COUNTRY_FIELD_LABEL } from '../features/actions/action-create-territory'
import { actionCountryPreparationData } from '../features/actions/action-create-territory'
import { buildMobileActionDraftPayload } from '../features/actions/action-create-payload'
import type { Draft } from '../features/actions/action-create-types'

vi.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}))

enableTestRendererActEnvironment()

const emptyDraft: Draft = {
  title: '', description: '', organizerName: '', organizerType: null, date: '', start: '', end: '', location: '',
  countryCode: '', latitude: '', longitude: '', meetingPoint: '', materials: '', recommendedMaterials: '',
  logistics: '', checklist: '', safety: '', accessibility: '', coorganizers: '', invitees: '', departure: '',
  arrival: '', routeTopology: 'loop', participants: '1', duration: '60', notes: '', formalitiesSupportNeeds: [],
}

describe('mobile action country entry', () => {
  it('keeps the explicit country field editable and uppercases input', async () => {
    const onChange = vi.fn<(value: string) => void>()
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => { renderer = TestRenderer.create(<ActionCountryField countryCode="be" onChange={onChange} />) })
    const input = renderer.root.findByProps({ accessibilityLabel: ACTION_COUNTRY_FIELD_LABEL })

    expect(input.props.value).toBe('be')
    await act(async () => { callTestHandler(input, 'onChangeText', 'ch') })
    expect(onChange).toHaveBeenCalledWith('CH')
  })

  it('normalizes the selected country into the action payload and omits an empty value', () => {
    const payload = buildMobileActionDraftPayload({ ...emptyDraft, countryCode: ' be ' }, 'request-1')

    expect(payload.preparationData.actionCountryCode).toBe('BE')
    expect(actionCountryPreparationData('  ')).toEqual({})
  })
})
