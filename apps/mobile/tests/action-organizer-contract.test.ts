import { describe, expect, it } from 'vitest'
import {
  isOrganizerType,
  ORGANIZER_TYPE_OPTIONS,
  ORGANIZER_TYPE_VALUES,
  SPONTANEOUS_PENDING_ORGANIZER_LABEL,
} from '../../web/src/lib/actions/organizer-type'
import {
  isMobileOrganizerType,
  MOBILE_ORGANIZER_TYPE_OPTIONS,
  SPONTANEOUS_PENDING_ORGANIZER_LABEL as MOBILE_PENDING_ORGANIZER_LABEL,
} from '../features/actions/mobile-organizer-contract'

describe('mobile action organizer contract', () => {
  it('keeps native organizer choices aligned with the canonical Web contract', () => {
    expect(MOBILE_ORGANIZER_TYPE_OPTIONS.map(({ value }) => value)).toEqual(ORGANIZER_TYPE_VALUES)
    expect(MOBILE_ORGANIZER_TYPE_OPTIONS).toEqual(ORGANIZER_TYPE_OPTIONS)
    expect(MOBILE_PENDING_ORGANIZER_LABEL).toBe(SPONTANEOUS_PENDING_ORGANIZER_LABEL)
  })

  it('accepts each canonical value and rejects values inferred from a name', () => {
    for (const { value } of ORGANIZER_TYPE_OPTIONS) {
      expect(isOrganizerType(value)).toBe(true)
      expect(isMobileOrganizerType(value)).toBe(true)
    }

    expect(isOrganizerType('association_name')).toBe(false)
    expect(isMobileOrganizerType('association_name')).toBe(false)
    expect(isMobileOrganizerType('Association')).toBe(false)
  })
})
