"use client";

import {
  COLLECTION_PROFILES,
  type CollectionProfileId,
} from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import type { Metric } from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import { useAiCollectionScenarioCalculations } from "./ai-collection-scenario-calculations";
import {
  parseOptionalNonNegative,
  useAiCollectionScenarioForm,
} from "./ai-collection-scenario-form";
import type { FormProps } from "./ai-collection-scenario-form";

function statusLabel(status: string, isFrench: boolean): string {
  const fr: Record<string, string> = {
    FEASIBLE_SCENARIO: "Scénario réalisable",
    INFEASIBLE: "Objectif impossible avec ce mécanisme",
    UNKNOWN: "Données insuffisantes",
    DISABLED: "Objectif désactivé",
    OVER_BUDGET: "Plafond de temps dépassé",
    NOT_FOUND: "Aucune position connue ne satisfait les contraintes",
    HAS_FEASIBLE_POSITION: "Positions réalisables disponibles",
    NO_FEASIBLE_POSITION: "Aucune position réalisable",
    UNRESOLVED: "Résultat incomplet",
  };
  const en: Record<string, string> = {
    FEASIBLE_SCENARIO: "Feasible scenario",
    INFEASIBLE: "Goal is impossible with this mechanism",
    UNKNOWN: "Insufficient data",
    DISABLED: "Goal disabled",
    OVER_BUDGET: "Time cap exceeded",
    NOT_FOUND: "No known position satisfies the constraints",
    HAS_FEASIBLE_POSITION: "Feasible positions available",
    NO_FEASIBLE_POSITION: "No feasible position",
    UNRESOLVED: "Incomplete result",
  };
  return (isFrench ? fr : en)[status] ?? status;
}

export function useAiCollectionScenarioController({
  carbonTargetKgCo2e,
  cloudEstimate,
  isFrench,
  compact,
}: FormProps & { compact: boolean }) {
  const form = useAiCollectionScenarioForm({
    carbonTargetKgCo2e,
    cloudEstimate,
    isFrench,
  });
  const calculation = useAiCollectionScenarioCalculations({
    carbonTargetKgCo2e,
    compact,
    form,
  });
  const { fr, words, profileId, optimizationMode, parsedCap } = form;
  const { input, result, illustrativePosition, sensitivity } = calculation;
  const number = (value: number | null | undefined, digits = 2) =>
    value == null
      ? "NA"
      : new Intl.NumberFormat(fr ? "fr-FR" : "en-US", {
          maximumFractionDigits: digits,
        }).format(value);
  const independentStatus = (metric: Metric, status: string | undefined) =>
    statusLabel(
      status ??
        (input?.targets[metric].mode === "DISABLED" ? "DISABLED" : "UNKNOWN"),
      fr,
    );
  const profileDisplayName = (profileId: CollectionProfileId) => {
    const profile = COLLECTION_PROFILES.find((item) => item.id === profileId);
    return fr
      ? (profile?.label ?? profileId)
      : profileId === "butts-dominant"
        ? "Butt-dominant"
        : profileId === "waste-dominant"
          ? "Waste-dominant"
          : "Central";
  };
  const sensitivityLabels: Record<string, string> = fr
    ? {
        hours: "Heures-personne",
        mass: "Masse collectée",
        butts: "Mégots",
        carbon: "Carbone comparatif",
        water: "Eau ACV",
        fossilEnergy: "Énergie fossile",
      }
    : {
        hours: "Person-hours",
        mass: "Collected mass",
        butts: "Cigarette butts",
        carbon: "Comparative carbon",
        water: "LCA water",
        fossilEnergy: "Fossil energy",
      };
  const sensitivityReasonLabel = (reason: string | null) =>
    reason === "SCIENTIFIC_BOUNDARY_INCOMPATIBLE"
      ? fr
        ? "Frontière scientifique incompatible"
        : "Incompatible scientific boundary"
      : reason === "UNKNOWN_OR_NON_FINITE"
        ? fr
          ? "Valeur inconnue"
          : "Unknown value"
        : reason === "ZERO_BASELINE"
          ? fr
            ? "Référence centrale nulle"
            : "Zero central baseline"
          : reason === "STATUS_CHANGED"
            ? fr
              ? "Faisabilité modifiée"
              : "Feasibility changed"
            : reason === "NO_VARIATION"
              ? fr
                ? "Aucune variation"
                : "No variation"
              : reason === "INCOMPLETE_SENSITIVITY"
                ? fr
                  ? "Sensibilité incomplète"
                  : "Incomplete sensitivity"
                : (reason ?? "");
  const invalidConfiguration =
    !form.capValid ||
    !form.buttsValid ||
    !form.buttRouteSharesValid ||
    !form.parametersValid ||
    (!form.useReferenceComposition &&
      (!form.compositionValid || !form.destinationFractionsValid));
  const invalidAdditionalClimate = Object.values(form.additionalClimate).some(
    (value) => parseOptionalNonNegative(value) === undefined,
  );
  const unsafeConfiguration =
    !form.compositionSafe || (form.hasGlassMass && !form.safeHandlingConfirmed);
  return {
    fr,
    words,
    number,
    statusLabel,
    setupFields: { ...form, number },
    configurationFields: {
      ...form,
      number,
      invalidConfiguration,
      invalidAdditionalClimate,
      unsafeConfiguration,
    },
    resultFields: {
      fr,
      words,
      result,
      statusLabel,
      profileDisplayName,
      profileId,
      independentStatus,
      sensitivity,
      sensitivityLabels,
      sensitivityReasonLabel,
      number,
      optimizationMode,
      parsedCap,
    },
    input,
    recyclingSettings: form.recyclingSettings,
    recyclingEnabled: form.recyclingEnabled,
    carbonEnabled: form.carbonEnabled,
    franceCarbonTarget: form.franceCarbonTarget,
    householdDestination: form.householdDestination,
    result,
    illustrativePosition,
  };
}
