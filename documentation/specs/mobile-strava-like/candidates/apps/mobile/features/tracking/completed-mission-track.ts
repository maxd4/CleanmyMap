import { getClerkUserId } from '../../shared/lib/supabase'
import { mapCoordinate, MAX_PREVIEW_VERTICES, type PreviewGeometry } from '../../shared/lib/geometry-preview'
import { getMission, getMissionTrack } from './tracking-service'
import type { MissionLocation } from './mission'

async function assertOwner(ownerId: string) {
  if (!ownerId || await getClerkUserId() !== ownerId) throw new Error('Session modifiée. Rouvrez votre compte.')
}

export function projectCompletedTrack(missionId: string, points: readonly MissionLocation[]): PreviewGeometry | null {
  if (points.length > MAX_PREVIEW_VERTICES) throw new Error('Tracé trop volumineux pour l’aperçu.')
  const coordinates = points.map(point => {
    if (point.mission_id !== missionId) throw new Error('Tracé incohérent.')
    return mapCoordinate(point.latitude, point.longitude)
  })
  if (coordinates.length === 0) return null
  return coordinates.length === 1 ? { kind: 'point', point: coordinates[0] } : { kind: 'line', lines: [coordinates] }
}

export async function loadCompletedMissionTrack(ownerId: string, missionId: string) {
  await assertOwner(ownerId)
  const mission = await getMission(missionId)
  await assertOwner(ownerId)
  if (!mission.ok || mission.data.id !== missionId || mission.data.volunteer_id !== ownerId || mission.data.status !== 'completed') {
    throw new Error('Mission terminée indisponible pour ce compte.')
  }
  const track = await getMissionTrack(missionId)
  await assertOwner(ownerId)
  if (!track.ok) throw new Error('Tracé enregistré indisponible.')
  return { geometry: projectCompletedTrack(missionId, track.data), pointCount: track.data.length }
}
