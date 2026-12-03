import { mobileRequest } from '../../shared/lib/mobile-api-client'

export type DemographicCategory = 'child' | 'adult' | 'retired' | null

export async function loadMobileDemographicCategory() {
  return mobileRequest<{ demographicCategory: DemographicCategory }>('/api/users/profile/demographic-category')
}

export async function updateMobileDemographicCategory(demographicCategory: DemographicCategory) {
  return mobileRequest<{ status: string; demographicCategory: DemographicCategory }>('/api/users/profile/demographic-category', {
    method: 'PATCH',
    body: JSON.stringify({ demographicCategory }),
  })
}
