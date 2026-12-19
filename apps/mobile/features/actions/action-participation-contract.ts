export type ParticipationIntent = 'join' | 'claim' | 'cancel'
export type ParticipationState = { status: string | null; intents: ParticipationIntent[] }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Participation indisponible.')
  return value as Record<string, unknown>
}
export function decodeActionParticipation(value: unknown, actionId: string, kind: 'invitation' | 'result'): ParticipationState {
  const root = record(value)
  const action = record(root.action)
  if (action.id !== actionId || typeof root.canJoin !== 'boolean' || typeof root.canClaim !== 'boolean') throw new Error('Projection de participation invalide.')
  const history = root.participation === null || root.participation === undefined ? null : record(root.participation)
  if (history && history.id !== actionId) throw new Error('Participation incohérente.')
  const status = action.participationStatus ?? history?.participationStatus ?? null
  if (status !== null && typeof status !== 'string') throw new Error('Statut invalide.')
  const intents: ParticipationIntent[] = []
  if (kind === 'invitation') {
    if (action.joined === true || action.awaitingApproval === true) intents.push('cancel')
    else if (root.canJoin) intents.push('join')
  } else if (root.canClaim && !history) intents.push('claim')
  return { status, intents }
}
export function verifyParticipationMutation(value: unknown, intent: ParticipationIntent) {
  const result = record(value)
  const expected = intent === 'cancel' ? ['cancelled'] : ['pending', 'confirmed']
  if (typeof result.participationStatus !== 'string' || !expected.includes(result.participationStatus)) throw new Error('La mutation n’est pas confirmée.')
  return result.participationStatus
}
