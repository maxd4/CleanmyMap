import type { ContentValidationRecord } from "@/lib/content/content-validation";
import type { LocalizedText, PolicyDate } from "./environmental-policy-registry";

export type PresidentialElectionYear = 2012 | 2017 | 2022 | 2027;
export type PresidentialCandidateStatus = "official" | "not_published";
export type PresidentialCandidateDocumentationStatus = "not_collected" | "draft" | "reviewed_no_measure_identified" | "source_insufficient" | "validated";
export type PresidentialCommitmentDocumentationStatus = "not_collected" | "no_measure_identified_after_review" | "not_quantified" | "deadline_unspecified" | "source_insufficient" | "draft" | "validated";
export type PresidentialSourceType = "SOURCE_PRIMAIRE_OFFICIELLE" | "SOURCE_PRIMAIRE_ARCHIVEE" | "PRIMARY_ARCHIVED" | "PRIMARY_PARTY_PROGRAM" | "DISCOURS_OFFICIEL" | "SOURCE_SECONDAIRE" | "EN_ATTENTE_DE_PREUVE";
export type PresidentialSourceStatus = "verified" | "needs_review" | "insufficient" | "missing";
export type PresidentialDocumentNature = "candidate_list" | "election_result" | "programme" | "profession_de_foi" | "speech" | "proposal" | "secondary_summary" | "unknown";
export type PresidentialHistoryAction = "first_collected" | "substantive_amendment" | "withdrawn" | "rechecked";
export type PresidentialCommitmentFollowUpStatus = "realized" | "partially_realized" | "in_progress" | "modified" | "abandoned" | "not_documented";
export type PresidentialPolicyIdentityStatus = "confirmed" | "not_confirmed" | "not_applicable";
export type PresidentialFinancialInstrument = "investment" | "spending_reduction" | "tax_revenue" | "other";
export type PresidentialFinancialStatus = "announced" | "voted" | "executed";
export type PresidentialFinancialCadence = "annual" | "multiannual" | "one_off" | "unknown";
export type PresidentialFinancialAggregationMode = "additive" | "exclusive";
export type PresidentialComparisonView = "theme" | "candidate" | "charts";
export type PresidentialMandateStatus = "completed" | "ongoing";
export type PresidentialEnvironmentalClassification = "favorable" | "unfavorable" | "mixed" | "neutral" | "undetermined";
export type PresidentialEnvironmentalDomain = "climate" | "biodiversity" | "water" | "pollution" | "resources" | "waste";
export type PresidentialAssessmentEvidenceLevel = "limited" | "moderate" | "strong";


export type PresidentialEnvironmentalDomainAssessment = {
  classification: PresidentialEnvironmentalClassification;
  source: PresidentialSource;
  justification: LocalizedText;
  mechanism: LocalizedText;
  hypotheses: LocalizedText;
  limitations: LocalizedText;
  uncertainties: LocalizedText;
  evidenceLevel: PresidentialAssessmentEvidenceLevel;
};

export type PresidentialEnvironmentalAssessment = {
  overallClassification: PresidentialEnvironmentalClassification;
  overallJustification: LocalizedText;
  intent: LocalizedText;
  expectedEffect: LocalizedText;
  observedEffect: LocalizedText | null;
  reviewedAt: string;
  reviewedBy: string;
  domains: Partial<Record<PresidentialEnvironmentalDomain, PresidentialEnvironmentalDomainAssessment>>;
};

export type PresidentialOutcomeStage = {
  summary: LocalizedText;
  date: PolicyDate;
  institution: LocalizedText;
  source: PresidentialSource;
  budgetOrAmount: LocalizedText | null;
  policyId: string | null;
  policyIdentity: PresidentialPolicyIdentityStatus;
};

export type PresidentialObservedResult = {
  summary: LocalizedText;
  unit: LocalizedText;
  period: PolicyDate;
  source: PresidentialSource;
};

export type PresidentialCommitmentOutcome = {
  status: PresidentialCommitmentFollowUpStatus;
  provisional: boolean;
  objective: LocalizedText;
  objectiveQuantity: LocalizedText | null;
  initialDeadline: PolicyDate;
  legalDecision: PresidentialOutcomeStage | null;
  implementation: PresidentialOutcomeStage | null;
  observedResult: PresidentialObservedResult | null;
  objectiveResultGap: { summary: LocalizedText; comparableIndicators: boolean } | null;
  externalFactors: LocalizedText;
  hypotheses: LocalizedText;
  causalAttributionLimits: LocalizedText;
  limitations: LocalizedText;
  reviewedAt: string;
  reviewedBy: string;
};

