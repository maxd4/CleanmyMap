import type {
  ActionFormalitiesFacts,
  ActionFormalitiesQualification,
  FormalityProcedureKind,
  FormalityRequirementStatus,
} from "./qualification";
import { snapshotFormalitiesFacts, type FormalitiesFactsSnapshot } from "./facts";

export type FormalitiesUserStatus = "not_started" | "prepared" | "sent" | "receipt_received" | "authorization_obtained" | "refused";
export type FormalitySendProof = {
  kind: "user_declared" | "official_confirmation";
  reference: string | null;
  recordedAt: string;
};

export type ActionFormalityProgress = {
  formalityId: string;
  userStatus: FormalitiesUserStatus;
  contentVersion: string;
  statusChangedAt: string | null;
  proof: FormalitySendProof | null;
  active: boolean;
  validForQualification: boolean;
  invalidatedAt: string | null;
};

export type ActionFormalitiesTrace = {
  qualifiedAt: string;
  rulesetVersion: string | null;
  officialSourceIds: string[];
  officialSources: Array<{
    id: string;
    url: string;
    authorityLevel: "municipal" | "police" | "national";
    verifiedOn: string;
  }>;
  verifiedOn: string | null;
  /** Versioned canonical representation of dependencies affecting venue/date rules. */
  actionDependencyFingerprint: string;
  /** Normalized persisted action location; used to retain territorial duties only during provider outages. */
  actionLocationFingerprint?: string | null;
  determiningFacts: FormalitiesFactsSnapshot;
  formalities: Array<{
    id: string;
    requirementStatus: FormalityRequirementStatus;
    procedureKind: FormalityProcedureKind;
    sourceId: string | null;
  }>;
};

const ACTION_DEPENDENCY_FINGERPRINT_VERSION = "canonical-v3" as const;

export function normalizeDependencyValue(value: string | null | undefined): string | null {
  const normalized = value?.trim() ?? "";
  return normalized.length > 0 ? normalized : null;
}

export function actionDependencyFingerprint(params: {
  locationLabel?: string | null;
  actionDate?: string | null;
  territoryFingerprint?: string | null;
  locationFingerprint?: string | null;
}): string {
  const territoryFingerprint = normalizeDependencyValue(params.territoryFingerprint);
  return `${ACTION_DEPENDENCY_FINGERPRINT_VERSION}:${JSON.stringify({
    territoryFingerprint,
    locationFingerprint: normalizeDependencyValue(params.locationFingerprint),
    locationLabel: territoryFingerprint === null
      ? normalizeDependencyValue(params.locationLabel)
      : null,
    actionDate: normalizeDependencyValue(params.actionDate),
  })}`;
}


export function actionDependencyTraceChanged(previousFingerprint: string, currentFingerprint: string): boolean {
  // FNV traces are intentionally never accepted as equivalent to the
  // canonical representation. The first read after this change requalifies
  // the workflow and persists the new trace.
  return previousFingerprint.startsWith("fnv1a-") || previousFingerprint !== currentFingerprint;
}


export function contentVersionForQualification(
  qualification: ActionFormalitiesQualification,
): string {
  return [
    qualification.schemaVersion,
    qualification.rulesetVersion ?? "unknown-ruleset",
    ...qualification.formalities
      .map((formality) => `${formality.id}:${formality.requirementStatus}:${formality.procedureKind}`)
      .sort((left, right) => left < right ? -1 : left > right ? 1 : 0),
  ].join("|");
}


export function buildTrace(
  qualification: ActionFormalitiesQualification,
  facts: ActionFormalitiesFacts,
  actionDependencies: {
    locationLabel?: string | null;
    actionDate?: string | null;
    territoryFingerprint?: string | null;
    locationFingerprint?: string | null;
  },
  now: string,
): ActionFormalitiesTrace {
  const sources = qualification.formalities.flatMap((formality) => [
    formality.source,
    ...formality.supportingSources,
  ]).filter((source) => source !== null);
  const verifiedOn = qualification.formalities
    .flatMap((formality) => [
      formality.source?.verifiedOn ?? null,
      ...formality.supportingSources.map((source) => source.verifiedOn),
    ])
    .find((value) => Boolean(value)) ?? null;

  return {
    qualifiedAt: now,
    rulesetVersion: qualification.rulesetVersion,
  officialSourceIds: [...new Set(sources.map((source) => source.id))],
    officialSources: [...new Map(
      sources.map((source) => [source.id, {
        id: source.id,
        url: source.url,
        authorityLevel: source.authorityLevel,
        verifiedOn: source.verifiedOn,
      }]),
    ).values()],
    verifiedOn,
    actionDependencyFingerprint: actionDependencyFingerprint(actionDependencies),
    actionLocationFingerprint: normalizeDependencyValue(actionDependencies.locationFingerprint),
    determiningFacts: snapshotFormalitiesFacts(facts),
    formalities: qualification.formalities.map((formality) => ({
      id: formality.id,
      requirementStatus: formality.requirementStatus,
      procedureKind: formality.procedureKind,
      sourceId: formality.source?.id ?? null,
    })),
  };
}


export function normalProgress(formalityId: string, contentVersion: string): ActionFormalityProgress {
  return {
    formalityId,
    userStatus: "not_started",
    contentVersion,
    statusChangedAt: null,
    proof: null,
    active: true,
    validForQualification: true,
    invalidatedAt: null,
  };
}
