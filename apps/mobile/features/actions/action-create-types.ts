import type { MobileOrganizerType } from './mobile-actions-service'

export const ACTION_CREATE_SECTION_IDS = ['essentiel', 'terrain', 'equipe', 'verification'] as const
export type Section = (typeof ACTION_CREATE_SECTION_IDS)[number]
export const MOBILE_FORMALITIES_SUPPORT_NEEDS = [
  { id: 'notify', label: 'Informer la collectivité' },
  { id: 'equipment', label: 'Demander du matériel' },
  { id: 'pickup', label: 'Organiser la reprise des déchets' },
  { id: 'safety', label: 'Demander un accompagnement de sécurité' },
  { id: 'insurance', label: 'Obtenir des informations sur les assurances' },
  { id: 'association', label: 'Contacter des associations partenaires' },
  { id: 'communication', label: 'Demander un relais de communication' },
] as const
export type MobileFormalitySupportNeed = (typeof MOBILE_FORMALITIES_SUPPORT_NEEDS)[number]['id']

export type Draft = {
  title: string
  description: string
  organizerName: string
  organizerType: MobileOrganizerType | null
  date: string
  start: string
  end: string
  location: string
  countryCode: string
  latitude: string
  longitude: string
  meetingPoint: string
  materials: string
  recommendedMaterials: string
  logistics: string
  checklist: string
  safety: string
  accessibility: string
  coorganizers: string
  invitees: string
  departure: string
  arrival: string
  routeTopology: 'loop' | 'point_to_point'
  participants: string
  duration: string
  notes: string
  formalitiesSupportNeeds: MobileFormalitySupportNeed[]
}
