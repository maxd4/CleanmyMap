import { getClerkUserId } from '../../shared/lib/supabase'
import { mobileRequest } from '../../shared/lib/mobile-api-client'
import { decodeHarvest, verifyHarvestReceipt, type HarvestPatch, type HarvestProjection } from './harvest-contract'

async function assertOwner(ownerId: string) {
  if (!ownerId || await getClerkUserId() !== ownerId) throw new Error('Votre session a changé. Rouvrez le bilan.')
}
export async function loadHarvest(ownerId: string, actionId: string): Promise<HarvestProjection> {
  await assertOwner(ownerId)
  const value = await mobileRequest<unknown>('/api/actions/' + encodeURIComponent(actionId))
  await assertOwner(ownerId)
  return decodeHarvest(value, actionId)
}
export async function saveHarvest(ownerId: string, before: HarvestProjection, patch: HarvestPatch): Promise<HarvestProjection> {
  const latest = await loadHarvest(ownerId, before.id)
  // Advisory detection of an already changed projection, not an atomic CAS.
  if (JSON.stringify(latest) !== JSON.stringify(before)) throw new Error('Le bilan a changé sur le serveur. Rechargez-le avant de modifier.')
  await assertOwner(ownerId)
  const value = await mobileRequest<unknown>('/api/actions/' + encodeURIComponent(before.id), { method: 'PATCH', body: JSON.stringify(patch) })
  await assertOwner(ownerId)
  verifyHarvestReceipt(value, before.id, patch)
  const saved = await loadHarvest(ownerId, before.id)
  if (saved.phase !== patch.actionPhase || saved.wasteKg !== patch.wasteKg || saved.method !== patch.wasteMeasurementMethod
    || (patch.actionPhase === 'post_action_complete' && (saved.participants !== patch.volunteersCount || saved.duration !== patch.durationMinutes || saved.collectors !== patch.collectorsCount))) {
    throw new Error('Le bilan relu ne correspond pas à la demande. Actualisez avant toute nouvelle écriture.')
  }
  return saved
}
