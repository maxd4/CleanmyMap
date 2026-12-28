import { mobileRequest } from '../../shared/lib/mobile-api-client'

export const MOBILE_HARVEST_MATERIALS = [
  ['plastic', 'Plastique'], ['aluminium', 'Aluminium'], ['steel', 'Acier'],
  ['metal', 'Métal non caractérisé'], ['glass', 'Verre'], ['paper_cardboard', 'Papier et carton'],
  ['textile', 'Textile'], ['rubber', 'Caoutchouc'], ['wood', 'Bois'], ['ceramic', 'Céramique'],
  ['sanitary_medical', 'Sanitaire admissible'], ['mixed_residual', 'Résiduels / autres'],
] as const
export const MOBILE_WASTE_MEASUREMENT_METHODS = [
  ['balance_suspendue', 'Balance suspendue'], ['balance_au_sol', 'Balance au sol'],
  ['estimation_visuelle', 'Estimation visuelle'], ['autre', 'Autre méthode'], ['inconnue', 'Méthode inconnue'],
] as const
export type MobileWasteMeasurementMethod = typeof MOBILE_WASTE_MEASUREMENT_METHODS[number][0]

export type MobileCollectionDeclaration = {
  version: 1
  mode: 'simple' | 'detailed'
  simpleKg: { recyclablesKg: number | null; glassKg: number | null; householdWasteKg: number | null }
  detailedKg: Record<string, number | null>
  remainderKg: number | null
  specialKg: number | null
  wasteRouting: Record<string, unknown>
  buttsRouting: Record<string, unknown>
}

export type MobileHarvestProjection = {
  id: string
  revision: string
  actionPhase: string
  finalizationEligible: boolean
  wasteKg: number | null
  wasteMeasurementMethod: MobileWasteMeasurementMethod | null
  wasteBreakdown: Record<string, unknown> | null
  volunteersCount: number | null
  durationMinutes: number | null
  collectorsCount: number | null
}

function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, normalized(child)]))
  return value
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Bilan indisponible.')
  return value as Record<string, unknown>
}

export async function loadMobileHarvest(actionId: string): Promise<MobileHarvestProjection> {
  const response = record(await mobileRequest<unknown>(`/api/actions/${encodeURIComponent(actionId)}`))
  const action = record(response.action)
  if (action.id !== actionId || typeof action.revision !== 'string' || typeof action.finalizationEligible !== 'boolean') {
    throw new Error('Révision ou éligibilité du bilan indisponible.')
  }
  return {
    id: actionId, revision: action.revision, actionPhase: String(action.actionPhase ?? ''),
    finalizationEligible: action.finalizationEligible,
    wasteKg: typeof action.wasteKg === 'number' ? action.wasteKg : null,
    wasteMeasurementMethod: MOBILE_WASTE_MEASUREMENT_METHODS.some(([method]) => method === action.wasteMeasurementMethod)
      ? action.wasteMeasurementMethod as MobileWasteMeasurementMethod : null,
    wasteBreakdown: action.wasteBreakdown && typeof action.wasteBreakdown === 'object' && !Array.isArray(action.wasteBreakdown) ? action.wasteBreakdown as Record<string, unknown> : null,
    volunteersCount: typeof action.volunteersCount === 'number' ? action.volunteersCount : null,
    durationMinutes: typeof action.durationMinutes === 'number' ? action.durationMinutes : null,
    collectorsCount: typeof action.collectorsCount === 'number' ? action.collectorsCount : null,
  }
}

export async function saveMobileHarvest(actionId: string, projection: MobileHarvestProjection, patch: {
  actionPhase: 'post_action_draft' | 'post_action_complete'
  wasteKg: number
  wasteMeasurementMethod: MobileWasteMeasurementMethod
  wasteBreakdown: Record<string, unknown>
  volunteersCount?: number
  durationMinutes?: number
  collectorsCount?: number | null
  collectorsCountProvenance?: 'user_confirmed' | 'user_unknown'
}) {
  await mobileRequest(`/api/actions/${encodeURIComponent(actionId)}`, {
    method: 'PATCH', body: JSON.stringify({ ...patch, expectedRevision: projection.revision }),
  })
  const saved = await loadMobileHarvest(actionId)
  const savedDeclaration = saved.wasteBreakdown?.collectionDeclaration
  const requestedDeclaration = patch.wasteBreakdown.collectionDeclaration
  const matches = saved.actionPhase === patch.actionPhase && saved.wasteKg === patch.wasteKg && saved.wasteMeasurementMethod === patch.wasteMeasurementMethod
    && JSON.stringify(normalized(savedDeclaration)) === JSON.stringify(normalized(requestedDeclaration))
    && (patch.actionPhase !== 'post_action_complete' || (saved.volunteersCount === patch.volunteersCount && saved.durationMinutes === patch.durationMinutes && saved.collectorsCount === patch.collectorsCount))
  if (!matches) throw new Error('Le bilan relu ne correspond pas à la demande. Rechargez avant toute nouvelle écriture.')
  return saved
}
