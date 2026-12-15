import type { ScientificConfidenceLevel } from "./scientific-registry";
import type { MultimodalCategory } from "./scientific-registry";

export type AiModelSelectionDetails = Readonly<{
  availability: "CLOUD_ONLY" | "OPEN_WEIGHTS_LOCAL_OR_CLOUD" | "UNKNOWN";
  modalities: readonly MultimodalCategory[];
  license: string;
  reasoningLevels: readonly string[];
  hoster: string;
}>;

export type AiModelArchitectureScenario = {
  readonly activeParametersBillion: number;
  readonly totalParametersBillion: number;
  readonly evidence: "ECOLOGITS_EXACT" | "EXTERNAL_DOCUMENTED" | "ECOLOGITS_ESTIMATE" | "CMM_HYPOTHESIS" | "VALIDATED_EQUIVALENCE";
  readonly source: string;
  readonly notes: readonly string[];
  readonly confidence?: ScientificConfidenceLevel;
  readonly sourceUrls?: readonly string[];
  readonly reviewedOn?: string;
};
