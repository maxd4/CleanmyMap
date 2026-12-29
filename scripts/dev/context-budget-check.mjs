import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sessionMemoryStatus } from "./update-session-memory.mjs";

const ROOT = process.cwd();

// Governance files use UTF-8 byte caps so the automatic AGENTS.md injection
// remains below 20 KB. Line and non-whitespace character limits remain useful
// for session context, where rewrapping must not hide growth.
export const RULES = [
  { path: "AGENTS.md", maxBytes: 10_000, maxLines: 260, maxNonWhitespaceChars: 15_000, required: true, level: "L0" },
  { path: "GEMINI.md", maxBytes: 3_000, maxLines: 100, required: true, level: "L0" },
  { path: ".codexignore", maxBytes: 1_200, maxLines: 50, required: true, level: "L0" },
  { path: "AI_WORKFLOW.md", maxBytes: 16_000, maxLines: 220, required: true },
  { path: "documentation/development/GEMINI.md", maxBytes: 9_000, maxLines: 100, required: true },
  { path: "documentation/operations/agent-governance-procedures.md", maxBytes: 45_000, maxLines: 550, required: true },
  { path: "documentation/operations/COMMIT_REVIEW_PROTOCOL.md", maxBytes: 36_500, warningOnly: true, required: true },
  { path: "documentation/sessions/project_context.md", maxBytes: 5_000, maxLines: 180, maxNonWhitespaceChars: 4_000, required: true },
  { path: "documentation/sessions/history/latest-session.md", maxBytes: 2_000, maxLines: 140, maxNonWhitespaceChars: 1_600, required: true },
  { path: "documentation/sessions/context/economie_token_prompt_template.md", maxBytes: 1_500, maxLines: 80, maxNonWhitespaceChars: 1_000, required: true },
  { path: ".agents/rules/cleanmymap-governance.md", maxBytes: 2_000, maxLines: 40, required: true, level: "L0" },
  { path: ".agents/rules/gemini-execution-rigor.md", maxBytes: 4_000, maxLines: 80, required: true, level: "L0" },
  { path: ".github/AGENTS.md", maxBytes: 8_500, required: true },
  { path: "apps/mobile/AGENTS.md", maxBytes: 17_000, required: true },
  { path: "apps/web/AGENTS.md", maxBytes: 24_000, required: true },
  { path: "apps/web/scripts/AGENTS.md", maxBytes: 3_500, required: true },
  { path: "apps/web/src/app/api/AGENTS.md", maxBytes: 13_000, required: true },
  { path: "apps/web/supabase/AGENTS.md", maxBytes: 28_000, required: true },
  { path: "documentation/AGENTS.md", maxBytes: 20_000, required: true },
  { path: "e2e/AGENTS.md", maxBytes: 11_000, required: true },
  { path: "maintenance/python/AGENTS.md", maxBytes: 2_000, required: true },
  { path: "scripts/AGENTS.md", maxBytes: 33_000, required: true },
];

const MAX_SKILL_BYTES = 12_000;
const MAX_TOTAL_SKILL_BYTES = 100_000;
export const MAX_L0_BYTES = 16_000;

function lineCount(content) {
  const normalized = content.trimEnd();
  if (!normalized.trim()) {
    return 0;
  }
  return normalized.split(/\r\n|\n|\r/).length;
}

export function measureContent(content) {
  let nonWhitespaceChars = 0;
  for (const character of content) {
    if (!/\s/u.test(character)) nonWhitespaceChars += 1;
  }
  return { bytes: Buffer.byteLength(content, "utf8"), lines: lineCount(content), nonWhitespaceChars };
}

export function evaluateContentBudget(content, rule) {
  const measured = measureContent(content);
  const bytesOk = rule.maxBytes === undefined || measured.bytes <= rule.maxBytes;
  const linesOk = rule.maxLines === undefined || measured.lines <= rule.maxLines;
  const textOk = rule.maxNonWhitespaceChars === undefined
    || measured.nonWhitespaceChars <= rule.maxNonWhitespaceChars;
  return { ...measured, bytesOk, linesOk, textOk, ok: bytesOk && linesOk && textOk };
}

