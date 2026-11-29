import type { MobileAccountPayload } from './mobile-account-service'

export type ActivityKind = 'participation' | 'mission' | 'organization'
export type ActivityHistoryEntry = {
  key: string
  id: string
  kind: ActivityKind
  title: string
  date: string | null
  status: string
  phase: string | null
  distanceM: number | null
  durationS: number | null
}
export const ACTIVITY_LABELS: Record<ActivityKind, string> = {
  participation: 'Inscription / participation', mission: 'Mission GPS', organization: 'Organisation',
}
function metric(value: number | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

export function buildActivityHistory(account: MobileAccountPayload): ActivityHistoryEntry[] {
  const history: ActivityHistoryEntry[] = [
    ...account.history.map((item): ActivityHistoryEntry => ({
      id: item.id, key: JSON.stringify(['participation', item.id, item.joinedAt]), kind: 'participation',
      title: item.actionTitle || item.location_label, date: item.action_date || null,
      status: item.participationStatus, phase: item.actionPhase, distanceM: null, durationS: null,
    })),
    ...account.missions.map((item): ActivityHistoryEntry => ({
      id: item.id, key: JSON.stringify(['mission', item.id]), kind: 'mission', title: item.label,
      date: item.started_at ?? item.created_at, status: item.status, phase: null,
      distanceM: item.status === 'completed' ? metric(item.distance_m) : null,
      durationS: item.status === 'completed' ? metric(item.duration_s) : null,
    })),
    ...account.createdActions.map((item): ActivityHistoryEntry => ({
      id: item.id, key: JSON.stringify(['organization', item.id]), kind: 'organization',
      title: item.title || item.locationLabel, date: item.actionDate || null, status: item.status,
      phase: item.actionPhase, distanceM: null, durationS: null,
    })),
  ]
  return history.sort((a, b) => {
    const left = a.date ? Date.parse(a.date) : NaN
    const right = b.date ? Date.parse(b.date) : NaN
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return right - left
    if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1
    return a.key.localeCompare(b.key)
  })
}

export function filterActivityHistory(entries: readonly ActivityHistoryEntry[], kind: ActivityKind | 'all', query: string): ActivityHistoryEntry[] {
  const needle = query.trim().toLocaleLowerCase('fr-FR')
  return entries.filter(entry => (kind === 'all' || entry.kind === kind)
    && (!needle || [entry.title, entry.date, entry.status, ACTIVITY_LABELS[entry.kind]]
      .some(value => value?.toLocaleLowerCase('fr-FR').includes(needle))))
}
