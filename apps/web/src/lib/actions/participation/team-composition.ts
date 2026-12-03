export type TeamSizePreview = {
  sizes: number[];
  assigned: number;
  unassigned: number;
  valid: boolean;
};

export type GlobalPlannedTeamDistribution = {
  sizes: number[];
  assignments: Array<{ entryId: string; teamOrdinal: number }>;
};

export const INDEPENDENT_ORIGIN_COLOR_CLASS = "border-slate-400 bg-slate-100 text-slate-950 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";

export const STRUCTURE_ORIGIN_COLOR_CLASSES = [
  "border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100",
  "border-violet-300 bg-violet-50 text-violet-950 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-100",
  "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100",
  "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100",
  "border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-700 dark:bg-rose-950 dark:text-rose-100",
  "border-cyan-300 bg-cyan-50 text-cyan-950 dark:border-cyan-700 dark:bg-cyan-950 dark:text-cyan-100",
  "border-orange-300 bg-orange-50 text-orange-950 dark:border-orange-700 dark:bg-orange-950 dark:text-orange-100",
  "border-indigo-300 bg-indigo-50 text-indigo-950 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-100",
  "border-lime-300 bg-lime-50 text-lime-950 dark:border-lime-700 dark:bg-lime-950 dark:text-lime-100",
  "border-fuchsia-300 bg-fuchsia-50 text-fuchsia-950 dark:border-fuchsia-700 dark:bg-fuchsia-950 dark:text-fuchsia-100",
];

export function getStructureOriginColor(index: number) {
  return STRUCTURE_ORIGIN_COLOR_CLASSES[((index % STRUCTURE_ORIGIN_COLOR_CLASSES.length) + STRUCTURE_ORIGIN_COLOR_CLASSES.length) % STRUCTURE_ORIGIN_COLOR_CLASSES.length]!;
}

/** Assigns all active entries into balanced global teams while alternating origins deterministically. */
export function planGlobalTeamDistribution(
  entries: Array<{ id: string; structureKey: string | null; slotOrdinal: number | null; createdAt: string }>,
  teamCount: number,
): GlobalPlannedTeamDistribution | null {
  const preview = previewTeamComposition(entries.length, teamCount);
  if (!preview.valid) return null;
  if (entries.length === 0 || teamCount === 0) return { sizes: [], assignments: [] };

  const origins = new Map<string, typeof entries>();
  for (const entry of entries) {
    const key = entry.structureKey ?? "independent";
    const origin = origins.get(key) ?? [];
    origin.push(entry);
    origins.set(key, origin);
  }
  const originKeys = [...origins.keys()].sort((left, right) => left.localeCompare(right));
  for (const queue of origins.values()) queue.sort((a, b) => (a.slotOrdinal ?? Number.MAX_SAFE_INTEGER) - (b.slotOrdinal ?? Number.MAX_SAFE_INTEGER) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const ordered: typeof entries = [];
  const maxOriginSize = Math.max(...[...origins.values()].map((origin) => origin.length));
  for (let rank = 0; rank < maxOriginSize; rank += 1) {
    for (const key of originKeys) {
      const entry = origins.get(key)?.[rank];
      if (entry) ordered.push(entry);
    }
  }
  return {
    sizes: preview.sizes,
    assignments: ordered.map((entry, index) => {
      let end = 0;
      const teamOrdinal = preview.sizes.findIndex((size) => {
        end += size;
        return index < end;
      });
      return { entryId: entry.id, teamOrdinal: teamOrdinal + 1 };
    }),
  };
}

/** Computes a stable, balanced forecast without mixing participants across origins. */
export function previewTeamComposition(participants: number, teams: number): TeamSizePreview {
  const validParticipants = Number.isInteger(participants) && participants >= 0;
  const validTeams = Number.isInteger(teams) && teams >= 0;
  const valid = validParticipants && validTeams && (
    teams === 0 || (participants > 0 && teams <= participants)
  ) && (participants !== 0 || teams === 0);
  if (!valid) return { sizes: [], assigned: 0, unassigned: Math.max(0, validParticipants ? participants : 0), valid: false };
  if (participants === 0 || teams === 0) return { sizes: [], assigned: 0, unassigned: participants, valid: true };

  const quotient = Math.floor(participants / teams);
  const remainder = participants % teams;
  const sizes = Array.from({ length: teams }, (_, index) => quotient + (index < remainder ? 1 : 0));
  return { sizes, assigned: sizes.reduce((sum, size) => sum + size, 0), unassigned: 0, valid: true };
}
