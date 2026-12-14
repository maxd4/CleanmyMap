import { findAiModel, findAiModelArchitectureReference } from "./model-catalog";
import { resolveApplicationContextLimits, type AiApplicationId } from "./ai-application-context";
import type { AiModelContextLimits } from "./ai-model-context-limits-types";
export type { AiModelContextLimits } from "./ai-model-context-limits-types";

/** Resolve only official, versioned limits attached to the canonical model identity. */
export function findAiModelContextLimits(modelId: string | null | undefined): AiModelContextLimits | null {
  if (!modelId) return null;
  const reference = findAiModelArchitectureReference(modelId);
  if (reference?.contextLimits) return reference.contextLimits;
  const model = findAiModel(modelId);
  const referenceConfiguration = reference && "configuration" in reference ? reference.configuration : undefined;
  const configuration = model?.architecture.documentedConfiguration ?? referenceConfiguration;
  const cacheArchitecture = model?.architecture.cacheEnergyArchitecture;
  const contextWindowTokens = configuration?.contextLengthTokens ?? cacheArchitecture?.contextLengthTokens;
  if (!contextWindowTokens || contextWindowTokens < 1) return null;
  const source = cacheArchitecture?.source ?? model?.verifiableSources.find((url) => url.startsWith("https://"))
    ?? (reference && "source" in reference ? reference.source : undefined);
  const sourceVersion = configuration?.sourceVersion ?? cacheArchitecture?.sourceVersion
    ?? (reference && "version" in reference ? reference.version : undefined);
  const reviewedOn = configuration?.reviewedOn ?? cacheArchitecture?.reviewedOn
    ?? (reference && "reviewedOn" in reference ? reference.reviewedOn : undefined);
  if (!source || !sourceVersion || !reviewedOn) return null;
  return { modelVersion: model?.version ?? (reference && "version" in reference ? reference.version : undefined) ?? sourceVersion, contextWindowTokens,
    maxInputTokens: configuration?.maxInputTokens ?? cacheArchitecture?.maxInputTokens ?? null,
    maxOutputTokens: configuration?.maxOutputTokens ?? cacheArchitecture?.maxOutputTokens ?? null,
    scope: "MODEL_CARD", source, sourceVersion, reviewedOn,
    limitations: [...(configuration?.limitations ?? []), "A published model configuration limit is not evidence that a request filled this amount of context."] };
}

/** Shared model/application boundary used by both the estimator and its controls. */
export function resolveEffectiveAiModelContextLimits(modelId: string | null | undefined, application: AiApplicationId) {
  const { override } = resolveApplicationContextLimits(modelId ?? "", application);
  const model = findAiModelContextLimits(modelId);
  const modelCanApply = application === "api" && model?.scope !== "PROVIDER_DEPLOYMENT";
  const selected = override ?? (modelCanApply ? model : null);
  return {
    model,
    override,
    applicationBehavior: resolveApplicationContextLimits(modelId ?? "", application).policy?.behavior ?? "",
    contextWindowTokens: selected?.contextWindowTokens ?? null,
    maxInputTokens: selected?.maxInputTokens ?? null,
    maxOutputTokens: selected?.maxOutputTokens ?? null,
    source: override?.source ?? model?.source ?? null,
    sourceVersion: override?.sourceVersion ?? model?.sourceVersion ?? null,
    modelVersion: override?.modelVersion ?? model?.modelVersion ?? null,
    scope: override ? "APPLICATION_OVERRIDE" as const : model?.scope ?? "UNAVAILABLE" as const,
    applied: Boolean(override || (modelCanApply && model)),
  };
}
