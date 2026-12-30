import type { Draft } from './action-create-types'
import { actionCountryPreparationData } from './action-create-territory'
import type { MobileActionDraftPayload } from './mobile-actions-service'

export function normalizeOrganizerAccounts(value: string): string[] {
  return splitTokens(value)
}

function splitTokens(value: string): string[] {
  return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))].slice(0, 20)
}

export function buildMobileActionDraftPayload(draft: Draft, clientRequestId: string): MobileActionDraftPayload {
  const volunteersExpected = Math.max(1, Number(draft.participants) || 1)
  const organizerAccounts = normalizeOrganizerAccounts(draft.coorganizers)
  const enteredOrganizerName = draft.organizerName.trim()
  return {
    clientRequestId,
    actionDate: draft.date,
    locationLabel: draft.location,
    latitude: draft.latitude ? Number(draft.latitude) : undefined,
    longitude: draft.longitude ? Number(draft.longitude) : undefined,
    associationName: draft.organizerType === 'spontaneous' ? 'Action spontanée' : draft.organizerName.trim(),
    organizerName: enteredOrganizerName || undefined,
    organizerType: draft.organizerType,
    organizerAccounts,
    participantAccounts: splitTokens(draft.invitees),
    groupJoinEnabled: true,
    actionPhase: 'pre_action',
    submissionMode: 'complete',
    eventStartTime: draft.start || null,
    eventEndTime: draft.end || null,
    routeTopology: draft.routeTopology,
    routeStyle: 'souple',
    departureLocationLabel: draft.departure || undefined,
    arrivalLocationLabel: draft.routeTopology === 'point_to_point' ? draft.arrival || undefined : undefined,
    wasteKg: 0,
    cigaretteButts: 0,
    volunteersCount: volunteersExpected,
    durationMinutes: Math.max(0, Number(draft.duration) || 0),
    wasteMeasurementMethod: 'manual',
    notes: draft.notes || undefined,
    preparationData: {
      actionTitle: draft.title,
      ...actionCountryPreparationData(draft.countryCode),
      shortDescription: draft.description,
      pointDeRendezVous: draft.meetingPoint || draft.location,
      meetingTime: draft.start || undefined,
      safetyInstructions: draft.safety,
      materialsProvided: draft.materials,
      recommendedMaterials: draft.recommendedMaterials,
      logisticsNotes: draft.logistics,
      accessibility: draft.accessibility,
      accessibilityStatus: draft.accessibility ? 'conditions_reported' : 'not_evaluated',
      participantMessage: 'Merci de respecter les consignes de sécurité sur place.',
      volunteersExpected,
      groupJoinEnabled: true,
      actionDate: draft.date,
      preparationChecklist: draft.checklist.split('\n').map((label, index) => ({ key: `mobile-${index + 1}`, label: label.trim(), checked: false })).filter((item) => item.label).slice(0, 12),
      formalitiesSupportNeeds: draft.formalitiesSupportNeeds,
      routeTopology: draft.routeTopology,
    },
  }
}
