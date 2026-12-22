import type { ContentValidationRecord } from "@/lib/content/content-validation";

export type LocalizedText = { fr: string; en: string };
export type PolicyView = "world" | "france";
export type PolicyTerritoryScope = "international" | "national" | "regional" | "departmental" | "communal";
export type PolicyLegalStatus = "adopted" | "in_force" | "application_scheduled" | "transposition" | "implementation";
export type PolicyCollection = "international" | "france";
export type PolicyLifecycleStatus = "current" | "modified" | "suspended" | "repealed" | "execution_undocumented";
export type PolicyImplementationStatus = "not_assessed" | "partially_documented" | "documented" | "execution_undocumented";
export type PolicyEventCategory = "adoption" | "publication" | "entry_into_force" | "application" | "amendment" | "suspension" | "repeal" | "objective" | "administrative_deployment" | "observed_result";
export type PolicyEventVerificationStatus = "verified" | "needs_review" | "unknown";
export type PolicyReviewStatus = "verified" | "needs_review" | "source_unavailable";

export type PolicyDate = {
  value: string | null;
  precision: "day" | "month" | "year" | "unknown";
};

export type PolicyTerritory = {
  scope: PolicyTerritoryScope;
  label: LocalizedText;
  countryCode: string | null;
  memberCount: number | null;
  membership: "all_members" | "parties_only" | "national";
};

export type PolicyMilestone = {
  id: string;
  kind: "decision" | "publication" | "entry_into_force" | "application" | "amendment" | "suspension" | "repeal" | "objective" | "administrative_deployment" | "observed_result";
  category: PolicyEventCategory;
  label: LocalizedText;
  date: PolicyDate;
  note: LocalizedText;
  sourceIds: string[];
  versionId: string | null;
  verificationStatus: PolicyEventVerificationStatus;
};

export type PolicyMilestoneInput = Omit<PolicyMilestone, "category" | "sourceIds" | "versionId" | "verificationStatus"> & Partial<Pick<PolicyMilestone, "category" | "sourceIds" | "versionId" | "verificationStatus">>;

export type PolicyOfficialSource = {
  id: string;
  name: LocalizedText;
  url: string;
  consultedAt: string | null;
  date: PolicyDate;
};

export type PolicyOfficialSourceInput = Omit<PolicyOfficialSource, "id"> & Partial<Pick<PolicyOfficialSource, "id">>;

export type PolicyVersion = {
  id: string;
  recordedAt: PolicyDate;
  note: LocalizedText;
  sourceIds: string[];
};

export type PolicyVersionInput = Omit<PolicyVersion, "sourceIds"> & Partial<Pick<PolicyVersion, "sourceIds">>;

export type EnvironmentalPolicyRecord = {
  id: string;
  collection: PolicyCollection;
  title: LocalizedText;
  summary: LocalizedText;
  institution: LocalizedText;
  themes: LocalizedText[];
  territory: PolicyTerritory;
  territories: PolicyTerritory[];
  measure: LocalizedText;
  milestones: PolicyMilestone[];
  officialSources: PolicyOfficialSource[];
  lastConsultedAt: string | null;
  lastVerifiedAt: string | null;
  previousLastVerifiedAt: string | null;
  reviewStatus: PolicyReviewStatus;
  limitations: LocalizedText[];
  versions: PolicyVersion[];
  decisionDate: PolicyDate;
  applicationDate: PolicyDate | null;
  legalStatus: PolicyLegalStatus;
  lifecycleStatus: PolicyLifecycleStatus;
  implementationStatus: PolicyImplementationStatus;
  officialSource: { name: LocalizedText; url: string };
  detail: LocalizedText;
  validation: ContentValidationRecord;
};

export type EnvironmentalPolicyFilters = {
  view: PolicyView;
  query: string;
  territory: PolicyTerritoryScope | "all";
  theme: string;
  year: string;
  legalStatus: PolicyLegalStatus | "all";
};
