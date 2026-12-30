import { isMobileOrganizerType, SPONTANEOUS_PENDING_ORGANIZER_LABEL, type MobileOrganizerType } from './mobile-actions-service'
import { normalizeOrganizerAccounts } from './action-create-payload'
import { ACTION_CREATE_SECTION_IDS, MOBILE_FORMALITIES_SUPPORT_NEEDS, type Draft, type Section } from './action-create-types'

const STORAGE_KEY_PREFIX = 'cleanmymap.mobile.action-create.v1'
export const LEGACY_STORAGE_KEY = STORAGE_KEY_PREFIX
export const EMPTY: Draft = {
  title: '',
  description: '',
  organizerName: '',
  organizerType: null,
  date: '',
  start: '',
  end: '',
  location: '',
  countryCode: '',
  latitude: '',
  longitude: '',
  meetingPoint: '',
  materials: '',
  recommendedMaterials: '',
  logistics: '',
  checklist: '',
  safety: '',
  accessibility: '',
  coorganizers: '',
  invitees: '',
  departure: '',
  arrival: '',
  routeTopology: 'loop',
  participants: '1',
  duration: '60', notes: '', formalitiesSupportNeeds: [],
}

export type PendingOrganizerOrigin = 'automatic' | 'explicit' | 'unknown'
type StoredDraft = {
  ownerId?: string
  draft?: Draft
  actionId?: string | null
  section?: Section
  published?: boolean
  clientRequestId?: string
  pendingOrganizerOrigin?: PendingOrganizerOrigin | null
}
type StoredDraftInput = Partial<Draft> & { association?: unknown; organizerType?: unknown; organizerName?: unknown }

export function normalizeOwnerId(ownerId: string | null | undefined): string | null {
  const normalized = ownerId?.trim() ?? ''
  return /^[A-Za-z0-9_-]+$/.test(normalized) ? normalized : null
}

export function ownerScopedStorageKey(ownerId: string | null): string | null {
  const normalizedOwnerId = normalizeOwnerId(ownerId)
  return normalizedOwnerId ? `${STORAGE_KEY_PREFIX}:${normalizedOwnerId}` : null
}

function isSection(value: unknown): value is Section {
  if (typeof value !== 'string') return false
  for (const section of ACTION_CREATE_SECTION_IDS) {
    if (section === value) return true
  }
  return false
}

function isPendingOrganizerOrigin(value: unknown): value is PendingOrganizerOrigin {
  if (value === 'automatic') return true
  if (value === 'explicit') return true
  return value === 'unknown'
}

export function normalizeOrganizerName(organizerType: MobileOrganizerType | null, organizerName: string, organizerAccounts: string): string {
  const trimmedName = organizerName.trim()
  if (organizerType === 'spontaneous') {
    return trimmedName === SPONTANEOUS_PENDING_ORGANIZER_LABEL || normalizeOrganizerAccounts(organizerAccounts).length > 0
      ? SPONTANEOUS_PENDING_ORGANIZER_LABEL
      : ''
  }
  return trimmedName === SPONTANEOUS_PENDING_ORGANIZER_LABEL ? '' : organizerName
}

export function parseStoredDraft(value: string | null, expectedOwnerId?: string | null): StoredDraft {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value) as StoredDraft
    const storedOwnerId = normalizeOwnerId(parsed.ownerId ?? undefined) ?? undefined
    if (expectedOwnerId && storedOwnerId && storedOwnerId !== expectedOwnerId) return {}
    const storedDraft = parsed.draft as StoredDraftInput | undefined
    return {
      draft: normalizeStoredDraftInput(storedDraft),
      ownerId: storedOwnerId,
      actionId: parsed.actionId || undefined,
      section: isSection(parsed.section) ? parsed.section : undefined,
      published: Boolean(parsed.published),
      clientRequestId: typeof parsed.clientRequestId === 'string' && parsed.clientRequestId.trim() ? parsed.clientRequestId : undefined,
      pendingOrganizerOrigin: readPendingOrganizerOrigin(parsed, storedDraft),
    }
  } catch {
    return {}
  }
}

