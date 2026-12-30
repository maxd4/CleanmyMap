import { mobileRequest } from '../../shared/lib/mobile-api-client'
import type { MobileOrganizerType } from './mobile-organizer-contract'

export {
  isMobileOrganizerType,
  MOBILE_ORGANIZER_TYPE_OPTIONS,
  SPONTANEOUS_PENDING_ORGANIZER_LABEL,
  type MobileOrganizerType,
} from './mobile-organizer-contract'

export type MobileActionItem = {
  id: string
  created_at: string
  action_date: string
  location_label: string
  actionTitle?: string | null
  volunteers_count: number
  duration_minutes: number
  status: string
  actionPhase?: string
  participantsCount?: number
  joined?: boolean
  awaitingApproval?: boolean
  joinedAt?: string | null
  participationStatus?: string | null
  participationSource?: string | null
  practicalInfo?: Record<string, unknown> | null
  contract?: {
    metadata?: { actionPhase?: string | null; preparationData?: Record<string, unknown> | null }
    dates?: { eventStartTime?: string | null }
  }
}

export type MobileInvitation = {
  registration_id: string
  action_id: string
  action_title?: string | null
  action_date?: string | null
  location_label?: string | null
}

export type MobileActionReviewItem = {
  id: string
  actionId: string
  displayName: string
  handle: string | null
  joinedAt: string
  participationStatus: string
  participationSource: string
}

type MobileFieldRoleOption = { code: string; label: string; description: string }
type MobileFieldRoleAssignment = { id: string; action_id: string; user_id: string; role_code: string; assignment_status: 'active' | 'revoked' }
type MobileFieldRoleParticipant = { userId: string; displayName: string; handle: string | null; registrationStatus: string }
export type MobileFieldRoleState = {
  status: string
  actionId: string
  canManage: boolean
  roleOptions: MobileFieldRoleOption[]
  assignments: MobileFieldRoleAssignment[]
  confirmedParticipants: MobileFieldRoleParticipant[]
  organizers: Array<{ userId: string; displayName: string; handle: string | null; isPrimary: boolean }>
  pendingTransfer: { id: string; successor_user_id: string; status: string } | null
  transferProposals: Array<{ id: string; action_id: string; current_primary_user_id: string; successor_user_id: string; status: string; expires_at: string; decided_at: string | null; decision_reason: string | null }>
  canProposeTransfer?: boolean
  canRejectTransfer?: boolean
  currentUserId?: string
}

type MobileActionsPayload = {
  future: MobileActionItem[]
  past: MobileActionItem[]
  history: MobileActionItem[]
  invitations: MobileInvitation[]
}

export type MobileActionEditor = MobileActionItem & {
  id: string
  revision?: string
  finalizationEligible?: boolean
  createdAt?: string
  publishedAt?: string | null
  actionPhase?: string
  preparationData?: Record<string, unknown> | null
  organizerType?: MobileOrganizerType | null
  organizerName?: string | null
  groupJoinEnabled?: boolean
  eventStartTime?: string | null
  eventEndTime?: string | null
  latitude?: number | null
  longitude?: number | null
  notes?: string | null
}

export type MobileActionDay = {
  status: string
  actionId: string
  access: string
  action: {
    title?: string | null
    actionDate?: string | null
    locationLabel?: string | null
    meetingPoint?: string | null
    meetingTime?: string | null
    organizerLabel?: string | null
    participantMessage?: string | null
    safetyInstructions?: string | null
    recommendedMaterials?: string | null
    materialsProvided?: string | null
    accessibility?: string | null
    accessibilityStatus?: string | null
    route?: { topology?: string | null; departureLabel?: string | null; arrivalLabel?: string | null }
  }
}

