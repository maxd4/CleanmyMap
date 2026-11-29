import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ owner: vi.fn(), request: vi.fn() }))
vi.mock('../shared/lib/supabase', () => ({ getClerkUserId: mocks.owner }))
vi.mock('../shared/lib/mobile-api-client', () => ({ mobileRequest: mocks.request }))
import { loadMobileRetrospective, saveMobileRetrospective, publishMobileRetrospective } from '../features/actions/mobile-retrospective-service'
import { emptyRetrospective } from '../features/actions/retrospective-contract'

describe('native retrospective boundary', () => {
  beforeEach(() => {
    mocks.owner.mockReset().mockResolvedValue('owner-a')
    mocks.request.mockReset().mockResolvedValue({ retrospective: null })
  })
  it('checks the active account before and after private requests', async () => {
    mocks.owner.mockResolvedValueOnce('owner-b')
    await expect(loadMobileRetrospective('owner-a', 'action')).rejects.toThrow()
    expect(mocks.request).not.toHaveBeenCalled()
    mocks.owner.mockResolvedValueOnce('owner-a').mockResolvedValueOnce('owner-b')
    await expect(loadMobileRetrospective('owner-a', 'action')).rejects.toThrow()
  })
  it('never treats a missing save or publication receipt as success', async () => {
    await expect(saveMobileRetrospective('owner-a', 'a&b', emptyRetrospective())).rejects.toThrow('Enregistrement non confirmé')
    expect(mocks.request).toHaveBeenCalledWith('/api/actions/a%26b/retrospective', { method: 'PUT', body: JSON.stringify({ thanksMessage: null, workedWell: null, blockers: null, improveNextTime: null }) })
    await expect(publishMobileRetrospective('owner-a', 'a&b')).rejects.toThrow('Publication non confirmée')
  })
})
