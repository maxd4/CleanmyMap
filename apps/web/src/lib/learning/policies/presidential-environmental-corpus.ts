import "server-only";
import { assertPublishedContent } from "@/lib/content/content-validation";
import { ENVIRONMENTAL_POLICY_REGISTRY, type LocalizedText, type PolicyDate } from "./environmental-policy-registry";
import { PRESIDENTIAL_ENVIRONMENTAL_CORPUS } from "./presidential-environmental-records";
import type { PresidentialCandidateRecord, PresidentialCommitmentOutcome, PresidentialElectionRecord, PresidentialElectionYear, PresidentialEnvironmentalAssessment, PresidentialEnvironmentalCommitment, PresidentialFinancialRecord, PresidentialOutcomeStage, PresidentialPublicArchive, PresidentialPublicCandidate, PresidentialPublicCommitment, PresidentialSource } from "./presidential-environmental-types";

export type { LocalizedText } from "./environmental-policy-registry";
export { filterPresidentialCommitments, sortPresidentialCommitments } from "./presidential-environmental-filtering";
export type {
  PresidentialElectionYear, PresidentialCommitmentDocumentationStatus, PresidentialSourceType,
  PresidentialPolicyIdentityStatus, PresidentialFinancialInstrument, PresidentialComparisonView,
  PresidentialEnvironmentalClassification, PresidentialEnvironmentalDomain, PresidentialEnvironmentalDomainAssessment,
  PresidentialEnvironmentalAssessment, PresidentialCommitmentOutcome, PresidentialFinancialEstimateMethod,
  PresidentialFinancialRecord, PresidentialCandidateRecord, PresidentialElectionRecord, PresidentialEnvironmentalCommitment,
  PresidentialEnvironmentalCorpus, PresidentialPublicCandidate, PresidentialPublicCommitment, PresidentialPublicArchive,
} from "./presidential-environmental-types";

export const PRESIDENTIAL_ENVIRONMENTAL_DOMAINS: import("./presidential-environmental-types").PresidentialEnvironmentalDomain[] = ["climate", "biodiversity", "water", "pollution", "resources", "waste"];
const PRESIDENTIAL_ENVIRONMENTAL_CLASSIFICATIONS: import("./presidential-environmental-types").PresidentialEnvironmentalClassification[] = ["favorable", "unfavorable", "mixed", "neutral", "undetermined"];

export { PRESIDENTIAL_ENVIRONMENTAL_CORPUS };

