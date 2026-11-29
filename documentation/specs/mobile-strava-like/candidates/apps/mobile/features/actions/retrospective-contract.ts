export const RETROSPECTIVE_FIELDS = [
  { key: 'thanksMessage', label: 'Remerciements', limit: 500 },
  { key: 'workedWell', label: 'Ce qui a fonctionné', limit: 1000 },
  { key: 'blockers', label: 'Difficultés rencontrées', limit: 1000 },
  { key: 'improveNextTime', label: 'Pour la prochaine action', limit: 1000 },
] as const
export type RetrospectiveKey = typeof RETROSPECTIVE_FIELDS[number]['key']
export type RetrospectiveDraft = Record<RetrospectiveKey, string>
export type RetrospectiveEditor = {
  fields: RetrospectiveDraft
  publishedAt: string | null
  updatedAt: string
}
export function emptyRetrospective(): RetrospectiveDraft {
  return { thanksMessage: '', workedWell: '', blockers: '', improveNextTime: '' }
}
export function encodeRetrospectiveDraft(fields: RetrospectiveDraft): Record<RetrospectiveKey, string | null> {
  const result: Record<RetrospectiveKey, string | null> = { thanksMessage: null, workedWell: null, blockers: null, improveNextTime: null }
  for (const field of RETROSPECTIVE_FIELDS) {
    if (fields[field.key].length > field.limit) throw new Error(field.label + ' : texte trop long.')
    result[field.key] = fields[field.key].replace(/\s+/gu, ' ').trim() || null
  }
  return result
}
export function hasRetrospectiveContent(fields: RetrospectiveDraft): boolean {
  return RETROSPECTIVE_FIELDS.some(field => fields[field.key].trim().length > 0)
}
export function decodeRetrospective(value: unknown): RetrospectiveEditor | null {
  if (!value || typeof value !== 'object' || !('retrospective' in value)) throw new Error('Réponse de bilan invalide.')
  const row = value.retrospective
  if (row === null) return null
  if (!row || typeof row !== 'object' || !('updatedAt' in row) || !('publishedAt' in row)
    || typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))
    || (row.publishedAt !== null && (typeof row.publishedAt !== 'string' || !Number.isFinite(Date.parse(row.publishedAt))))) {
    throw new Error('État de bilan invalide.')
  }
  const fields = emptyRetrospective()
  const source = row as Record<string, unknown>
  for (const field of RETROSPECTIVE_FIELDS) {
    const text = source[field.key]
    if (text !== null && typeof text !== 'string') throw new Error('Champ de bilan invalide.')
    fields[field.key] = text ?? ''
  }
  return { fields, publishedAt: row.publishedAt, updatedAt: row.updatedAt }
}
export function sameRetrospective(left: RetrospectiveDraft, right: RetrospectiveDraft): boolean {
  return RETROSPECTIVE_FIELDS.every(field => left[field.key] === right[field.key])
}
