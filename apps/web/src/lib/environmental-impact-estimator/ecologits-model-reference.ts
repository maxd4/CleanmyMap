import { ECOLOGITS_GIT_SHA, ECOLOGITS_VERSION, isParametersMoE, isRangeValue, models } from "@ecologits/ecologits.js";
import reception from "./ecologits-reception.json";
import type { AiModelArchitecture, AiModelRecord } from "./model-catalog";
import type { ScientificConfidenceLevel } from "./scientific-registry";

type EcoLogitsParameterValue = number | { readonly min: number; readonly max: number } | null;

type EcoLogitsArchitectureEvidence = {
  readonly type: "dense" | "moe";
  readonly activeParametersBillion: EcoLogitsParameterValue;
  readonly totalParametersBillion: EcoLogitsParameterValue;
  readonly qualification: "UPSTREAM_SCALAR" | "UPSTREAM_ESTIMATE";
  readonly confidence: ScientificConfidenceLevel;
  readonly warningCodes: readonly string[];
  readonly unit: "billion_parameters";
  readonly domain: "upstream_architectural_estimate_not_vendor_disclosure";
  readonly reviewedOn: string;
  readonly referenceVersion: string;
};

export type EcologitsReferenceProvenance = Readonly<{
  packageVersion: string;
  referenceVersion: string;
  releasedOn: string;
  unit: "billion_parameters";
  domain: "upstream_architectural_estimate_not_vendor_disclosure";
  confidence: ScientificConfidenceLevel;
  limitations: readonly string[];
}>;

export type EcologitsModelReferenceResolution =
  | { readonly status: "EXACT_SCALAR"; readonly architecture: AiModelArchitecture; readonly source: string; readonly sourceUrls: readonly string[]; readonly provenance: EcologitsReferenceProvenance }
  | {
      readonly status: "RANGE_OR_WARNING";
      readonly details: readonly string[];
      readonly source: string;
      readonly sourceUrls: readonly string[];
      readonly architecture: EcoLogitsArchitectureEvidence;
      readonly provenance: EcologitsReferenceProvenance;
    }
  | { readonly status: "UNAVAILABLE" };

export type EcologitsReferenceIdentity = {
  readonly provider: string;
  readonly name: string;
  readonly exactVersion?: boolean;
};

/** Use upstream deployment estimates only for an explicitly matching operator and model. */
export function resolveEcologitsDeployment(identity: EcologitsReferenceIdentity | undefined, operator: string | null | undefined) {
  if (!identity?.exactVersion || !operator) return null;
  const operators: Readonly<Record<string, string>> = { openai: "openai", anthropic: "anthropic", mistral: "mistralai",
    mistralai: "mistralai", google: "google_genai", google_genai: "google_genai", cohere: "cohere", huggingface_hub: "huggingface_hub" };
  if (operators[operator.trim().toLowerCase()] !== identity.provider) return null;
  const model = models.findModel(identity.provider, identity.name);
  const deployment = model?.deployment;
  if (!model || !deployment) return null;
  const tps = typeof deployment.tps === "number" && Number.isFinite(deployment.tps) && deployment.tps > 0 ? deployment.tps : null;
  const ttft = typeof deployment.ttft === "number" && Number.isFinite(deployment.ttft) && deployment.ttft >= 0 ? deployment.ttft : null;
  if (tps === null && ttft === null) return null;
  return { tps, ttft, id: `ecologits-deployment-${identity.provider}-${identity.name}`,
    version: `core-${ECOLOGITS_VERSION}`, source: `https://github.com/mlco2/ecologits/blob/${ECOLOGITS_GIT_SHA}/ecologits/data/models.json` };
}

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
  // EcoLogits' proprietary-model parameter figures are architectural estimates even when scalar.
  const confidence: ScientificConfidenceLevel = "LOW";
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
    confidence,
    warningCodes: upstream.warnings.map((warning) => warning.code),
    unit: "billion_parameters",
    domain: "upstream_architectural_estimate_not_vendor_disclosure",
    reviewedOn: reception.releaseDate,
    referenceVersion: reception.pythonVersion,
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
  const provenance: EcologitsReferenceProvenance = {
    packageVersion: reception.packageVersion,
    referenceVersion: reception.pythonVersion,
    releasedOn: reception.releaseDate,
    unit: "billion_parameters",
    domain: "upstream_architectural_estimate_not_vendor_disclosure",
    confidence,
    limitations: ["Estimations EcoLogits de l'architecture propriétaire; ne sont jamais des paramètres confirmés par le fournisseur.", ...details],
  };
  if (!exactUpstreamIdentity || activeScalar === null || totalScalar === null || details.length > 0 || (cmmArchitecture && !roundedMatch)) {
    if (activeScalar !== null && totalScalar !== null && !roundedMatch) details.push("Les valeurs amont ne correspondent pas aux valeurs CMM à la précision publiée; aucune substitution automatique.");
    if (!exactUpstreamIdentity) details.push("Correspondance de famille seulement : version amont non identique à la version CMM.");
    return { status: "RANGE_OR_WARNING", details, source, sourceUrls: upstream.sources, architecture: evidenceArchitecture, provenance: { ...provenance, limitations: ["Les intervalles ne sont pas des paramètres confirmés par le fournisseur.", ...details] } };
  }

  return {
    status: "EXACT_SCALAR",
    source,
    sourceUrls: upstream.sources,
    provenance,
    architecture: {
      type: values.type,
      activeParametersBillion: activeScalar,
      totalParametersBillion: totalScalar,
      isReasoningModel,
    },
  };
}
