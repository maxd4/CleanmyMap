export type PollutionScoreScope = "global" | "region";

export type PollutionScoreReference = {
  wastePerVolunteer: number | null;
  buttsPerVolunteer: number | null;
  wasteSourceCount: number;
  buttsSourceCount: number;
};

export type RegionalPollutionScoreReference = PollutionScoreReference & {
  countryCode: string;
  regionCode: string;
  regionName: string | null;
  eligibleActionCount: number;
};

export type PollutionScoreReferences = {
  global: PollutionScoreReference;
  regionalReferences?: Readonly<Record<string, RegionalPollutionScoreReference>>;
  /** Version of the maximum-reference calculation used by the projection. */
  formulaVersion?: string;
};

export type PollutionScoreBreakdown = {
  wasteScore: number | null;
  buttsScore: number | null;
  severityScore: number | null;
};

export type PollutionScoreInputs = {
  wasteKg?: number | null;
  /** Provenance carried for presentation; the score formula intentionally ignores it. */
  wasteMeasurementMethod?: import("@/lib/waste/measurement").ActionWasteMeasurementMethod | null;
  cigaretteButts?: number | null;
  volunteersCount?: number | null;
  durationMinutes?: number | null;
  actionType?: "action" | "spot" | "clean_place";
  status?: string | null;
  actionPhase?: string | null;
};

function clampScore(value: number): number {
  if (!Number.isFinite(value)) {
    return value === Number.POSITIVE_INFINITY ? 100 : 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isValidMetric(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value) && value >= 0;
}

function resolveVolunteerCount(inputs: PollutionScoreInputs): number | null {
  if (
    inputs.actionType === "action" &&
    (inputs.volunteersCount === null ||
      inputs.volunteersCount === undefined ||
      !Number.isInteger(inputs.volunteersCount) ||
      inputs.volunteersCount < 1 ||
      inputs.volunteersCount > 500)
  ) {
    return null;
  }

  if (!isValidMetric(inputs.volunteersCount) || inputs.volunteersCount === 0) {
    return 1;
  }
  return Math.trunc(inputs.volunteersCount);
}

function resolveReference(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function computeComponentScore(
  amount: number | null | undefined,
  volunteerCount: number | null,
  reference: number | null | undefined,
): number | null {
  if (!isValidMetric(amount) || volunteerCount === null) {
    return null;
  }
  const normalizedReference = resolveReference(reference);
  if (normalizedReference === null) {
    return null;
  }

  return clampScore((100 * (amount / volunteerCount)) / normalizedReference);
}

export function computePollutionScoresRelativeToReferences(
  inputs: PollutionScoreInputs,
  references?: PollutionScoreReference | null,
): PollutionScoreBreakdown {
  // The pre-77 scorer is a pure normalization helper. Population selection
  // belongs to the reference RPC/public map boundary, not to this calculation;
  // duration, entity type, status and phase are intentionally not score inputs.
  if (!references) {
    return { wasteScore: null, buttsScore: null, severityScore: null };
  }

  const volunteerCount = resolveVolunteerCount(inputs);
  const wasteScore = computeComponentScore(
    inputs.wasteKg,
    volunteerCount,
    references.wastePerVolunteer,
  );
  const buttsScore = computeComponentScore(
    inputs.cigaretteButts,
    volunteerCount,
    references.buttsPerVolunteer,
  );

  return {
    wasteScore,
    buttsScore,
    severityScore:
      wasteScore === null && buttsScore === null
        ? null
        : Math.max(wasteScore ?? 0, buttsScore ?? 0),
  };
}

/** Compatibility helper: without a versioned reference it deliberately stays unavailable. */
export function computePollutionScores(
  inputs: PollutionScoreInputs,
  references?: PollutionScoreReference | null,
): PollutionScoreBreakdown {
  return computePollutionScoresRelativeToReferences(inputs, references);
}
