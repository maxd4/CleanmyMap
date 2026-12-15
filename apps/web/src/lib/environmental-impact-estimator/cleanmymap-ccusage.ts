import { sumTokenSplits, tokenCount, tokenTotal, type TokenSplit } from "./cleanmymap-token-split";

export const CCUSAGE_AGENTS = ["all", "codex", "claude", "gemini", "antigravity", "opencode", "copilot", "kimi", "qwen", "amp", "droid", "codebuff", "cline", "hermes", "pi", "goose", "openclaw", "kilo", "grok", "zcode", "dsh"] as const;
export type CcusageAgent = typeof CCUSAGE_AGENTS[number];
export const CCUSAGE_SOURCE = "https://ccusage.com/guide/json-output";
export const CCUSAGE_VALIDATED_VERSION = "20.1.3";
export const CCUSAGE_MAX_BYTES = 10_000_000;
export function ccusageDataDirectoryVariable(agent: CcusageAgent): string | null {
  return ({ codex: "CODEX_HOME", claude: "CLAUDE_CONFIG_DIR", gemini: "GEMINI_DATA_DIR", antigravity: "ANTIGRAVITY_DATA_DIR", opencode: "OPENCODE_DATA_DIR" } as Partial<Record<CcusageAgent, string>>)[agent] ?? null;
}
const MAX_ROWS = 20_000;
type Obj = Record<string, unknown>;
const record = (v: unknown): Obj => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("CCUSAGE_INVALID_OBJECT");
  return v as Obj;
};
function isDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day;
}
export function buildCcusageCommand(agent: CcusageAgent, start: string, end: string, shell: "posix" | "powershell" | "cmd" = "posix", customDataDir = ""): string {
  if (!CCUSAGE_AGENTS.includes(agent) || !isDay(start) || !isDay(end) || start > end) throw new Error("CCUSAGE_INVALID_COMMAND_PARAMETERS");
  let prefix = "";
  if (customDataDir.trim()) {
    const variable = ccusageDataDirectoryVariable(agent);
    if (!variable || /[\r\n"%!]/.test(customDataDir)) throw new Error("CCUSAGE_INVALID_CUSTOM_PATH");
    const path = customDataDir.trim();
    prefix = shell === "powershell" ? `$env:${variable}='${path.replace(/'/g, "''")}'; `
      : shell === "cmd" ? `set "${variable}=${path}" && `
      : `${variable}='${path.replace(/'/g, "'\\''")}' `;
  }
  const base = `npx --yes ccusage@${CCUSAGE_VALIDATED_VERSION} ${agent === "all" ? "daily --by-agent" : `${agent} daily`} --since ${start.replace(/-/g, "")} --until ${end.replace(/-/g, "")} --timezone UTC --json --no-cost`;
  const name = `usage-${agent}-${start}-${end}.json`;
  return prefix + (shell === "powershell" ? `${base} | Out-File -Encoding utf8 ${name}` : `${base} > ${name}`);
}
export type CcusageRow = { day: string; agent: string; model: string | null; split: TokenSplit; remainder: number; fallbackModel: boolean;
  pricingUsage?: { inputUncached: number | null; cacheRead: number | null; cacheWrite: number | null; cacheWrite1h: number | null; outputTotal: number | null; reasoningOutput: number | null; toolReportedUsd: number | null; storedCostUsd: number | null; estimatedPricing: boolean } };
function pricingUsage(obj: Obj): NonNullable<CcusageRow["pricingUsage"]> {
  const optionalCount = (value: unknown) => value == null ? null : tokenCount(value);
  const cost = obj.totalCost ?? obj.costUSD ?? obj.cost;
  if (cost != null && (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0)) throw new Error("CCUSAGE_INVALID_COST");
  if (obj.storedCost != null && (typeof obj.storedCost !== "number" || !Number.isFinite(obj.storedCost) || obj.storedCost < 0 || typeof cost === "number" && obj.storedCost > cost)) throw new Error("CCUSAGE_INVALID_COST");
  const write1h = optionalCount(obj.cacheCreation1hTokens);
  if (write1h !== null && (obj.cacheCreationTokens == null || write1h > tokenCount(obj.cacheCreationTokens))) throw new Error("CCUSAGE_CACHE_TTL_MISMATCH");
  return { inputUncached: optionalCount(obj.inputTokens), cacheRead: optionalCount(obj.cacheReadTokens),
    cacheWrite: optionalCount(obj.cacheCreationTokens), cacheWrite1h: write1h, outputTotal: optionalCount(obj.outputTokens),
    reasoningOutput: optionalCount(obj.reasoningOutputTokens), toolReportedUsd: typeof cost === "number" ? cost : null,
    storedCostUsd: typeof obj.storedCost === "number" ? obj.storedCost : null, estimatedPricing: obj.estimatedPricing === true };
}
function counters(obj: Obj, totalRequired: boolean) {
  // Current ccusage disjoint counters, not provider raw input_tokens semantics.
  const input = tokenCount(obj.inputTokens), writes = tokenCount(obj.cacheCreationTokens);
  const split = { processed: tokenCount(input + writes), read: tokenCount(obj.cacheReadTokens), output: tokenCount(obj.outputTokens) };
  const known = tokenTotal(split);
  const total = obj.totalTokens === undefined && !totalRequired ? known : tokenCount(obj.totalTokens);
  if (total < known) throw new Error("CCUSAGE_TOTAL_BELOW_COMPONENTS");
  if (obj.reasoningOutputTokens !== undefined && tokenCount(obj.reasoningOutputTokens) > split.output) throw new Error("CCUSAGE_REASONING_RELATION_UNKNOWN");
  return { split, remainder: total - known };
}
function label(v: unknown): string {
  if (typeof v !== "string" || !v.trim() || v.length > 200 || /[\x00-\x1F]/.test(v)) throw new Error("CCUSAGE_INVALID_LABEL");
  return v;
}
function equalSplit(a: TokenSplit, b: TokenSplit) { return a.processed === b.processed && a.read === b.read && a.output === b.output; }
function reconcile(parent: ReturnType<typeof counters>, rows: readonly CcusageRow[]) {
  if (!equalSplit(parent.split, sumTokenSplits(rows.map(r => r.split)))) throw new Error("CCUSAGE_BREAKDOWN_MISMATCH");
  const remainder = rows.reduce((s, r) => tokenCount(s + r.remainder), 0);
  if (remainder > parent.remainder) throw new Error("CCUSAGE_REMAINDER_MISMATCH");
  return parent.remainder - remainder;
}
function modelRows(obj: Obj, day: string, agent: string): CcusageRow[] {
  const parent = counters(obj, true);
  if (Array.isArray(obj.modelBreakdowns) && obj.models !== undefined) throw new Error("CCUSAGE_AMBIGUOUS_MODEL_BREAKDOWN");
  const breakdowns = Array.isArray(obj.modelBreakdowns) ? obj.modelBreakdowns.map(v => { const m = record(v); return [label(m.modelName), m] as const; })
    : obj.models !== undefined ? Object.entries(record(obj.models)).map(([key,v]) => [label(key), record(v)] as const) : [];
  if (breakdowns.length === 0) return [{ day, agent, model: null, ...parent, fallbackModel: false, pricingUsage: pricingUsage(obj) }];
  if (breakdowns.length > MAX_ROWS || new Set(breakdowns.map(([key]) => key)).size !== breakdowns.length) throw new Error("CCUSAGE_DUPLICATE_MODEL");
  const rows: CcusageRow[] = breakdowns.map(([model, m]) => ({ day, agent, model: m.isFallback === true ? null : model, ...counters(m, false), fallbackModel: m.isFallback === true, pricingUsage: pricingUsage(m) }));
  const remainder = reconcile(parent, rows);
  // Preserve unallocated activity, without treating it as cache or output.
  if (remainder > 0) rows.push({ day, agent, model: null, split: { processed: 0, read: 0, output: 0 }, remainder, fallbackModel: false });
  return rows;
}
export type CcusageReport = { rows: readonly CcusageRow[]; split: TokenSplit; remainder: number; total: number; ignoredSections: readonly string[]; coverage: "LOCAL_LOGS_PARTIAL" };
/** One daily report at a time. Never use totals as a second observation. */
export function parseCcusageDaily(text: string, selectedAgent: CcusageAgent): CcusageReport {
  if (!CCUSAGE_AGENTS.includes(selectedAgent)) throw new Error("CCUSAGE_UNKNOWN_AGENT");
  if (new TextEncoder().encode(text).byteLength > CCUSAGE_MAX_BYTES) throw new Error("CCUSAGE_FILE_TOO_LARGE");
  const root = record(JSON.parse(text.replace(/^\uFEFF/, "")) as unknown);
  if (!Array.isArray(root.daily) || root.daily.length > MAX_ROWS) throw new Error("CCUSAGE_DAILY_REQUIRED");
  const seen = new Set<string>(); const rows: CcusageRow[] = [];
  for (const raw of root.daily) {
    const day = record(raw);
    const date = label(day.period ?? day.date);
    if (!isDay(date) || seen.has(date)) throw new Error("CCUSAGE_DUPLICATE_OR_INVALID_DAY");
    seen.add(date);
    if (day.agent !== undefined && day.agent !== selectedAgent) throw new Error("CCUSAGE_AGENT_MISMATCH");
    const parent = counters(day, true);
    if (Array.isArray(day.agents)) {
      if (selectedAgent !== "all") throw new Error("CCUSAGE_AGENT_MISMATCH");
      const agents = new Set<string>();
      const dayRows: CcusageRow[] = [];
      for (const rawAgent of day.agents) {
        const a = record(rawAgent); const agent = label(a.agent);
        if (agent === "all" || agents.has(agent)) throw new Error("CCUSAGE_DUPLICATE_AGENT");
        agents.add(agent); dayRows.push(...modelRows(a, date, agent));
        if (dayRows.length > MAX_ROWS) throw new Error("CCUSAGE_TOO_MANY_ROWS");
      }
      const remainder = reconcile(parent, dayRows);
      if (remainder > 0) dayRows.push({ day: date, agent: "all", model: null, split: { processed: 0, read: 0, output: 0 }, remainder, fallbackModel: false });
      rows.push(...dayRows);
    } else {
      if (selectedAgent === "all" && day.agent !== "all") throw new Error("CCUSAGE_UNIFIED_REPORT_REQUIRED");
      rows.push(...modelRows(day, date, selectedAgent));
    }
    if (rows.length > MAX_ROWS) throw new Error("CCUSAGE_TOO_MANY_ROWS");
  }
  const split = sumTokenSplits(rows.map(r => r.split));
  const remainder = rows.reduce((s, r) => tokenCount(s + r.remainder), 0);
  const total = tokenCount(tokenTotal(split) + remainder);
  if (root.totals != null) {
    const t = counters(record(root.totals), true);
    if (!equalSplit(t.split, split) || t.remainder !== remainder) throw new Error("CCUSAGE_REPORT_TOTAL_MISMATCH");
  }
  if (rows.length === 0 && root.totals == null) throw new Error("CCUSAGE_EMPTY_REPORT_TOTALS_REQUIRED");
  return { rows, split, remainder, total, ignoredSections: ["weekly", "monthly", "session", "sessions", "blocks", "projects"].filter(k => root[k] !== undefined), coverage: "LOCAL_LOGS_PARTIAL" };
}