export type MobileActionDraftPayload = {
  /** Stable per-draft key used by the server to make POST retries idempotent. */
  clientRequestId?: string
  actionDate: string
  locationLabel: string
  latitude?: number
  longitude?: number
  associationName: string
  organizerType: MobileOrganizerType | null
  organizerName?: string
  organizerAccounts?: string[]
  participantAccounts?: string[]
  groupJoinEnabled: boolean
  actionPhase: 'pre_action' | 'post_action_draft'
  submissionMode: 'complete'
  eventStartTime?: string | null
  eventEndTime?: string | null
  routeTopology: 'loop' | 'point_to_point'
  routeStyle: 'direct' | 'souple'
  departureLocationLabel?: string
  arrivalLocationLabel?: string
  wasteKg: number
  cigaretteButts: number
  volunteersCount: number
  durationMinutes: number
  wasteMeasurementMethod: 'manual' | 'estimated' | 'weighed' | null
  notes?: string
  preparationData: Record<string, unknown>
}

export type MobileSignalement = {
  id: string
  created_at: string
  observed_at: string | null
  label: string
  spot_type: 'spot' | 'clean_place'
  latitude: number | null
  longitude: number | null
  geometry_kind: 'point' | 'polygon' | null
  geometry_geojson: string | null
  geometry_confidence: number | null
  geometry_source: 'manual' | 'reference' | null
  status: 'new' | 'validated' | 'cleaned'
  notes: string | null
}

export async function loadMobileActions(params?: { view: 'all' | 'future' | 'past'; query?: string }) {
  const view = params?.view ?? 'all'
  const search = params?.query
  const query = new URLSearchParams({ view, limit: '24', historyLimit: '200' })
  if (search?.trim()) query.set('q', search.trim())
  return mobileRequest<MobileActionsPayload>(`/api/mobile/actions?${query.toString()}`)
}

export async function loadMobileActionDetail(actionId: string) {
  return mobileRequest<{ action: MobileActionItem; participation: MobileActionItem | null; canJoin: boolean; canClaim: boolean }>(
    `/api/mobile/actions/${encodeURIComponent(actionId)}`,
  )
}

export async function requestFutureAction(actionId: string) {
  return mobileRequest<{ participationStatus: string; joinedAt: string; participantsCount: number }>('/api/mobile/actions', {
    method: 'POST',
    body: JSON.stringify({ actionId, intent: 'join' }),
  })
}

export async function claimPastAction(actionId: string) {
  return mobileRequest<{ participationStatus: string; joinedAt: string }>(`/api/mobile/actions/${encodeURIComponent(actionId)}`, {
    method: 'POST',
    body: JSON.stringify({ intent: 'claim' }),
  })
}

export async function cancelFutureAction(actionId: string) {
  return mobileRequest<{ participationStatus: string }>(`/api/mobile/actions/${encodeURIComponent(actionId)}`, {
    method: 'DELETE',
  })
}

export async function respondToInvitation(registrationId: string, decision: 'accept' | 'reject') {
  return mobileRequest<{ status: string }>('/api/mobile/actions/invitations', {
    method: 'PATCH',
    body: JSON.stringify({ registrationId, decision }),
  })
}

export async function loadActionReview(actionId: string) {
  return mobileRequest<{ pendingRequests: MobileActionReviewItem[]; confirmedParticipants: MobileActionReviewItem[] }>(
    `/api/mobile/actions/${encodeURIComponent(actionId)}/review`,
  )
}

export async function reviewActionRequest(actionId: string, participantId: string, decision: 'accept' | 'reject', reason?: string) {
  return mobileRequest<{ participationStatus: string }>(`/api/mobile/actions/${encodeURIComponent(actionId)}/review`, {
    method: 'POST',
    body: JSON.stringify({ participantId, decision, ...(reason ? { reason } : {}) }),
  })
}

export async function createMobileAction(payload: MobileActionDraftPayload) {
  const { clientRequestId, ...body } = payload
  return mobileRequest<{ status: string; id: string; source: string }>('/api/actions', {
    method: 'POST',
    ...(clientRequestId ? { headers: { 'Idempotency-Key': clientRequestId } } : {}),
    body: JSON.stringify(body),
  })
}

export async function loadMobileActionEditor(actionId: string) {
  return mobileRequest<{ status: string; action: MobileActionEditor }>(
    `/api/actions/${encodeURIComponent(actionId)}`,
  )
}

