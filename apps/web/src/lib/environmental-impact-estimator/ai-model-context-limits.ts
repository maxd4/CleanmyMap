import { findAiModel, findAiModelArchitectureReference } from "./model-catalog";
import type { AiModelContextLimits } from "./ai-model-context-limits-types";
export type { AiModelContextLimits } from "./ai-model-context-limits-types";

/** Resolve only official, versioned limits attached to the canonical model identity. */
export function findAiModelContextLimits(modelId: string | null | undefined): AiModelContextLimits | null {
  if (!modelId) return null;
  const reference = findAiModelArchitectureReference(modelId);
  if (reference?.contextLimits) return reference.contextLimits;
  const model = findAiModel(modelId);
  const configuration = model?.architecture.documentedConfiguration;
  const cacheArchitecture = model?.architecture.cacheEnergyArchitecture;
  const contextWindowTokens = configuration?.contextLengthTokens ?? cacheArchitecture?.contextLengthTokens;
  if (!model || !contextWindowTokens || contextWindowTokens < 1) return null;
  const source = cacheArchitecture?.source ?? model.verifiableSources.find((url) => url.startsWith("https://"));
  const sourceVersion = configuration?.sourceVersion ?? cacheArchitecture?.sourceVersion;
  const reviewedOn = configuration?.reviewedOn ?? cacheArchitecture?.reviewedOn;
  if (!source || !sourceVersion || !reviewedOn) return null;
  return { modelVersion: model.version, contextWindowTokens,
    maxInputTokens: configuration?.maxInputTokens ?? cacheArchitecture?.maxInputTokens ?? null,
    maxOutputTokens: configuration?.maxOutputTokens ?? cacheArchitecture?.maxOutputTokens ?? null,
    scope: "MODEL_CARD", source, sourceVersion, reviewedOn,
    limitations: [...(configuration?.limitations ?? []), "A published model configuration limit is not evidence that a request filled this amount of context."] };
}
