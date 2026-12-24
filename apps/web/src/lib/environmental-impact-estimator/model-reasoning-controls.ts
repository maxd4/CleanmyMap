export const AI_MODEL_REASONING_CONTROLS = [
  { modelId: "openai/gpt-6-luna", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  { modelId: "openai/gpt-6-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-astra" },
  { modelId: "openai/gpt-6-sol", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-sol" },
  { modelId: "openai/gpt-6.2-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.2-astra" },
  { modelId: "openai/gpt-6.2-sol", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.2-sol" },
  { modelId: "openai/gpt-6.3-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.3-astra" }, { modelId: "openai/gpt-5.6-sol", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-5.6-sol" }, { modelId: "anthropic/claude-sonnet-5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" }, { modelId: "minimax/minimax-m3.1-flash", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://huggingface.co/MiniMaxAI/MiniMax-M3.1-Flash/blob/main/README.md" },
  { modelId: "anthropic/claude-opus-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-sonnet-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.1", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.2", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-haiku-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-opus-5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "zai/glm-5.3-flash", levels: ["high", "max"], source: "https://huggingface.co/zai-org/GLM-5.3-Flash/blob/main/README.md" },
  { modelId: "deepseek/deepseek-v4-pro-0813", levels: ["low", "high", "max"], source: "https://api-docs.deepseek.com/news/news260813/" },
  { modelId: "deepseek/deepseek-flash", levels: ["low", "high", "max"], source: "https://api-docs.deepseek.com/guides/thinking_mode/" },
  { modelId: "openai/gpt-6.1-terra", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.1-terra" },
  { modelId: "moonshotai/kimi-k3.1-pro", levels: ["max"], source: "https://huggingface.co/moonshotai/Kimi-K3.1-Pro" },
] as const;

export type { AiModelArchitectureScenario } from "./model-selection-types";
