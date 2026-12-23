/** Native UI projection of the canonical Web organizer type contract. */
export const MOBILE_ORGANIZER_TYPE_OPTIONS = [
  { value: 'spontaneous', label: 'Action spontanée' },
  { value: 'company', label: 'Entreprise' },
  { value: 'association', label: 'Association' },
  { value: 'student_association', label: 'Association étudiante' },
  { value: 'collective', label: 'Collectif' },
  { value: 'other', label: 'Autre' },
  { value: 'school', label: 'Établissement scolaire ou universitaire' },
  { value: 'local_authority', label: 'Collectivité territoriale' },
] as const

export type MobileOrganizerType = typeof MOBILE_ORGANIZER_TYPE_OPTIONS[number]['value']

export const SPONTANEOUS_PENDING_ORGANIZER_LABEL = 'Organisateur en attente de compte'

export function isMobileOrganizerType(value: unknown): value is MobileOrganizerType {
  return typeof value === 'string' && MOBILE_ORGANIZER_TYPE_OPTIONS.some((option) => option.value === value)
}
