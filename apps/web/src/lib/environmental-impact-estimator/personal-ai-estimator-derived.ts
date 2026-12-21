import type { PersonalAiFootprintEstimate, PersonalAiFootprintInput } from "./personal-ai-estimator.types";
import { ANTI_DOUBLE_COUNTING_RULES, type MultimodalCategory } from "./scientific-registry";
import { roundPhysicalOutput } from "./physical-rounding";

/** Coverage follows the effective physical result, including after a method change. */
export function resolvePersonalAiModalityCoverage(totals: PersonalAiFootprintEstimate["physicalTotals"],
  nonCalculableDeclaredModalities: MultimodalCategory[]): PersonalAiFootprintEstimate["modalityCoverage"] {
  const hasText = totals.itEnergyKwh !== null || totals.facilityEnergyKwh !== null || totals.localWallEnergyKwh != null;
  return {
    status: hasText ? nonCalculableDeclaredModalities.length ? "PARTIAL_MULTIMODAL" : "TEXT_ONLY" : "NONE",
    calculableModalities: hasText ? ["text"] : [],
    nonCalculableDeclaredModalities,
    coversAllDeclaredActivity: hasText && nonCalculableDeclaredModalities.length === 0,
  };
}

export function resolveMarketBasedDisclosure(
  input: PersonalAiFootprintInput,
  facilityEnergyKwh: number | null,
  notes: string[],
): PersonalAiFootprintEstimate["marketBasedDisclosure"] {
  if (!input.marketBasedDeclaration) return undefined;
  const claimedFactor = input.marketBasedDeclaration.claimedKgCo2ePerKwh;
  const claimedKgCo2e =
    facilityEnergyKwh !== null && typeof claimedFactor === "number"
      ? roundPhysicalOutput(facilityEnergyKwh * claimedFactor)
      : null;
  notes.push("Divulgation contractuelle (market-based) enregistrée séparément de la réalité physique du réseau électrique local (location-based).");
  return {
    isReported: true,
    claimedKgCo2e,
    note: input.marketBasedDeclaration.providerCertificateNote ?? "Déclaration contractuelle fournie par l'opérateur.",
  };
}

export function evaluateAntiDoubleCountingCompliance(params: {
  input: PersonalAiFootprintInput;
  totals: PersonalAiFootprintEstimate["physicalTotals"];
  hasTextActivity: boolean;
}): PersonalAiFootprintEstimate["antiDoubleCountingCompliance"] {
  const { input, totals, hasTextActivity } = params;
  const hasEnergy = totals.facilityEnergyKwh !== null;
  const hasOperationalCo2e = totals.operationalKgCo2e !== null;
  const hasDirectWater = totals.directWaterLiters !== null;
  const hasIndirectWater = totals.indirectWaterLiters !== null;
  const hasLcaOrEmbodied = totals.embodiedKgCo2e !== null || totals.partialLcaKgCo2e !== null;
  const hasDuration = typeof input.measuredDurationSeconds === "number" && input.measuredDurationSeconds > 0;
  const check = (id: string, status: "ENFORCED" | "NOT_APPLICABLE" | "UNVERIFIABLE_EXTERNAL", reason: string) => ({ id, status, reason });

  const ruleEvaluations = ANTI_DOUBLE_COUNTING_RULES.map((rule) => {
    switch (rule.id) {
      case "NO_IT_FACILITY_DOUBLE_COUNT":
        return hasEnergy
          ? check(rule.id, "ENFORCED", "PUE appliqué à l'énergie IT sans additionner E_IT et E_facility.")
          : check(rule.id, "NOT_APPLICABLE", "Aucune énergie physique calculée pour cette requête.");
      case "NO_WATER_DOUBLE_COUNT":
        if (!hasDirectWater && !hasIndirectWater) return check(rule.id, "NOT_APPLICABLE", "Aucun poste d'eau physique calculé pour cette requête.");
        if (hasDirectWater && hasIndirectWater) {
          return check(rule.id, "UNVERIFIABLE_EXTERNAL", "Eau directe (WUE opérateur) et eau indirecte (proxy réseau US) affichées séparément, mais l'absence de recoupement dans le WUE déclaré par l'opérateur n'est pas vérifiable localement.");
        }
        return check(rule.id, "ENFORCED", "Un seul poste hydrique calculé sans double imputation directe/indirecte.");
      case "NO_ACV_EMBODIED_DOUBLE_COUNT":
        return hasLcaOrEmbodied
          ? check(rule.id, "ENFORCED", "Une seule branche d'impact incorporé/ACV appliquée (EcoLogits ou majoration partielle +30 %, jamais cumulées).")
          : check(rule.id, "NOT_APPLICABLE", "Aucun poste ACV/incorporé calculé pour cette requête.");
      case "NO_CROSS_SCOPE_DOUBLE_COUNT":
        return check(rule.id, "UNVERIFIABLE_EXTERNAL", "Le calcul est cloisonné dans PERSONAL_AI_USAGE, mais l'absence de comptage parallèle dans des bilans externes CleanMyMap ne peut pas être vérifiée dans ce module.");
      case "NO_TOKEN_TIME_DOUBLE_COUNT":
        return hasTextActivity || hasDuration
          ? check(rule.id, "ENFORCED", "Aucune addition d'une énergie par tokens et d'une énergie par durée sur une même charge.")
          : check(rule.id, "NOT_APPLICABLE", "Aucune charge texte ou durée mesurée déclarée.");
      case "NO_REVERSE_CO2_TO_KWH":
        return hasOperationalCo2e
          ? check(rule.id, "ENFORCED", "Conversion unidirectionnelle stricte kWh -> kgCO2e uniquement.")
          : check(rule.id, "NOT_APPLICABLE", "Aucune émission opérationnelle calculée.");
    }
  });

  const verifiedRules = ruleEvaluations.filter((item) => item.status === "ENFORCED").map((item) => item.id);
  const notApplicableRules = ruleEvaluations.filter((item) => item.status === "NOT_APPLICABLE").map((item) => item.id);
  const unverifiableLimits = ruleEvaluations.filter((item) => item.status === "UNVERIFIABLE_EXTERNAL").map((item) => item.id);
  const status = unverifiableLimits.length > 0
    ? verifiedRules.length > 0 ? "PARTIAL" as const : "UNPROVEN" as const
    : "VERIFIED" as const;

  return {
    status,
    compliant: status === "VERIFIED",
    verifiedRules,
    notApplicableRules,
    unverifiableLimits,
    ruleEvaluations,
  };
}
