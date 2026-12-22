import "server-only";
import { assertPublishedContent } from "@/lib/content/content-validation";
import { ENVIRONMENTAL_POLICY_REGISTRY } from "./environmental-policy-records";
import type { EnvironmentalPolicyRecord } from "./environmental-policy-types";

export {
  filterEnvironmentalPolicies,
  formatPolicyDate,
  getEnvironmentalPolicyThemeOptions,
  getPolicyTimeline,
} from "./environmental-policy-filtering";
export type { LocalizedText, PolicyTerritoryScope, PolicyLegalStatus, PolicyDate, PolicyMilestone, EnvironmentalPolicyRecord, EnvironmentalPolicyFilters } from "./environmental-policy-types";
export { ENVIRONMENTAL_POLICY_REGISTRY };

function hasCompletePublicHistory(record: EnvironmentalPolicyRecord): boolean {
  const sourceIds = record.officialSources.map((sourceDetails) => sourceDetails.id.trim());
  const versionIds = record.versions.map((version) => version.id.trim());
  const milestoneIds = record.milestones.map((milestone) => milestone.id.trim());
  const hasUniqueNonEmptyIds = (ids: string[]): boolean => ids.length > 0 && ids.every(Boolean) && new Set(ids).size === ids.length;
  const sourceIdSet = new Set(sourceIds);
  const versionIdSet = new Set(versionIds);
  return record.reviewStatus === "verified"
    && Boolean(record.lastVerifiedAt)
    && hasUniqueNonEmptyIds(sourceIds)
    && hasUniqueNonEmptyIds(versionIds)
    && hasUniqueNonEmptyIds(milestoneIds)
    && record.officialSources.every((sourceDetails) => sourceDetails.url.trim().length > 0)
    && record.milestones.every((milestone) => milestone.verificationStatus !== "needs_review"
      && Boolean(milestone.versionId)
      && versionIdSet.has(milestone.versionId ?? "")
      && milestone.sourceIds.length > 0
      && milestone.sourceIds.every((sourceId) => sourceIdSet.has(sourceId)))
    && record.versions.every((version) => version.sourceIds.length > 0 && version.sourceIds.every((sourceId) => sourceIdSet.has(sourceId)));
}

export function getPublishedEnvironmentalPolicies(registry = ENVIRONMENTAL_POLICY_REGISTRY): EnvironmentalPolicyRecord[] {
  return registry.filter((record) => {
    try {
      assertPublishedContent(record.validation);
      return hasCompletePublicHistory(record);
    } catch {
      return false;
    }
  });
}

export function getInternationalEnvironmentalPolicies(registry = ENVIRONMENTAL_POLICY_REGISTRY): EnvironmentalPolicyRecord[] {
  return registry.filter((record) => record.collection === "international");
}
