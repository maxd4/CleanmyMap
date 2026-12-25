import type { ActionDataContract } from "@/lib/actions/data-contract";

export type ReportActionChoice = {
  actionId: string;
  label: string;
  actionDate: string;
  participated: boolean;
};

export function isEligibleReportActionContract(contract: ActionDataContract): boolean {
  return contract.type === "action" &&
    contract.status === "approved" &&
    contract.metadata.actionPhase === "post_action_complete" &&
    Boolean(contract.publishedAt) &&
    contract.moderationVisibility === "visible" &&
    /^\d{4}-\d{2}-\d{2}$/.test(contract.dates.observedAt);
}

function reportActionLabel(contract: ActionDataContract): string {
  const title = contract.metadata.preparationData?.actionTitle;
  return typeof title === "string" && title.trim()
    ? title.trim()
    : contract.location?.label?.trim() || contract.id;
}

export function buildReportActionChoices(
  contracts: readonly ActionDataContract[],
  participatedActionIds: ReadonlySet<string>,
): ReportActionChoice[] {
  const unique = new Map<string, ReportActionChoice>();
  for (const contract of contracts) {
    if (!isEligibleReportActionContract(contract) || unique.has(contract.id)) continue;
    unique.set(contract.id, {
      actionId: contract.id,
      label: reportActionLabel(contract),
      actionDate: contract.dates.observedAt,
      participated: participatedActionIds.has(contract.id),
    });
  }
  return [...unique.values()].sort((left, right) =>
    Number(right.participated) - Number(left.participated) ||
    right.actionDate.localeCompare(left.actionDate) ||
    left.actionId.localeCompare(right.actionId),
  );
}
