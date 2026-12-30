import {
  isCigaretteButtsLotResultStructurallyValid,
  type ActionCigaretteButtsMeasurements,
  type CigaretteButtsLotInput,
  type CigaretteButtsLotsSummary,
} from "./cigarette-butts-engine";

export function isPersistedCigaretteButtsLotSnapshotForInputs(
  lots: CigaretteButtsLotInput[],
  persisted:
    | Pick<
        ActionCigaretteButtsMeasurements,
        "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
      >
    | undefined,
): persisted is Required<
  Pick<
    ActionCigaretteButtsMeasurements,
    "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
  >
> {
  const results = persisted?.cigaretteButtsLotResults;
  const summary = persisted?.cigaretteButtsLotsSummary;
  if (!results || !summary || results.length !== lots.length) return false;
  if (!isValidLotSummary(summary)) return false;
  return areLotResultsValid(lots, results);
}

function isValidLotSummary(summary: CigaretteButtsLotsSummary): boolean {
  const countsAreValid =
    Number.isFinite(summary.totalCount) && summary.totalCount >= 0;
  const measuredMassIsValid =
    Number.isFinite(summary.measuredMassKg) && summary.measuredMassKg >= 0;
  const totalMassIsValid =
    summary.totalMassKg === null ||
    (Number.isFinite(summary.totalMassKg) && summary.totalMassKg >= 0);
  const estimatedMassIsValid =
    summary.estimatedMassKg === null ||
    (Number.isFinite(summary.estimatedMassKg) && summary.estimatedMassKg >= 0);
  return (
    countsAreValid &&
    measuredMassIsValid &&
    totalMassIsValid &&
    estimatedMassIsValid
  );
}

function areLotResultsValid(
  lots: CigaretteButtsLotInput[],
  results: NonNullable<
    ActionCigaretteButtsMeasurements["cigaretteButtsLotResults"]
  >,
): boolean {
  return lots.every((lot, index) => {
    const result = results[index];
    if (!result) return false;
    return isCigaretteButtsLotResultStructurallyValid(lot, result);
  });
}