export type PresidentialFinancialEstimateMethod = {
  formula: LocalizedText;
  variables: LocalizedText;
  units: LocalizedText;
  assumptions: LocalizedText;
  references: LocalizedText;
  exclusions: LocalizedText;
  uncertainty: LocalizedText;
};

export type PresidentialFinancialRecord = {
  id: string;
  aggregationKey: string;
  aggregationMode: PresidentialFinancialAggregationMode;
  instrument: PresidentialFinancialInstrument;
  amountMin: number;
  amountMax: number | null;
  currency: string;
  priceYear: number;
  horizon: PolicyDate;
  scope: LocalizedText;
  cadence: PresidentialFinancialCadence;
  source: PresidentialSource;
  status: PresidentialFinancialStatus;
  isEstimate: boolean;
  estimateMethod: PresidentialFinancialEstimateMethod | null;
  budgetReductionBaseline: LocalizedText | null;
};

export type PresidentialMandatePeriod = {
  start: PolicyDate;
  end: PolicyDate;
  status: PresidentialMandateStatus;
};

export type PresidentialSource = {
  type: PresidentialSourceType;
  status: PresidentialSourceStatus;
  name: LocalizedText;
  url: string | null;
  documentNature: PresidentialDocumentNature;
  version: string;
  publishedAt: PolicyDate;
  page: number | null;
  checkedAt: string | null;
  note: LocalizedText;
};

export type PresidentialCandidateRecord = {
  id: string;
  electionYear: PresidentialElectionYear;
  name: LocalizedText;
  partyOrCoalition: string;
  status: PresidentialCandidateStatus;
  documentationStatus: PresidentialCandidateDocumentationStatus;
  candidateListSource: PresidentialSource;
  validation: ContentValidationRecord;
};

export type PresidentialElectionRecord = {
  year: PresidentialElectionYear;
  label: LocalizedText;
  candidateListStatus: "official_list" | "not_published";
  candidateListSource: PresidentialSource;
  resultSource: PresidentialSource | null;
  secondRoundDate: PolicyDate | null;
  resultProclamationDate: PolicyDate | null;
  resultProclamationSource: PresidentialSource | null;
  electedCandidateId: string | null;
  mandate: PresidentialMandatePeriod | null;
  candidateIds: string[];
};

export type PresidentialCommitmentVersion = {
  id: string;
  recordedAt: string;
  sourceVersion: string;
  changeNote: LocalizedText;
};

export type PresidentialCommitmentHistoryEntry = {
  id: string;
  recordedAt: string;
  action: PresidentialHistoryAction;
  sourceVersion: string;
  note: LocalizedText;
};

export type PresidentialEnvironmentalCommitment = {
  id: string;
  electionYear: PresidentialElectionYear;
  candidateId: string;
  candidateName: LocalizedText;
  partyOrCoalition: string;
  theme: LocalizedText;
  formulationAttributed: LocalizedText;
  source: PresidentialSource;
  deadline: PolicyDate;
  announcedUnits: string | null;
  mechanism: LocalizedText;
  limitations: LocalizedText[];
  followUpStatus: PresidentialCommitmentFollowUpStatus;
  firstCollectedAt: string;
  lastCheckedAt: string | null;
  documentationStatus: PresidentialCommitmentDocumentationStatus;
  versions: PresidentialCommitmentVersion[];
  history: PresidentialCommitmentHistoryEntry[];
  deduplicationKey: string;
  environmentalAssessment: PresidentialEnvironmentalAssessment | null;
  outcome: PresidentialCommitmentOutcome | null;
  financialRecords: PresidentialFinancialRecord[];
  validation: ContentValidationRecord;
};

export type PresidentialEnvironmentalCorpus = {
  elections: PresidentialElectionRecord[];
  candidates: PresidentialCandidateRecord[];
  commitments: PresidentialEnvironmentalCommitment[];
};

export type PresidentialPublicCandidate = Omit<PresidentialCandidateRecord, "validation">;
export type PresidentialPublicCommitment = Omit<PresidentialEnvironmentalCommitment, "validation">;
export type PresidentialPublicArchive = {
  elections: PresidentialElectionRecord[];
  candidates: PresidentialPublicCandidate[];
  validatedCommitments: PresidentialPublicCommitment[];
  coverage: Record<PresidentialElectionYear, { examined: number; collected: number; missing: number }>;
};