function normalizeStoredDraftInput(storedDraft: StoredDraftInput | undefined): Draft | undefined {
  if (!storedDraft) return undefined
  const organizerName = typeof storedDraft.organizerName === 'string'
    ? storedDraft.organizerName
    : typeof storedDraft.association === 'string' ? storedDraft.association : EMPTY.organizerName
  const organizerType = isMobileOrganizerType(storedDraft.organizerType) ? storedDraft.organizerType : null
  const organizerAccounts = typeof storedDraft.coorganizers === 'string' ? storedDraft.coorganizers : EMPTY.coorganizers
  const formalitiesSupportNeeds = Array.isArray(storedDraft.formalitiesSupportNeeds)
    ? MOBILE_FORMALITIES_SUPPORT_NEEDS.map(({ id }) => id).filter(need => storedDraft.formalitiesSupportNeeds?.includes(need))
    : []
  return {
    ...EMPTY,
    ...storedDraft,
    formalitiesSupportNeeds,
    organizerName: normalizeOrganizerName(organizerType, organizerName, organizerAccounts),
    organizerType,
  }
}

function readPendingOrganizerOrigin(parsed: StoredDraft, storedDraft: StoredDraftInput | undefined): PendingOrganizerOrigin | null {
  const organizerName = typeof storedDraft?.organizerName === 'string'
    ? storedDraft.organizerName
    : typeof storedDraft?.association === 'string' ? storedDraft.association : EMPTY.organizerName
  const organizerType = isMobileOrganizerType(storedDraft?.organizerType) ? storedDraft.organizerType : null
  const organizerAccounts = typeof storedDraft?.coorganizers === 'string' ? storedDraft.coorganizers : EMPTY.coorganizers
  const normalizedName = normalizeOrganizerName(organizerType, organizerName, organizerAccounts)
  if (organizerType !== 'spontaneous' || normalizedName !== SPONTANEOUS_PENDING_ORGANIZER_LABEL) return null
  return isPendingOrganizerOrigin(parsed.pendingOrganizerOrigin) ? parsed.pendingOrganizerOrigin : 'unknown'
}

export function serializeStoredDraft(ownerId: string, value: Omit<StoredDraft, 'ownerId'>): string {
  return JSON.stringify({ ownerId, ...value })
}

const draftWritesInFlight = new Map<string, Promise<void>>()

export type SessionIdentity = { ownerId: string | null; generation: number }
export type SessionToken = { ownerId: string; generation: number }
export type SessionRef = React.MutableRefObject<SessionIdentity>
export type BriefingFeedback = { ownerId: string; actionId: string; generation: number; message: string | null; error: string | null }

export function invalidateSession(sessionRef: SessionRef, ownerId: string): SessionToken {
  const generation = sessionRef.current.generation + 1
  sessionRef.current = { ownerId, generation }
  return { ownerId, generation }
}

export function captureSession(sessionRef: SessionRef): SessionToken | null {
  const { ownerId, generation } = sessionRef.current
  return ownerId ? { ownerId, generation } : null
}

export function isCurrentSession(sessionRef: SessionRef, sessionAtStart: SessionToken | null): boolean {
  return Boolean(
    sessionAtStart
      && sessionRef.current.ownerId === sessionAtStart.ownerId
      && sessionRef.current.generation === sessionAtStart.generation,
  )
}

export function queueDraftWrite(
  key: string,
  value: string,
  canWrite: () => boolean,
  setItem: (storageKey: string, storageValue: string) => Promise<void>,
): Promise<void> {
  const previous = draftWritesInFlight.get(key) ?? Promise.resolve()
  const mutation = previous.then(async () => {
    if (!canWrite()) return
    await setItem(key, value)
  }, async () => {
    if (!canWrite()) return
    await setItem(key, value)
  })
  draftWritesInFlight.set(key, mutation)
  const clearCompletedWrite = () => {
    if (draftWritesInFlight.get(key) === mutation) draftWritesInFlight.delete(key)
  }
  mutation.then(clearCompletedWrite, clearCompletedWrite)
  return mutation
}
