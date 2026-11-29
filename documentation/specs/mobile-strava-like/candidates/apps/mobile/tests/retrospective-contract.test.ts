import { describe, expect, it } from 'vitest'
import { decodeRetrospective, emptyRetrospective, encodeRetrospectiveDraft, hasRetrospectiveContent, sameRetrospective } from '../features/actions/retrospective-contract'

describe('retrospective editor wire contract', () => {
  const row = { thanksMessage: 'Merci', workedWell: null, blockers: null, improveNextTime: null, publishedAt: null, updatedAt: '2026-11-30T10:00:00Z' }
  it('distinguishes missing draft, empty fields, and published state', () => {
    expect(decodeRetrospective({ retrospective: null })).toBeNull()
    expect(decodeRetrospective({ retrospective: row })?.fields).toEqual({ ...emptyRetrospective(), thanksMessage: 'Merci' })
    expect(decodeRetrospective({ retrospective: { ...row, publishedAt: row.updatedAt } })?.publishedAt).toBe(row.updatedAt)
    expect(() => decodeRetrospective({ retrospective: { ...row, blockers: 5 } })).toThrow()
  })
  it('normalizes only the four explicit server fields', () => {
    expect(encodeRetrospectiveDraft({ ...emptyRetrospective(), thanksMessage: ' Merci   à tous ' })).toEqual({ thanksMessage: 'Merci à tous', workedWell: null, blockers: null, improveNextTime: null })
    expect(() => encodeRetrospectiveDraft({ ...emptyRetrospective(), thanksMessage: 'x'.repeat(501) })).toThrow()
    expect(hasRetrospectiveContent({ ...emptyRetrospective(), blockers: '  ' })).toBe(false)
    expect(sameRetrospective(emptyRetrospective(), emptyRetrospective())).toBe(true)
  })
})