function checkRule(rule, root = ROOT) {
  const absolutePath = join(root, rule.path);
  if (!existsSync(absolutePath)) {
    return {
      path: rule.path,
      ok: !rule.required,
      message: rule.required ? "missing required file" : "optional file missing",
    };
  }

  const content = readFileSync(absolutePath, "utf8");
  const measured = evaluateContentBudget(content, rule);
  const limits = [
    rule.maxBytes === undefined ? null : `${measured.bytes}/${rule.maxBytes} bytes`,
    rule.maxLines === undefined ? null : `${measured.lines}/${rule.maxLines} lines`,
    rule.maxNonWhitespaceChars === undefined ? null : `${measured.nonWhitespaceChars}/${rule.maxNonWhitespaceChars} non-whitespace characters`,
  ].filter(Boolean).join(", ");
  return {
    path: rule.path,
    level: rule.level,
    ok: measured.ok || rule.warningOnly === true,
    warning: rule.warningOnly === true && !measured.ok,
    ...measured,
    maxBytes: rule.maxBytes,
    maxLines: rule.maxLines,
    maxNonWhitespaceChars: rule.maxNonWhitespaceChars,
    message: measured.ok ? `ok (${limits})` : `${rule.warningOnly ? "warning" : "over budget"} (${limits})`,
  };
}

export function checkContentBudgets(root = ROOT) {
  const results = RULES.map((rule) => checkRule(rule, root));
  const l0Rules = RULES.filter((rule) => rule.level === "L0");
  const l0Missing = l0Rules.filter((rule) => !existsSync(join(root, rule.path))).map((rule) => rule.path);
  const l0Bytes = l0Rules.filter((rule) => existsSync(join(root, rule.path)))
    .reduce((total, rule) => total + statSync(join(root, rule.path)).size, 0);
  results.push({
    path: "L0 systematic context",
    level: "L0",
    bytes: l0Bytes,
    maxBytes: MAX_L0_BYTES,
    ok: l0Bytes <= MAX_L0_BYTES && l0Missing.length === 0,
    message: `${l0Bytes}/${MAX_L0_BYTES} bytes${l0Missing.length ? `; missing: ${l0Missing.join(", ")}` : ""}`,
  });
  const skillRoot = join(root, ".agents", "skills");
  let totalSkillBytes = 0;
  let skillEntries;
  try { skillEntries = readdirSync(skillRoot, { withFileTypes: true }); }
  catch (error) { if (error?.code === "ENOENT") skillEntries = []; else throw error; }
  for (const entry of skillEntries.filter((item) => item.isDirectory())) {
      const relativePath = `.agents/skills/${entry.name}/SKILL.md`;
      const absolutePath = join(root, relativePath);
      let descriptor;
      try { descriptor = openSync(absolutePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); }
      catch (error) {
        if (error?.code === "ENOENT") continue;
        if (error?.code === "ELOOP") {
          results.push({ path: relativePath, bytes: 0, maxBytes: MAX_SKILL_BYTES, ok: false, message: `not a regular skill file (0/${MAX_SKILL_BYTES} bytes)` });
          continue;
        }
        throw error;
      }
      try {
        const metadata = fstatSync(descriptor);
        if (!metadata.isFile()) {
          results.push({ path: relativePath, bytes: metadata.size, maxBytes: MAX_SKILL_BYTES, ok: false, message: `not a regular skill file (${metadata.size}/${MAX_SKILL_BYTES} bytes)` });
          continue;
        }
        const measured = measureContent(readFileSync(descriptor, "utf8"));
        totalSkillBytes += measured.bytes;
        results.push({
          path: relativePath,
          ...measured,
          maxBytes: MAX_SKILL_BYTES,
          ok: measured.bytes <= MAX_SKILL_BYTES,
          message: measured.bytes <= MAX_SKILL_BYTES ? `ok (${measured.bytes}/${MAX_SKILL_BYTES} bytes)` : `over budget (${measured.bytes}/${MAX_SKILL_BYTES} bytes)`,
        });
      } finally { closeSync(descriptor); }
  }
  results.push({
    path: ".agents/skills/*/SKILL.md (total)",
    bytes: totalSkillBytes,
    maxBytes: MAX_TOTAL_SKILL_BYTES,
    ok: totalSkillBytes <= MAX_TOTAL_SKILL_BYTES,
    message: totalSkillBytes <= MAX_TOTAL_SKILL_BYTES ? `ok (${totalSkillBytes}/${MAX_TOTAL_SKILL_BYTES} bytes)` : `over budget (${totalSkillBytes}/${MAX_TOTAL_SKILL_BYTES} bytes)`,
  });
  return results;
}

