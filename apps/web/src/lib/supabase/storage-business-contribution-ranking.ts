import { STORAGE_BUSINESS_CONTRIBUTION_POLICY } from "./storage-business-contribution-policy";
import { getAlertSeverityRank, getAlertSignalRank } from "./storage-business-contribution-alerts";
import type { StorageBusinessContributionAlert, StorageBusinessContributionItem } from "./storage-business-contribution-contracts";

function getItemPriorityScore(item: {
  currentBytes: number;
  currentSharePercent: number;
  deltaBytes: number;
  alerts: StorageBusinessContributionAlert[];
}): number {
  const criticalAlertScore = item.alerts.reduce((max, alert) => {
    const signalRank = getAlertSignalRank(alert.signal);
    const severityRank = getAlertSeverityRank(alert.severity);
    return Math.max(max, severityRank * 10 + signalRank);
  }, 0);

  const quotaPriority = item.currentSharePercent >= STORAGE_BUSINESS_CONTRIBUTION_POLICY.priorityQuotaCriticalPercent ? 100 : 0;
  const shareScore = Math.round(item.currentSharePercent * 2);
  const growthScore = item.deltaBytes > 0
    ? Math.min(
        STORAGE_BUSINESS_CONTRIBUTION_POLICY.priorityGrowthCap,
        Math.round(item.deltaBytes / STORAGE_BUSINESS_CONTRIBUTION_POLICY.priorityGrowthBytesPerPoint),
      )
    : 0;

  return quotaPriority + criticalAlertScore + shareScore + growthScore;
}

export function sortContributionItems(
  items: StorageBusinessContributionItem[],
): StorageBusinessContributionItem[] {
  return items
    .filter((item) => item.currentBytes > 0 || item.previousBytes > 0)
    .sort((left, right) => {
      const leftPriority = getItemPriorityScore(left);
      const rightPriority = getItemPriorityScore(right);
      if (rightPriority !== leftPriority) {
        return rightPriority - leftPriority;
      }
      if (right.currentBytes !== left.currentBytes) {
        return right.currentBytes - left.currentBytes;
      }
      if (right.deltaBytes !== left.deltaBytes) {
        return right.deltaBytes - left.deltaBytes;
      }
      return left.label.localeCompare(right.label, "fr");
    });
}

export function sortContributionAlerts(
  alerts: StorageBusinessContributionAlert[],
): StorageBusinessContributionAlert[] {
  return alerts.sort((left, right) => {
    const leftRank = getAlertSeverityRank(left.severity);
    const rightRank = getAlertSeverityRank(right.severity);
    if (rightRank !== leftRank) {
      return rightRank - leftRank;
    }
    const leftSignalRank = getAlertSignalRank(left.signal);
    const rightSignalRank = getAlertSignalRank(right.signal);
    if (rightSignalRank !== leftSignalRank) {
      return rightSignalRank - leftSignalRank;
    }
    if (right.currentSharePercent !== left.currentSharePercent) {
      return right.currentSharePercent - left.currentSharePercent;
    }
    return left.label.localeCompare(right.label, "fr");
  });
}
