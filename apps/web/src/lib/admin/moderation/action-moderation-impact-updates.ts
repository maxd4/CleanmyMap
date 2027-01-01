type ActionEditInput = {
  wasteKg?: number | null;
  cigaretteButts?: number | null;
  volunteersCount?: number;
};

export function buildImpactOnlyActionUpdates(
  status: "pending" | "approved" | "rejected",
  edits: ActionEditInput,
): Record<string, unknown> | null {
  const keys = Object.keys(edits);
  const impactKeys = new Set(["wasteKg", "cigaretteButts", "volunteersCount"]);
  if (keys.length === 0 || !keys.every((key) => impactKeys.has(key))) return null;
  return {
    status,
    ...(edits.wasteKg !== undefined ? { waste_kg: edits.wasteKg } : {}),
    ...(edits.cigaretteButts !== undefined ? { cigarette_butts: edits.cigaretteButts } : {}),
    ...(edits.volunteersCount !== undefined ? { volunteers_count: edits.volunteersCount } : {}),
  };
}
