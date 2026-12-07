import { ECOLOGITS_VERSION, isParametersMoE, isRangeValue, models } from "@ecologits/ecologits.js";
import type { AiModelArchitecture, AiModelRecord } from "./model-catalog";

export type EcoLogitsParameterValue = number | { readonly min: number; readonly max: number } | null;

export type EcoLogitsArchitectureEvidence = {
  readonly type: "dense" | "moe";
  readonly activeParametersBillion: EcoLogitsParameterValue;
  readonly totalParametersBillion: EcoLogitsParameterValue;
  readonly qualification: "UPSTREAM_SCALAR" | "UPSTREAM_ESTIMATE";
  readonly warningCodes: readonly string[];
};

/** Native reasoning labels are caller-supplied metadata, never energy coefficients. */
export type NativeReasoningSetting = {
  readonly provider: string;
  readonly modelId: string;
  readonly value: string;
  readonly source: string;
  readonly qualification: "DOCUMENTED" | "OBSERVED_NEEDS_API_CHECK" | "UNVERIFIED";
};

export type TokenUsageRequest = {
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Reasoning tokens are already part of outputTokens. */
  readonly reasoningTokens?: number;
  /** Cached tokens are already part of inputTokens. */
  readonly cachedInputTokens?: number;
};

/** Equivalence remains a research record until its evidence is explicitly validated. */
export type ModelEquivalenceCandidate = {
  readonly sourceModelId: string;
  readonly comparisonModelId: string;
  readonly evidence: readonly string[];
  readonly qualification: "UNVALIDATED" | "VALIDATED";
};

export type TokenAggregateScenario =
  | { readonly kind: "OBSERVED_REQUESTS"; readonly requests: readonly TokenUsageRequest[] }
  | {
      readonly kind: "SIMULATED_DISTRIBUTION";
      readonly requestCount: number;
      readonly requestProfiles: readonly { readonly count: number; readonly usage: TokenUsageRequest }[];
      readonly qualification: "ASSUMPTION";
    };

export type EcologitsModelReferenceResolution =
  | { readonly status: "EXACT_SCALAR"; readonly architecture: AiModelArchitecture; readonly source: string }
  | {
      readonly status: "RANGE_OR_WARNING";
      readonly details: readonly string[];
      readonly source: string;
      readonly architecture: EcoLogitsArchitectureEvidence;
    }
  | { readonly status: "UNAVAILABLE" };

export type EcologitsReferenceIdentity = {
  readonly provider: string;
  readonly name: string;
  readonly exactVersion?: boolean;
};

function valueDescription(value: number | { min: number; max: number }): string {
  return typeof value === "number" ? `${value}B` : `${value.min}–${value.max}B`;
}

/** Resolve only explicit upstream identities. Ranges and warnings remain qualified context, never scalar inputs. */
export function resolveEcologitsModelReference(
  record: AiModelRecord,
): EcologitsModelReferenceResolution {
  return resolveEcologitsReferenceIdentity(record.ecologitsReference, record.architecture.isReasoningModel, record.architecture);
}

export function resolveEcologitsReferenceIdentity(
  identity?: EcologitsReferenceIdentity,
  isReasoningModel = false,
  cmmArchitecture?: AiModelArchitecture,
): EcologitsModelReferenceResolution {
  if (!identity) return { status: "UNAVAILABLE" };

  const upstream = models.findModel(identity.provider, identity.name);
  if (!upstream) return { status: "UNAVAILABLE" };

  const source = `EcoLogits ${ECOLOGITS_VERSION} via @ecologits/ecologits.js: ${upstream.provider}/${upstream.name}`;
  const details = upstream.warnings.map((warning) => `${warning.code}: ${warning.message}`);
  const architecture = upstream.architecture;
  const values = isParametersMoE(architecture.parameters)
    ? { active: architecture.parameters.active, total: architecture.parameters.total, type: "moe" as const }
    : { active: architecture.parameters, total: architecture.parameters, type: "dense" as const };
  const evidenceArchitecture: EcoLogitsArchitectureEvidence = {
    type: values.type,
    activeParametersBillion: isRangeValue(values.active)
      ? { min: values.active.min, max: values.active.max }
      : values.active,
    totalParametersBillion: isRangeValue(values.total)
      ? { min: values.total.min, max: values.total.max }
      : values.total,
    qualification: isRangeValue(values.active) || isRangeValue(values.total)
      ? "UPSTREAM_ESTIMATE"
      : "UPSTREAM_SCALAR",
    warningCodes: upstream.warnings.map((warning) => warning.code),
  };

  if (isRangeValue(values.active)) details.push(`Paramètres actifs estimés: ${valueDescription(values.active)} (intervalle EcoLogits, pas une valeur observée).`);
  if (isRangeValue(values.total)) details.push(`Paramètres totaux estimés: ${valueDescription(values.total)} (intervalle EcoLogits, pas une valeur observée).`);

  const activeScalar = typeof values.active === "number" ? values.active : null;
  const totalScalar = typeof values.total === "number" ? values.total : null;
  const roundedMatch = activeScalar !== null && totalScalar !== null && cmmArchitecture !== undefined &&
    values.type === cmmArchitecture.type &&
    Math.abs(activeScalar - (cmmArchitecture.activeParametersBillion ?? Number.NaN)) < 0.01 &&
    Math.abs(totalScalar - (cmmArchitecture.totalParametersBillion ?? Number.NaN)) < 0.01;
  const exactUpstreamIdentity = identity.exactVersion === true;
  if (!exactUpstreamIdentity || activeScalar === null || totalScalar === null || details.length > 0 || (cmmArchitecture && !roundedMatch)) {
    if (activeScalar !== null && totalScalar !== null && !roundedMatch) details.push("Les valeurs amont ne correspondent pas aux valeurs CMM à la précision publiée; aucune substitution automatique.");
    if (!exactUpstreamIdentity) details.push("Correspondance de famille seulement : version amont non identique à la version CMM.");
    return { status: "RANGE_OR_WARNING", details, source, architecture: evidenceArchitecture };
  }

  return {
    status: "EXACT_SCALAR",
    source,
    architecture: {
      type: values.type,
      activeParametersBillion: activeScalar,
      totalParametersBillion: totalScalar,
      isReasoningModel,
    },
  };
}
