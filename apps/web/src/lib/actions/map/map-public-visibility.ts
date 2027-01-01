import type { ActionDataContract } from "@/lib/actions/contracts/contract-model";
import { isActionStartInFuture } from "@/lib/actions/temporal";

function isPublicFutureMapAction(contract: ActionDataContract, now: Date): boolean {
  return (
    contract.source === "actions" &&
    contract.type === "action" &&
    (contract.status === "pending" || contract.status === "approved") &&
    contract.metadata?.actionPhase === "pre_action" &&
    contract.metadata?.actionContext !== "school" &&
    Boolean(contract.publishedAt) &&
    isActionStartInFuture({
      action_date: contract.dates.observedAt,
      event_start_time: contract.dates.eventStartTime,
      action_timezone: contract.dates.actionTimezone,
      event_start_at: contract.dates.eventStartAt,
    }, now)
  );
}

export function isPublicMapAction(contract: ActionDataContract, now: Date): boolean {
  if (contract.metadata?.actionPhase === "pre_action") {
    return isPublicFutureMapAction(contract, now);
  }
  return contract.status === "approved";
}

export function projectPublicMapAction(contract: ActionDataContract, now: Date): ActionDataContract {
  return isPublicFutureMapAction(contract, now) ? { ...contract, status: "approved" } : contract;
}