function isValidPolicyDate(date: PolicyDate): boolean {
  if (date.precision === "unknown") return date.value === null;
  if (!date.value) return false;
  if (date.precision === "year") return /^\d{4}$/.test(date.value);
  if (date.precision === "month") return /^\d{4}-(0[1-9]|1[0-2])$/.test(date.value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return false;

  const parsed = new Date(`${date.value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date.value;
}

const isNonEmptyLocalizedText = (value: LocalizedText): boolean => Boolean(value.fr.trim() && value.en.trim());

const isVerifiedPrimarySource = (source: PresidentialSource): boolean => ["SOURCE_PRIMAIRE_OFFICIELLE", "SOURCE_PRIMAIRE_ARCHIVEE", "PRIMARY_ARCHIVED", "PRIMARY_PARTY_PROGRAM", "DISCOURS_OFFICIEL"].includes(source.type)
  && source.status === "verified"
  && Boolean(source.url)
  && Boolean(source.version);

function isCompleteOutcomeStage(stage: PresidentialOutcomeStage | null): boolean {
  if (!stage || !isNonEmptyLocalizedText(stage.summary) || !isValidPolicyDate(stage.date) || !isNonEmptyLocalizedText(stage.institution) || !isVerifiedPrimarySource(stage.source)) return false;
  if (!["confirmed", "not_confirmed", "not_applicable"].includes(stage.policyIdentity)) return false;
  if (stage.policyIdentity === "confirmed") return Boolean(stage.policyId && ENVIRONMENTAL_POLICY_REGISTRY.some((policy) => policy.id === stage.policyId));
  if (stage.policyIdentity === "not_confirmed") return stage.policyId === null || ENVIRONMENTAL_POLICY_REGISTRY.some((policy) => policy.id === stage.policyId) === false;
  return stage.policyIdentity === "not_applicable" && stage.policyId === null;
}

function isCompletePresidentialOutcome(outcome: PresidentialCommitmentOutcome | null, election: PresidentialElectionRecord | undefined, candidateId: string): boolean {
  if (!outcome || !["realized", "partially_realized", "in_progress", "modified", "abandoned", "not_documented"].includes(outcome.status) || typeof outcome.provisional !== "boolean" || !isNonEmptyLocalizedText(outcome.objective) || !isValidPolicyDate(outcome.initialDeadline) || !isNonEmptyLocalizedText(outcome.externalFactors) || !isNonEmptyLocalizedText(outcome.hypotheses) || !isNonEmptyLocalizedText(outcome.causalAttributionLimits) || !isNonEmptyLocalizedText(outcome.limitations) || !isValidPolicyDate({ value: outcome.reviewedAt, precision: "day" }) || !outcome.reviewedBy.trim()) return false;
  if (election?.mandate?.status === "ongoing" && election.electedCandidateId === candidateId && !outcome.provisional) return false;
  if (outcome.legalDecision && !isCompleteOutcomeStage(outcome.legalDecision)) return false;
  if (outcome.implementation && !isCompleteOutcomeStage(outcome.implementation)) return false;
  if (outcome.observedResult && (!isNonEmptyLocalizedText(outcome.observedResult.summary) || !isNonEmptyLocalizedText(outcome.observedResult.unit) || !isValidPolicyDate(outcome.observedResult.period) || !isVerifiedPrimarySource(outcome.observedResult.source))) return false;
  if (outcome.objectiveResultGap && (!isNonEmptyLocalizedText(outcome.objectiveResultGap.summary) || outcome.objectiveResultGap.comparableIndicators !== true || !outcome.observedResult)) return false;
  if (["realized", "partially_realized", "modified", "abandoned"].includes(outcome.status) && !outcome.legalDecision && !outcome.implementation && !outcome.observedResult) return false;
  return true;
}

function isCompleteFinancialRecord(record: PresidentialFinancialRecord): boolean {
  if (!record.id || !record.aggregationKey.trim() || !["additive", "exclusive"].includes(record.aggregationMode) || !["investment", "spending_reduction", "tax_revenue", "other"].includes(record.instrument) || !Number.isFinite(record.amountMin) || (record.amountMax !== null && (!Number.isFinite(record.amountMax) || record.amountMax < record.amountMin)) || !record.currency.trim() || !Number.isInteger(record.priceYear) || !isValidPolicyDate(record.horizon) || !isNonEmptyLocalizedText(record.scope) || !["annual", "multiannual", "one_off", "unknown"].includes(record.cadence) || record.source.status !== "verified" || !record.source.url || !record.source.version || !["announced", "voted", "executed"].includes(record.status) || typeof record.isEstimate !== "boolean") return false;
  if (record.amountMin < 0 && (record.instrument !== "spending_reduction" || !record.budgetReductionBaseline || !isNonEmptyLocalizedText(record.budgetReductionBaseline))) return false;
  if (record.instrument === "spending_reduction" && record.amountMin < 0 && !record.budgetReductionBaseline) return false;
  if (record.isEstimate) {
    const method = record.estimateMethod;
    if (!method || !isNonEmptyLocalizedText(method.formula) || !isNonEmptyLocalizedText(method.variables) || !isNonEmptyLocalizedText(method.units) || !isNonEmptyLocalizedText(method.assumptions) || !isNonEmptyLocalizedText(method.references) || !isNonEmptyLocalizedText(method.exclusions) || !isNonEmptyLocalizedText(method.uncertainty)) return false;
  } else if (record.estimateMethod !== null) return false;
  return true;
}

export function getPresidentialElection(year: PresidentialElectionYear, corpus = PRESIDENTIAL_ENVIRONMENTAL_CORPUS): PresidentialElectionRecord | undefined {
  return corpus.elections.find((electionRecord) => electionRecord.year === year);
}

export function getPresidentialCandidates(year: PresidentialElectionYear, corpus = PRESIDENTIAL_ENVIRONMENTAL_CORPUS): PresidentialCandidateRecord[] {
  return corpus.candidates.filter((candidateRecord) => candidateRecord.electionYear === year);
}

export function getPresidentialCommitments(year?: PresidentialElectionYear, corpus = PRESIDENTIAL_ENVIRONMENTAL_CORPUS): PresidentialEnvironmentalCommitment[] {
  return corpus.commitments.filter((commitmentRecord) => year === undefined || commitmentRecord.electionYear === year);
}

export function getValidatedPresidentialCommitments(corpus = PRESIDENTIAL_ENVIRONMENTAL_CORPUS): PresidentialEnvironmentalCommitment[] {
  const validated = corpus.commitments.filter((commitmentRecord) => {
    try {
      assertPublishedContent(commitmentRecord.validation);
      return commitmentRecord.documentationStatus === "validated"
        && commitmentRecord.source.status === "verified"
        && Boolean(commitmentRecord.source.url)
        && isValidPolicyDate(commitmentRecord.deadline)
        && Boolean(commitmentRecord.lastCheckedAt)
        && isCompleteEnvironmentalAssessment(commitmentRecord.environmentalAssessment)
        && (!commitmentRecord.outcome || isCompletePresidentialOutcome(commitmentRecord.outcome, corpus.elections.find((election) => election.year === commitmentRecord.electionYear), commitmentRecord.candidateId))
        && new Set(commitmentRecord.financialRecords.map((record) => record.id)).size === commitmentRecord.financialRecords.length
        && commitmentRecord.financialRecords.every(isCompleteFinancialRecord);
    } catch {
      return false;
    }
  });
  const keyCounts = new Map<string, number>();
  for (const commitmentRecord of validated) keyCounts.set(commitmentRecord.deduplicationKey, (keyCounts.get(commitmentRecord.deduplicationKey) ?? 0) + 1);
  return validated.filter((commitmentRecord) => keyCounts.get(commitmentRecord.deduplicationKey) === 1);
}

function isCompleteEnvironmentalAssessment(assessment: PresidentialEnvironmentalAssessment | null): boolean {
  if (!assessment || !PRESIDENTIAL_ENVIRONMENTAL_CLASSIFICATIONS.includes(assessment.overallClassification) || !isNonEmptyLocalizedText(assessment.overallJustification) || !isValidPolicyDate({ value: assessment.reviewedAt, precision: "day" }) || !assessment.reviewedBy.trim() || !isNonEmptyLocalizedText(assessment.intent) || !isNonEmptyLocalizedText(assessment.expectedEffect)) return false;
  if (assessment.observedEffect !== null && !isNonEmptyLocalizedText(assessment.observedEffect)) return false;
  if (!PRESIDENTIAL_ENVIRONMENTAL_DOMAINS.every((domain) => assessment.domains[domain])) return false;
  const domainsValid = PRESIDENTIAL_ENVIRONMENTAL_DOMAINS.every((domain) => {
    const domainAssessment = assessment.domains[domain];
    if (!domainAssessment || !PRESIDENTIAL_ENVIRONMENTAL_CLASSIFICATIONS.includes(domainAssessment.classification) || !isNonEmptyLocalizedText(domainAssessment.justification) || !isNonEmptyLocalizedText(domainAssessment.mechanism) || !isNonEmptyLocalizedText(domainAssessment.hypotheses) || !isNonEmptyLocalizedText(domainAssessment.limitations) || !isNonEmptyLocalizedText(domainAssessment.uncertainties)) return false;
    return isVerifiedPrimarySource(domainAssessment.source) && ["limited", "moderate", "strong"].includes(domainAssessment.evidenceLevel);
  });
  if (!domainsValid) return false;
  const domainClassifications = new Set(PRESIDENTIAL_ENVIRONMENTAL_DOMAINS.map((domain) => assessment.domains[domain]!.classification));
  const expectedOverall = domainClassifications.has("undetermined") ? "undetermined" : domainClassifications.size > 1 ? "mixed" : [...domainClassifications][0];
  return assessment.overallClassification === expectedOverall;
}

export function getPublicPresidentialArchive(corpus = PRESIDENTIAL_ENVIRONMENTAL_CORPUS): PresidentialPublicArchive {
  const collectedByYear = Object.fromEntries(([2012, 2017, 2022, 2027] as PresidentialElectionYear[]).map((year) => {
    const collected = corpus.commitments.filter((commitment) => commitment.electionYear === year).length;
    const examined = corpus.commitments.filter((commitment) => commitment.electionYear === year && commitment.environmentalAssessment !== null).length;
    return [year, { examined, collected, missing: Math.max(0, collected - examined) }];
  })) as PresidentialPublicArchive["coverage"];
  return {
    elections: corpus.elections,
    candidates: corpus.candidates
      .filter((candidateRecord) => candidateRecord.status === "official")
      .map((candidateRecord) => {
        const publicCandidate = { ...candidateRecord };
        Reflect.deleteProperty(publicCandidate, "validation");
        return publicCandidate as PresidentialPublicCandidate;
      }),
    validatedCommitments: getValidatedPresidentialCommitments(corpus)
      .map((commitmentRecord) => {
        const publicCommitment = { ...commitmentRecord };
        Reflect.deleteProperty(publicCommitment, "validation");
        return publicCommitment as PresidentialPublicCommitment;
      }),
    coverage: collectedByYear,
  };
}