function checkBootstrapScope() {
  const bootstrapPath = join(ROOT, "scripts", "dev", "session-bootstrap.mjs");
  if (!existsSync(bootstrapPath)) {
    return {
      ok: false,
      message: "scripts/dev/session-bootstrap.mjs missing",
    };
  }
  const content = readFileSync(bootstrapPath, "utf8");
  const forbidden = [
    "documentation/sessions/context/",
    "documentation/sessions/assets/",
    "documentation/sessions/templates/",
  ];
  const found = forbidden.filter((needle) => content.includes(needle));
  const historyLoads = [...content.matchAll(/documentation\/sessions\/history\/([^`"']+)/g)]
    .map((match) => match[1])
    .filter((relativePath) => relativePath !== "latest-session.md");
  if (/\breadFile(?:Sync)?\b/.test(content) && !content.includes('readFileSync(sessionMemoryPath, "utf8")')) {
    found.push("bootstrap reads file content");
  }
  if (historyLoads.length > 0) {
    found.push(`non-canonical session history: ${historyLoads.join(", ")}`);
  }

  return found.length === 0
    ? { ok: true, message: "bootstrap scope ok (no heavyweight session resources)" }
    : {
        ok: false,
        message: `bootstrap must only verify canonical sources: ${found.join(", ")}`,
      };
}

export function formatBudgetSummary(results, { bootstrapScope, sessionMemory } = {}) {
  const failures = results.filter((result) => !result.ok && !result.warning);
  if (bootstrapScope && !bootstrapScope.ok) failures.push({ path: "bootstrap scope", message: bootstrapScope.message });
  if (sessionMemory && !sessionMemory.valid) failures.push({ path: "latest-session.md format", message: sessionMemory.errors.join("; ") });
  const warnings = results.filter((result) => result.warning);
  if (sessionMemory?.valid && sessionMemory.stale) warnings.push({ path: "latest-session.md freshness", message: `${sessionMemory.ageDays} days; threshold 14` });
  const skills = results.find((result) => result.path === ".agents/skills/*/SKILL.md (total)");
  const l0 = results.find((result) => result.path === "L0 systematic context");
  const outcome = failures.length ? "FAIL" : "PASS";
  const lines = [`CONTEXT_BUDGET=${outcome} checks=${results.length + 2} failures=${failures.length} warnings=${warnings.length}${l0 ? ` l0_bytes=${l0.bytes}/${l0.maxBytes}` : ""}${skills ? ` skill_bytes=${skills.bytes}/${skills.maxBytes}` : ""}`];
  for (const warning of warnings) lines.push(`WARN ${warning.path}: ${warning.message}`);
  for (const failure of failures) lines.push(`FAIL ${failure.path}: ${failure.message}`);
  return lines.join("\n");
}

export function main(args = process.argv.slice(2)) {
  const unknown = args.filter((arg) => arg !== "--summary");
  if (unknown.length) {
    console.error(`Usage: context-budget-check.mjs [--summary] (unknown: ${unknown.join(", ")})`);
    process.exitCode = 2;
    return;
  }
  const summary = args.includes("--summary");
  const results = checkContentBudgets();
  const sessionMemoryPath = join(ROOT, "documentation", "sessions", "history", "latest-session.md");
  const sessionMemory = existsSync(sessionMemoryPath)
    ? sessionMemoryStatus(readFileSync(sessionMemoryPath, "utf8"))
    : { valid: false, errors: ["missing required file"] };
  const bootstrapScope = checkBootstrapScope();
  let failed = false;

  if (summary) {
    console.log(formatBudgetSummary(results, { bootstrapScope, sessionMemory }));
    failed = results.some((result) => !result.ok && !result.warning) || !bootstrapScope.ok || !sessionMemory.valid;
  } else {
    console.log("Context budget check:");
    for (const result of results) {
      const prefix = result.warning ? "WARN" : result.ok ? "OK" : "FAIL";
      console.log(`- [${prefix}] ${result.path}: ${result.message}`);
      if (!result.ok && !result.warning) {
        failed = true;
      }
    }

    const bootstrapPrefix = bootstrapScope.ok ? "OK" : "FAIL";
    console.log(`- [${bootstrapPrefix}] bootstrap scope: ${bootstrapScope.message}`);
    if (!bootstrapScope.ok) {
      failed = true;
    }

    if (!sessionMemory.valid) {
      console.log(`- [FAIL] latest-session.md format: ${sessionMemory.errors.join("; ")}`);
      failed = true;
    } else {
      console.log(`- [OK] latest-session.md format: valid (${sessionMemory.date})`);
      if (sessionMemory.stale) {
        console.warn(`- [WARN] latest-session.md is stale (${sessionMemory.ageDays} days; threshold 14)`);
      }
    }
  }

  if (failed) {
    process.exitCode = 1;
    return;
  }
  console.log("Context budget is within limits.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
