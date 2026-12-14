import type { MultimodalCategory } from "./scientific-registry";

export type AiModelSelectionDetails = Readonly<{
  availability: "CLOUD_ONLY" | "OPEN_WEIGHTS_LOCAL_OR_CLOUD" | "UNKNOWN";
  modalities: readonly MultimodalCategory[];
  license: string;
  reasoningLevels: readonly string[];
  hoster: string;
}>;
