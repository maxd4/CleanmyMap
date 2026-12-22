import type { ContentValidationRecord } from "@/lib/content/content-validation";
import type { EnvironmentalPolicyRecord, LocalizedText, PolicyCollection, PolicyImplementationStatus, PolicyLifecycleStatus, PolicyMilestone, PolicyMilestoneInput, PolicyOfficialSource, PolicyOfficialSourceInput, PolicyReviewStatus, PolicyTerritory, PolicyVersion, PolicyVersionInput } from "./environmental-policy-types";

export const CONSULTED_AT = "2026-11-13";

export const source = (name: string, url: string, date: string | null, datePrecision: "day" | "month" | "year" | "unknown") => ({
  name,
  url,
  date,
  datePrecision,
  dateBasis: "document" as const,
});

export const claim = (id: string, fr: string, en: string) => ({
  id,
  type: "fact" as const,
  text: { fr, en },
});

export const reviewPending = (id: string, sourceDetails: ReturnType<typeof source>, claims: ReturnType<typeof claim>[]) => ({
  id,
  kind: "environmental" as const,
  status: "in_review" as const,
  owner: "CleanMyMap — équipe éditoriale",
  source: sourceDetails,
  evidenceLevel: "strong" as const,
  lastReviewedAt: null,
  reviewedBy: null,
  claims: { fact: claims, estimate: [], recommendation: [] },
});

export type PolicyInput = Omit<EnvironmentalPolicyRecord, "collection" | "territories" | "measure" | "milestones" | "officialSources" | "lastConsultedAt" | "lastVerifiedAt" | "previousLastVerifiedAt" | "reviewStatus" | "limitations" | "versions" | "validation" | "territory" | "lifecycleStatus" | "implementationStatus"> & {
  territory: Omit<PolicyTerritory, "memberCount" | "membership"> & Partial<Pick<PolicyTerritory, "memberCount" | "membership">>;
  validation: ContentValidationRecord;
  collection?: PolicyCollection;
  milestoneOverrides?: PolicyMilestoneInput[];
  sourceOverrides?: PolicyOfficialSourceInput[];
  versionOverrides?: PolicyVersionInput[];
  limitations?: LocalizedText[];
  lifecycleStatus?: PolicyLifecycleStatus;
  implementationStatus?: PolicyImplementationStatus;
  previousLastVerifiedAt?: string | null;
  reviewStatus?: PolicyReviewStatus;
};

const territoryFor = (territory: PolicyInput["territory"]): PolicyTerritory => ({
  ...territory,
  memberCount: territory.memberCount ?? (territory.label.fr === "Union européenne" ? 27 : null),
  membership: territory.membership ?? (territory.label.fr === "Union européenne" ? "all_members" : territory.countryCode ? "national" : "parties_only"),
});

function createOfficialSources(record: PolicyInput, sourceOverrides: PolicyOfficialSourceInput[] | undefined): PolicyOfficialSource[] {
  const primarySourceId = `${record.id}-source-primary`;
  return [{ id: primarySourceId, name: record.officialSource.name, url: record.officialSource.url, consultedAt: CONSULTED_AT, date: record.decisionDate }, ...(sourceOverrides ?? []).map((sourceDetails, index) => ({ ...sourceDetails, id: sourceDetails.id ?? `${record.id}-source-${index + 2}` }))];
}

function createVersions(record: PolicyInput, versionOverrides: PolicyVersionInput[] | undefined, primarySourceId: string): { initialVersionId: string; versions: PolicyVersion[] } {
  const initialVersionId = versionOverrides?.[0]?.id ?? `${record.id}-initial`;
  const versions: PolicyVersion[] = (versionOverrides ?? [{ id: initialVersionId, recordedAt: record.decisionDate, note: { fr: "Version initiale du texte ou du dispositif telle que documentée dans la fiche.", en: "Initial version of the text or scheme documented in this record." } }]).map((version) => ({ ...version, sourceIds: version.sourceIds ?? [primarySourceId] }));
  return { initialVersionId, versions };
}

function createMilestones(record: PolicyInput, milestoneOverrides: PolicyMilestoneInput[] | undefined, primarySourceId: string, initialVersionId: string): PolicyMilestone[] {
  const normalizeMilestone = (milestone: PolicyMilestoneInput): PolicyMilestone => ({
    ...milestone,
    category: milestone.category ?? (milestone.kind === "decision" ? "adoption" : milestone.kind),
    sourceIds: milestone.sourceIds ?? [primarySourceId],
    versionId: milestone.versionId ?? initialVersionId,
    verificationStatus: milestone.verificationStatus ?? (milestone.date.value ? "verified" : "unknown"),
  });
  const decisionMilestone = normalizeMilestone({
    id: `${record.id}-decision`,
    kind: "decision",
    label: { fr: "Décision ou adoption", en: "Decision or adoption" },
    date: record.decisionDate,
    note: { fr: "Jalon documentaire utilisé pour la chronologie ; il ne remplace pas les autres étapes juridiques.", en: "Documented milestone used for the chronology; it does not replace other legal steps." },
  });
  return [decisionMilestone, ...(record.applicationDate ? [normalizeMilestone({ id: `${record.id}-application`, kind: "application", label: { fr: "Entrée en vigueur ou application", en: "Entry into force or application" }, date: record.applicationDate, note: record.detail })] : []), ...(milestoneOverrides ?? []).map(normalizeMilestone)];
}

export const policy = (record: PolicyInput): EnvironmentalPolicyRecord => {
  const { milestoneOverrides, sourceOverrides, versionOverrides, limitations, lifecycleStatus, implementationStatus, previousLastVerifiedAt, reviewStatus, ...baseRecord } = record;
  const territory = territoryFor(record.territory);
  const collection = record.collection ?? (territory.countryCode === "FR" ? "france" : "international");
  const primarySourceId = `${record.id}-source-primary`;
  const officialSources = createOfficialSources(record, sourceOverrides);
  const { initialVersionId, versions } = createVersions(record, versionOverrides, primarySourceId);
  const milestones = createMilestones(record, milestoneOverrides, primarySourceId, initialVersionId);
  return {
    ...baseRecord, collection, lifecycleStatus: lifecycleStatus ?? "current", implementationStatus: implementationStatus ?? "execution_undocumented",
    territory, territories: [territory], measure: record.summary, milestones, officialSources, lastConsultedAt: CONSULTED_AT, lastVerifiedAt: null,
    previousLastVerifiedAt: previousLastVerifiedAt ?? null,
    reviewStatus: reviewStatus ?? (record.validation.status === "published" ? "verified" : "needs_review"),
    limitations: limitations ?? [{ fr: "La fiche résume les jalons principaux ; les obligations par disposition et les transpositions nationales peuvent suivre des calendriers distincts.", en: "This record summarizes the main milestones; provision-level obligations and national transpositions may follow separate schedules." }],
    versions,
  };
};
