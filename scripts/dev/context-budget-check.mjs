import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sessionMemoryStatus } from "./update-session-memory.mjs";

const ROOT = process.cwd();

// Text volume counts Unicode code points other than whitespace, so line wrapping
// cannot change it. AGENTS.md historically used 600 readable lines; its 640-line
// allowance leaves room for formatting while the 35,000-character cap stays
// just above the 34,517-character measured content that prompted this change.
export const RULES = [
  { path: "AGENTS.md", maxLines: 640, maxNonWhitespaceChars: 35_000, required: true },
  { path: "documentation/sessions/project_context.md", maxLines: 180, maxNonWhitespaceChars: 4_000, required: true },
  { path: "documentation/sessions/history/latest-session.md", maxLines: 140, maxNonWhitespaceChars: 1_600, required: true },
  { path: "documentation/sessions/context/economie_token_prompt_template.md", maxLines: 80, maxNonWhitespaceChars: 1_000, required: true },
];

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
  return { lines: lineCount(content), nonWhitespaceChars };
}

export function evaluateContentBudget(content, rule) {
  const measured = measureContent(content);
  const linesOk = measured.lines <= rule.maxLines;
  const textOk = rule.maxNonWhitespaceChars === undefined
    || measured.nonWhitespaceChars <= rule.maxNonWhitespaceChars;
  return { ...measured, linesOk, textOk, ok: linesOk && textOk };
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
  const limits = `${measured.lines}/${rule.maxLines} lines, ${measured.nonWhitespaceChars}/${rule.maxNonWhitespaceChars} non-whitespace characters`;
  return {
    path: rule.path,
    ok: measured.ok,
    ...measured,
    maxLines: rule.maxLines,
    maxNonWhitespaceChars: rule.maxNonWhitespaceChars,
    message: measured.ok ? `ok (${limits})` : `over budget (${limits})`,
  };
}

export function checkContentBudgets(root = ROOT) {
  return RULES.map((rule) => checkRule(rule, root));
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

function main() {
  const results = checkContentBudgets();
  const sessionMemoryPath = join(ROOT, "documentation", "sessions", "history", "latest-session.md");
  const sessionMemory = existsSync(sessionMemoryPath)
    ? sessionMemoryStatus(readFileSync(sessionMemoryPath, "utf8"))
    : { valid: false, errors: ["missing required file"] };
  const bootstrapScope = checkBootstrapScope();
  let failed = false;

  console.log("Context budget check:");
  for (const result of results) {
    const prefix = result.ok ? "OK" : "FAIL";
    console.log(`- [${prefix}] ${result.path}: ${result.message}`);
    if (!result.ok) {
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

  if (failed) {
    process.exitCode = 1;
    return;
  }
  console.log("Context budget is within limits.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
