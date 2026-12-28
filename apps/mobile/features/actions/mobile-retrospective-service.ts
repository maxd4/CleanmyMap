import { mobileRequest } from '../../shared/lib/mobile-api-client'

type MobileRetrospective = {
  thanksMessage: string | null
  workedWell: string | null
  blockers: string | null
  improveNextTime: string | null
  publishedAt: string | null
  updatedAt: string
}

export type MobileRetrospectiveDraft = Pick<MobileRetrospective, 'thanksMessage' | 'workedWell' | 'blockers' | 'improveNextTime'>

function endpoint(actionId: string) {
  return `/api/actions/${encodeURIComponent(actionId)}/retrospective`
}

export async function loadMobileRetrospective(actionId: string) {
  return mobileRequest<{ retrospective: MobileRetrospective | null }>(endpoint(actionId))
}

export async function saveMobileRetrospective(actionId: string, draft: MobileRetrospectiveDraft, expectedUpdatedAt: string | null) {
  return mobileRequest<{ retrospective: MobileRetrospective }>(endpoint(actionId), {
    method: 'PUT', body: JSON.stringify({ ...draft, expectedUpdatedAt }),
  })
}

export async function publishMobileRetrospective(actionId: string) {
  return mobileRequest<{ retrospective: MobileRetrospective }>(endpoint(actionId), {
    method: 'POST', body: JSON.stringify({}),
  })
}
