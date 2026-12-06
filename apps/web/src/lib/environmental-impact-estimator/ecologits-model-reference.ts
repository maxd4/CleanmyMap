import { isParametersMoE, isRangeValue, models } from "@ecologits/ecologits.js";
import type { AiModelArchitecture, AiModelRecord } from "./model-catalog";

export type EcologitsModelReferenceResolution =
  | { readonly status: "EXACT_SCALAR"; readonly architecture: AiModelArchitecture; readonly source: string }
  | { readonly status: "RANGE_OR_WARNING"; readonly details: readonly string[]; readonly source: string }
  | { readonly status: "UNAVAILABLE" };

function valueDescription(value: number | { min: number; max: number }): string {
  return typeof value === "number" ? `${value}B` : `${value.min}–${value.max}B`;
}

/** Resolve only explicit upstream identities. Ranges and warnings remain qualified context, never scalar inputs. */
export function resolveEcologitsModelReference(
  record: AiModelRecord,
): EcologitsModelReferenceResolution {
  const identity = record.ecologitsReference;
  if (!identity) return { status: "UNAVAILABLE" };

  const upstream = models.findModel(identity.provider, identity.name);
  if (!upstream) return { status: "UNAVAILABLE" };

  const source = `@ecologits/ecologits.js@3.0.0: ${upstream.provider}/${upstream.name}`;
  const details = upstream.warnings.map((warning) => `${warning.code}: ${warning.message}`);
  const architecture = upstream.architecture;
  const values = isParametersMoE(architecture.parameters)
    ? { active: architecture.parameters.active, total: architecture.parameters.total, type: "moe" as const }
    : { active: architecture.parameters, total: architecture.parameters, type: "dense" as const };

  if (isRangeValue(values.active)) details.push(`Paramètres actifs estimés: ${valueDescription(values.active)} (intervalle EcoLogits, pas une valeur observée).`);
  if (isRangeValue(values.total)) details.push(`Paramètres totaux estimés: ${valueDescription(values.total)} (intervalle EcoLogits, pas une valeur observée).`);

  const activeScalar = typeof values.active === "number" ? values.active : null;
  const totalScalar = typeof values.total === "number" ? values.total : null;
  const roundedMatch = activeScalar !== null && totalScalar !== null &&
    architecture.type === record.architecture.type &&
    Math.abs(activeScalar - (record.architecture.activeParametersBillion ?? Number.NaN)) < 0.01 &&
    Math.abs(totalScalar - (record.architecture.totalParametersBillion ?? Number.NaN)) < 0.01;
  if (!identity.exactVersion || activeScalar === null || totalScalar === null || details.length > 0 || !roundedMatch) {
    if (activeScalar !== null && totalScalar !== null && !roundedMatch) details.push("Les valeurs amont ne correspondent pas aux valeurs CMM à la précision publiée; aucune substitution automatique.");
    if (!identity.exactVersion) details.push("Correspondance de famille seulement : version amont non identique à la version CMM.");
    return { status: "RANGE_OR_WARNING", details, source };
  }

  return {
    status: "EXACT_SCALAR",
    source,
    architecture: {
      type: values.type,
      activeParametersBillion: activeScalar,
      totalParametersBillion: totalScalar,
      isReasoningModel: record.architecture.isReasoningModel,
    },
  };
}
