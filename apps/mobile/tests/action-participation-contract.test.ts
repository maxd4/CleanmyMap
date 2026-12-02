import { describe, expect, it } from 'vitest'
import { decodeActionParticipation, verifyParticipationMutation } from '../features/actions/action-participation-contract'
describe('participation from an exact action', () => {
  const projection = { action: { id: 'a', joined: false, awaitingApproval: false }, participation: null, canJoin: true, canClaim: false }
  it('uses only the server ability for the exact selected action', () => {
    expect(decodeActionParticipation(projection, 'a', 'invitation').intents).toEqual(['join'])
    expect(() => decodeActionParticipation(projection, 'b', 'invitation')).toThrow()
    expect(decodeActionParticipation({ ...projection, canJoin: false }, 'a', 'invitation').intents).toEqual([])
  })
  it('offers cancellation only for an active or pending future registration', () => {
    expect(decodeActionParticipation({ ...projection, action: { ...projection.action, awaitingApproval: true } }, 'a', 'invitation').intents).toEqual(['cancel'])
    expect(decodeActionParticipation({ ...projection, canJoin: false, canClaim: true }, 'a', 'result').intents).toEqual(['claim'])
    expect(decodeActionParticipation({ ...projection, canClaim: true, participation: { id: 'a', participationStatus: 'pending' } }, 'a', 'result').intents).toEqual([])
  })
  it('requires an allowed persisted status for the mutation', () => {
    expect(verifyParticipationMutation({ participationStatus: 'pending' }, 'claim')).toBe('pending')
    expect(() => verifyParticipationMutation({ participationStatus: 'confirmed' }, 'cancel')).toThrow()
  })
  it('refuses foreign history, malformed capabilities and invalid statuses', () => {
    expect(() => decodeActionParticipation({ ...projection, participation: { id: 'b' } }, 'a', 'result')).toThrow()
    expect(() => decodeActionParticipation({ ...projection, canJoin: 'true' }, 'a', 'invitation')).toThrow()
    expect(() => decodeActionParticipation({ ...projection, action: { ...projection.action, participationStatus: 1 } }, 'a', 'invitation')).toThrow()
    expect(verifyParticipationMutation({ participationStatus: 'cancelled' }, 'cancel')).toBe('cancelled')
    expect(() => verifyParticipationMutation({}, 'join')).toThrow()
  })
})
