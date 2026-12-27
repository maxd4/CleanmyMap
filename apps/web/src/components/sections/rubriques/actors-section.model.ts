import type { ActionListResponse, ActionMapResponse } from "@/lib/actions/types";
import { extractArea } from "@/lib/community/engagement.helpers";

type ObservedAction = ActionListResponse["items"][number];
type ObservedMapItem = ActionMapResponse["items"][number];

function isCompletedObservedMapAction(item: ObservedMapItem): boolean {
  return item.record_type === "action"
    && item.contract?.type === "action"
    && item.contract.metadata.actionPhase === "post_action_complete";
}

export function buildActorSectionHotspots(items: ObservedMapItem[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!isCompletedObservedMapAction(item)) continue;
    const area = extractArea(item.location_label ?? "");
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  return [...counts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 6);
}

export function completedObservedActions(items: ObservedAction[]): ObservedAction[] {
  return items.filter((item) =>
    item.contract?.type === "action" && item.contract.metadata.actionPhase === "post_action_complete",
  );
}

export function sourceIsComplete(
  data: { partialSource?: boolean; sourceHealth?: { partial?: boolean }; isTruncated?: boolean } | undefined,
  error: unknown,
): boolean {
  if (!data) return false;
  return !error && data.partialSource !== true
    && data.sourceHealth?.partial !== true && data.isTruncated !== true;
}
