import { CURRENT_INTERSTRUCTURE_COOPERATION } from "./current-milestones";
import type { DistributionSource } from "@/lib/actions/participation/collection-distribution";

/** The source is the finalized, eligible action snapshot. Only selected directory identities count. */
export function assessInterstructureCooperation(source: Pick<DistributionSource, "structures">) {
  const identities = new Set(source.structures.map(s => s.entryId).filter(id => id.length > 0 && !id.startsWith("action:")));
  return identities.size >= 2 ? CURRENT_INTERSTRUCTURE_COOPERATION : null;
}

export function interstructureRecognitionId(actionId: string) {
  return `action-collective:${actionId}:${CURRENT_INTERSTRUCTURE_COOPERATION.id}`;
}
