import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { propertyTestOptions } from './support/property-test-options'
import { calculateTrackDistanceMeters, mergeTrackPoints } from '../features/tracking/track-geometry'

const coordinate = fc.tuple(
  fc.double({ min: -90, max: 90, noNaN: true, noDefaultInfinity: true }),
  fc.double({ min: -180, max: 180, noNaN: true, noDefaultInfinity: true }),
)

describe('mobile track geometry properties', () => {
  it('orders the same valid points independently of source order', async () => {
    await fc.assert(fc.property(fc.uniqueArray(coordinate, { maxLength: 20 }), (coordinates) => {
      const points = coordinates.map(([latitude, longitude], index) => ({
        latitude,
        longitude,
        recordedAt: new Date(1_800_000_000_000 + index * 30_000).toISOString(),
      }))
      const forward = mergeTrackPoints(points)
      const reversed = mergeTrackPoints([...points].reverse())

      expect(reversed).toEqual(forward)
      expect(mergeTrackPoints(forward, forward)).toEqual(forward)
    }), propertyTestOptions)
  })

  it('returns a finite non-negative distance for valid GPS traces', async () => {
    await fc.assert(fc.property(fc.array(coordinate, { maxLength: 20 }), (coordinates) => {
      const points = coordinates.map(([latitude, longitude], index) => ({
        latitude,
        longitude,
        recordedAt: new Date(1_800_000_000_000 + index * 30_000).toISOString(),
      }))
      const distance = calculateTrackDistanceMeters(points)

      expect(Number.isFinite(distance)).toBe(true)
      expect(distance).toBeGreaterThanOrEqual(0)
      expect(calculateTrackDistanceMeters([])).toBe(0)
    }), propertyTestOptions)
  })
})
