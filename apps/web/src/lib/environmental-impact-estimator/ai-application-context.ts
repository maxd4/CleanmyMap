export type AiApplicationId = "api" | "codex" | "claude-code" | "antigravity";

export type AiApplicationContextPolicy = Readonly<{
  id: AiApplicationId;
  name: string;
  version: string;
  reviewedOn: string;
  fixedContextLimitTokens: number | null;
  source: string;
  behavior: string;
  limitations: readonly string[];
  modelOverrides?: Readonly<Record<string, { modelVersion: string; contextWindowTokens: number; maxInputTokens: number | null; maxOutputTokens: number | null; source: string; sourceVersion: string }>>;
}>;

/** Application limits are separate from model/API capabilities and intentionally do not infer a métier profile. */
export const AI_APPLICATION_CONTEXT_POLICIES: readonly AiApplicationContextPolicy[] = [
  { id: "api", name: "Direct model API", version: "provider documentation", reviewedOn: "2026-12-14", fixedContextLimitTokens: null,
    source: "https://developers.openai.com/api/docs/guides/conversation-state", behavior: "The API model window includes input, output and, on reasoning models, reasoning tokens; the actual request and deployment determine use.", limitations: ["Use the selected model's exact API limit; this policy adds no independent ceiling."] },
  { id: "codex", name: "Codex / Work", version: "OpenAI Help Center, updated 2026-12", reviewedOn: "2026-12-14", fixedContextLimitTokens: null,
    source: "https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex", behavior: "Codex/Work uses an application-managed prompt and agent trajectory; only model-specific application figures are applied.",
    limitations: ["API model limits are not automatically transferred to Codex or ChatGPT Work.", "Plan, workspace, client version and model selection can affect access and effective usage."],
    modelOverrides: { "openai/gpt-6.1-sol": { modelVersion: "GPT-6.1 Sol", contextWindowTokens: 500_000, maxInputTokens: null, maxOutputTokens: null, source: "https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex", sourceVersion: "GPT-6.1 Sol Work and Codex context window" } } },
  { id: "claude-code", name: "Claude Code", version: "Claude Code documentation", reviewedOn: "2026-12-14", fixedContextLimitTokens: null,
    source: "https://code.claude.com/docs/en/how-claude-code-works", behavior: "Session history, tool output, files and instructions share the model context. Claude Code auto-compacts near its configurable auto-compact window; `/context` reports live usage.",
    limitations: ["No universal application token ceiling is published; available context depends on the selected Claude model and configured `CLAUDE_CODE_AUTO_COMPACT_WINDOW`.", "A compact threshold is not a measured request-context distribution."] },
  { id: "antigravity", name: "Google Antigravity", version: "Antigravity context documentation", reviewedOn: "2026-12-14", fixedContextLimitTokens: null,
    source: "https://antigravity.google/docs/learn/context-and-tokens/", behavior: "Instructions, tools, history, file contents and model reasoning share the selected model window; Antigravity compacts as a thread nears the limit. The usage indicator warns at 80%.",
    limitations: ["The 20,000-token rules budget and the customization budget are sub-budgets, not the model context window.", "The application publishes no universal per-request effective context ceiling independent of the selected model."] },
];

export const AI_CONTEXT_FILL_SENSITIVITIES = [0.25, 0.5, 0.9] as const;

export function calculateContextFillTokens(contextWindowTokens: number, fillRatio: number): number {
  if (!Number.isSafeInteger(contextWindowTokens) || contextWindowTokens < 1) throw new Error("INVALID_CONTEXT_WINDOW");
  if (!Number.isFinite(fillRatio) || fillRatio <= 0 || fillRatio > 1) throw new Error("INVALID_CONTEXT_FILL_RATIO");
  return Math.floor(contextWindowTokens * fillRatio);
}

export function resolveApplicationContextLimits(modelId: string, appId: AiApplicationId) {
  const policy = AI_APPLICATION_CONTEXT_POLICIES.find((item) => item.id === appId);
  if (!policy) return { policy: null, override: null };
  const override = policy.modelOverrides?.[modelId] ?? null;
  return { policy, override };
}
