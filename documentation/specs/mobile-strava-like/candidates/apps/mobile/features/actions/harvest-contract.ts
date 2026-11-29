export const MASS_METHODS = [
  ['balance_suspendue', 'Balance suspendue'],
  ['balance_au_sol', 'Balance au sol'],
  ['estimation_visuelle', 'Estimation visuelle'],
  ['autre', 'Autre méthode'],
  ['inconnue', 'Méthode inconnue'],
] as const
export type MassMethod = typeof MASS_METHODS[number][0]
type Phase = 'pre_action' | 'post_action_draft' | 'post_action_complete'
export type HarvestProjection = {
  id: string; phase: Phase; status: string; eligible: boolean
  wasteKg: number | null; method: MassMethod | null; participants: number; duration: number
  collectors: number | null; children: number | null; retired: number | null
  reviewState: string; publishedAt: string | null
}
export type HarvestFields = { mass: string; method: MassMethod | null; participants: string; duration: string; collectors: string; children: string; retired: string }
type BasePatch = { wasteKg: number | null; wasteMeasurementMethod: MassMethod | null }
export type HarvestPatch = BasePatch & (
  { actionPhase: 'post_action_draft' } |
  { actionPhase: 'post_action_complete'; volunteersCount: number; durationMinutes: number; collectorsCount: number | null;
    collectorsCountProvenance: 'user_confirmed' | 'user_unknown'; volunteerParticipation: { childrenCount: number | null; retiredCount: number | null } }
)
function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Réponse de bilan invalide.')
  return value as Record<string, unknown>
}
function count(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw new Error('Nombre serveur invalide.')
  return value
}
function nullableCount(value: unknown, max: number): number | null {
  return value == null ? null : count(value, max)
}
function massMethod(value: unknown): MassMethod | null {
  return MASS_METHODS.find(([id]) => id === value)?.[0] ?? null
}
export function decodeHarvest(value: unknown, id: string): HarvestProjection {
  const envelope = obj(value)
  const row = obj(envelope.action)
  if (envelope.status !== 'ok' || row.id !== id || !['pre_action', 'post_action_draft', 'post_action_complete'].includes(String(row.actionPhase))
    || typeof row.finalizationEligible !== 'boolean' || typeof row.status !== 'string' || typeof row.reviewState !== 'string'
    || (row.publishedAt !== null && typeof row.publishedAt !== 'string')) throw new Error('État de bilan non reconnu.')
  const mass = row.wasteKg
  if (mass !== null && (typeof mass !== 'number' || !Number.isFinite(mass) || mass < 0)) throw new Error('Masse serveur invalide.')
  const composition = row.volunteerParticipation == null ? {} : obj(row.volunteerParticipation)
  return { id, phase: row.actionPhase as Phase, status: row.status, eligible: row.finalizationEligible,
    wasteKg: mass, method: massMethod(row.wasteMeasurementMethod), participants: count(row.volunteersCount, 500),
    duration: count(row.durationMinutes, 1440), collectors: nullableCount(row.collectorsCount, 500),
    children: nullableCount(composition.childrenCount, 500), retired: nullableCount(composition.retiredCount, 500),
    reviewState: row.reviewState, publishedAt: row.publishedAt }
}
export function initialHarvestFields(projection: HarvestProjection): HarvestFields {
  const actual = projection.phase !== 'pre_action'
  const field = (value: number | null) => value == null ? '' : String(value)
  return { mass: actual ? field(projection.wasteKg) : '', method: actual ? projection.method : null,
    // A stored draft may still contain forecast participant and duration fields.
    participants: '', duration: '', collectors: '', children: '', retired: '' }
}
function parseInteger(text: string, min: number, max: number, label: string): number {
  if (!/^\d+$/.test(text.trim())) throw new Error(label + ' : entier requis.')
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(label + ' : entre ' + min + ' et ' + max + '.')
  return value
}
function optionalInteger(text: string, max: number, label: string) {
  return text.trim() ? parseInteger(text, 0, max, label) : null
}
export function buildHarvestPatch(fields: HarvestFields, projection: HarvestProjection, finalize: boolean): HarvestPatch {
  if (!projection.eligible || projection.phase === 'post_action_complete' || ['cancelled', 'rejected'].includes(projection.status)) throw new Error('Ce bilan ne peut pas être modifié dans ce parcours.')
  const input = fields.mass.trim().replace(',', '.')
  if (input && !/^\d+(?:\.\d)?$/.test(input)) throw new Error('Masse : utilisez un nombre positif avec au plus une décimale.')
  const mass = input ? Number(input) : null
  if (mass !== null && (!Number.isFinite(mass) || mass > 100000)) throw new Error('Masse : maximum 100 000 kg.')
  if (mass !== null && !fields.method) throw new Error('Choisissez la méthode de mesure.')
  const base = { wasteKg: mass, wasteMeasurementMethod: mass === null ? null : fields.method }
  if (!finalize) return { ...base, actionPhase: 'post_action_draft' }
  const participants = parseInteger(fields.participants, 1, 500, 'Participants présents')
  const duration = parseInteger(fields.duration, 0, 1440, 'Durée réelle')
  const collectors = optionalInteger(fields.collectors, participants, 'Ramasseurs')
  const children = optionalInteger(fields.children, participants, 'Enfants')
  const retired = optionalInteger(fields.retired, participants, 'Retraités')
  if ((children ?? 0) + (retired ?? 0) > participants) throw new Error('La composition dépasse le total de participants.')
  return { ...base, actionPhase: 'post_action_complete', volunteersCount: participants, durationMinutes: duration,
    collectorsCount: collectors, collectorsCountProvenance: collectors === null ? 'user_unknown' : 'user_confirmed',
    volunteerParticipation: { childrenCount: children, retiredCount: retired } }
}
export function verifyHarvestReceipt(value: unknown, id: string, patch: HarvestPatch) {
  const receipt = obj(value)
  if (receipt.status !== 'ok' || receipt.actionId !== id || receipt.actionPhase !== patch.actionPhase) throw new Error('Écriture non confirmée. Rechargez le bilan avant de réessayer.')
}