export async function updateMobileAction(actionId: string, payload: Partial<MobileActionDraftPayload> & { expectedRevision?: string }) {
  return mobileRequest<{ status: string; actionId: string; actionPhase: string | null }>(
    `/api/actions/${encodeURIComponent(actionId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  )
}

export async function publishMobileAction(actionId: string) {
  return mobileRequest<{ status: string; id: string; publishedAt: string; alreadyPublished: boolean }>(
    `/api/actions/${encodeURIComponent(actionId)}/publish`,
    { method: 'POST', body: JSON.stringify({}) },
  )
}

export type MobileFormalitiesContact = {
  id: string
  name: string
  types: string[]
  communeCodes: string[]
  phones: string[]
  emails: string[]
  websites: string[]
  directoryUrl: string
  formUrl: string | null
  retrievedAt: string
  territorialRelation: 'official_geographic_competence'
  taskCompetence: 'not_verified'
}

export type MobileActionFormalitiesContacts = {
  countryCode?: string | null
  status: 'complete' | 'partial' | 'unavailable' | 'not_applicable'
  coverage: { status: 'resolved_point' | 'intersections' | 'partial' | 'unknown'; communeCodes: string[]; reason?: string }
  contacts: MobileFormalitiesContact[]
  unresolvedCommuneCodes: string[]
  lookupBudget: { requestsUsed: number; requestsAllowed: number }
  resources?: Array<{ id: string; label: string; url: string; needs: string[]; guidance: string }>
}

export type MobileActionFormalitiesFacts = {
  territory: { countryCode: string | null; locationStatus?: 'unknown' | 'country_selected' | 'administrative_area_resolved' | 'uncertain'; jurisdictionEvidence?: 'metropolitan_point'; code: string; label: string; administrativeAreas?: Array<{ source: 'organizer_selected' | 'geo.api.gouv.fr' | 'persisted_department'; type: 'country' | 'region' | 'department' | 'commune' | 'epci' | 'arrondissement'; code: string; label: string; parentCode: string | null }> }
  publicSpace: 'public_domain' | 'private_domain' | 'unknown'
  manager: { kind: 'paris_city' | 'state' | 'sncf' | 'haropa' | 'other_public' | 'private' | 'unknown'; label: string | null }
  isCleanwalk: boolean
  isPublicRoadwayActivity: boolean | 'unknown'
  isCortegeOrGathering: boolean | 'unknown'
  isItinerant: boolean | 'unknown'
  isClaiming: boolean | 'unknown'
  hasInstallations: boolean | 'unknown'
  requiresPhysicalOccupation: boolean | 'unknown'
  localCustomaryUse: boolean | 'unknown'
  largeCrowdOrComplexInstallations: boolean | 'unknown'
}

export type MobileActionFormalities = {
  status: 'ok'
  actionId: string
  facts: MobileActionFormalitiesFacts
  qualification: { formalities: Array<{
    id: string
    requirementStatus: 'required' | 'recommended' | 'not_required' | 'unknown'
    procedureKind: string
    competentAuthority: { label: string }
    recipient: string | null
    justification: string
    scope: string
    deadline: { minimumValue: number; unit: 'days' | 'months'; note: string } | null
    officialChannel: { label: string; url: string | null } | null
    source: { title: string; url: string | null; verifiedOn: string | null } | null
    requestedInformation: string[]
    requestedDocuments: string[]
  }> }
  workflow: { progress: Array<{ formalityId: string; userStatus: string; proof: { recordedAt: string; reference: string | null } | null; active: boolean; validForQualification: boolean }> }
  availableTransitions: Record<string, Array<'mark_prepared' | 'declare_sent' | 'record_receipt' | 'record_authorization' | 'record_refusal'>>
  actionData?: { title?: string | null; location?: string | null; date?: string | null; startTime?: string | null; endTime?: string | null; participantCount?: number | null; organizerName?: string | null; materialsProvided?: string | null; recommendedMaterials?: string | null; safetyInstructions?: string | null; equipmentInventory?: Record<string, number | boolean> | null }
}

export async function loadMobileActionFormalities(actionId: string) {
  return mobileRequest<MobileActionFormalities>(`/api/actions/${encodeURIComponent(actionId)}/formalities`)
}

export async function loadMobileActionFormalitiesContacts(actionId: string, needs: readonly string[] = []) {
  const query = ['contacts=1', ...needs.map(need => `need=${encodeURIComponent(need)}`)].join('&')
  return mobileRequest<MobileActionFormalitiesContacts>(`/api/actions/${encodeURIComponent(actionId)}/formalities?${query}`)
}

export async function updateMobileActionFormality(actionId: string, formalityId: string, kind: MobileActionFormalities['availableTransitions'][string][number]) {
  return mobileRequest<MobileActionFormalities>(`/api/actions/${encodeURIComponent(actionId)}/formalities`, {
    method: 'PATCH', body: JSON.stringify({ transition: { formalityId, kind } }),
  })
}

export async function updateMobileActionFormalitiesFacts(actionId: string, facts: MobileActionFormalitiesFacts) {
  return mobileRequest<MobileActionFormalities>(`/api/actions/${encodeURIComponent(actionId)}/formalities`, {
    method: 'PATCH', body: JSON.stringify({ facts }),
  })
}

export async function loadMobileActionDay(actionId: string) {
  return mobileRequest<MobileActionDay>(
    `/api/actions/${encodeURIComponent(actionId)}/day`,
  )
}

export async function loadMobileActionFieldRoles(actionId: string) {
  return mobileRequest<MobileFieldRoleState>(`/api/actions/${encodeURIComponent(actionId)}/field-roles`)
}

export async function updateMobileActionFieldRoles(actionId: string, userId: string, roleCodes: string[]) {
  return mobileRequest<MobileFieldRoleState>(`/api/actions/${encodeURIComponent(actionId)}/field-roles`, {
    method: 'PUT',
    body: JSON.stringify({ userId, roleCodes }),
  })
}

export async function proposeMobileActionFieldRoleTransfer(actionId: string, successorUserId: string) {
  return mobileRequest<{ status: string; proposal: MobileFieldRoleState['transferProposals'][number] }>(
    `/api/actions/${encodeURIComponent(actionId)}/field-roles/transfer`,
    { method: 'POST', body: JSON.stringify({ successorUserId }) },
  )
}

export async function respondMobileActionFieldRoleTransfer(actionId: string, proposalId: string, decision: 'accept' | 'reject', reason?: string) {
  return mobileRequest<{ status: string; proposal: MobileFieldRoleState['transferProposals'][number] }>(
    `/api/actions/${encodeURIComponent(actionId)}/field-roles/transfer`,
    { method: 'PATCH', body: JSON.stringify({ proposalId, decision, ...(reason ? { reason } : {}) }) },
  )
}

export async function createMobileSignalement(payload: {
  type: 'spot' | 'clean_place'
  label: string
  latitude?: number
  longitude?: number
  notes?: string
  wasteCategories?: string[]
  observedAt?: string
  geometry?: { kind: 'polygon'; coordinates: [number, number][] } | { kind: 'reference' }
  creationRequestId?: string
}) {
  const { creationRequestId, ...body } = payload
  return mobileRequest<{ status: string; source: string; item: MobileSignalement }>('/api/spots', {
    method: 'POST',
    ...(creationRequestId ? { headers: { 'Idempotency-Key': creationRequestId } } : {}),
    body: JSON.stringify(body),
  })
}

export async function loadMyMobileSignalements() {
  return mobileRequest<{ status: string; items: Array<{
    id: string
    createdAt: string
    observedAt: string | null
    type: 'spot' | 'clean_place'
    label: string
    status: 'new' | 'validated' | 'cleaned'
    latitude: number | null
    longitude: number | null
    geometryKind: 'point' | 'polygon' | null
    geometryGeoJson: string | null
    geometryConfidence: number | null
    geometrySource: 'manual' | 'reference' | null
    validatedAt: string | null
    cleanedAt: string | null
  }> }>('/api/signalements/me?limit=100')
}
