import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { propertyTestOptions } from './support/property-test-options'
import { decodeMobileCollectionView, type MobileCollectionView } from '../features/actions/collection-distribution'

describe('mobile collection projection properties', () => {
  it('round-trips valid projection data without changing unknowns or units', async () => {
    const revision = fc.integer({ min: 0, max: 100_000 })
    const nullableAmount = fc.option(fc.double({ min: 0, max: 100_000, noNaN: true, noDefaultInfinity: true }), { nil: null })
    await fc.assert(fc.property(revision, nullableAmount, nullableAmount, (expectedRevision, wasteKg, butts) => {
      const view: MobileCollectionView = {
        sourceRevision: 'a'.repeat(32),
        expectedRevision,
        decision: 'collective',
        organizationId: null,
        wasteKg,
        butts,
        wasteKind: null,
        buttsKind: null,
        options: [],
      }

      expect(decodeMobileCollectionView(view)).toEqual(view)
    }), propertyTestOptions)
  })

  it('rejects every negative generated metric', async () => {
    await fc.assert(fc.property(fc.double({ min: Number.MIN_VALUE, max: 1_000_000, noNaN: true, noDefaultInfinity: true }), (value) => {
      const base: MobileCollectionView = {
        sourceRevision: 'b'.repeat(32), expectedRevision: 0, decision: 'personal', organizationId: null,
        wasteKg: 0, butts: 0, wasteKind: null, buttsKind: null, options: [],
      }
      expect(() => decodeMobileCollectionView({ ...base, wasteKg: -value })).toThrow()
      expect(() => decodeMobileCollectionView({ ...base, butts: -value })).toThrow()
    }), propertyTestOptions)
  })
})
