import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { classifyRepositoryFile, NEXT_RESERVED_BASENAMES } from "./quality-scope.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DEFAULT_BASELINE_PATH = "scripts/checks/file-naming-baseline.json";
export { NEXT_RESERVED_BASENAMES };

function normalizePath(file) {
  return String(file).replaceAll("\\", "/");
}

function fileName(file) {
  return normalizePath(file).split("/").at(-1);
}

function extensionlessName(file) {
  return fileName(file).replace(/\.(?:[cm]?ts|tsx|[cm]?js|jsx|py|sql|json|ya?ml|mdx?|txt|toml|ini)$/, "");
}

function isJsOrTsFile(file) {
  return /\.(?:[cm]?[jt]sx?)$/.test(fileName(file));
}

function isPythonFile(file) {
  return fileName(file).endsWith(".py");
}

function isGeneratedOrVendor(file) {
  return /(^|\/)(node_modules|vendor|generated|dist|build)(\/|$)/.test(file)
    || /\.generated\./.test(file);
}

function isDocumentationFile(file) {
  return /(^|\/)documentation(\/|$)/.test(file)
    || /\.(?:md|mdx|txt)$/.test(fileName(file));
}

function isMigrationFile(file) {
  return /(^|\/)apps\/web\/supabase\/migrations\//.test(file)
    && fileName(file).endsWith(".sql");
}

const TEST_SUPPORT_SEGMENTS = new Set([
  "fixture", "fixtures", "helper", "helpers", "harness", "harnesses", "mock", "mocks",
  "payload", "scenario", "scenarios", "support",
]);
const TEST_CONTEXT_SEGMENTS = new Set(["__tests__", "e2e", "fixture", "fixtures", "tests"]);
const GENERIC_FILE_STEMS = new Set(["utils", "helpers", "manager", "misc"]);
const REVIEWABLE_NAMING_CATEGORIES = new Set(["TS/TSX", "test support"]);

function testNameTokens(file) {
  return fileName(file).split(".").slice(0, -1).flatMap((part) => part.split("-"));
}

function hasExecutableTestMarker(file) {
  return /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/.test(fileName(file));
}

function isTestSupportFile(file) {
  if (hasExecutableTestMarker(file)) return false;
  const segments = normalizePath(file).split("/");
  const hasTestContext = segments.some((segment) => TEST_CONTEXT_SEGMENTS.has(segment));
  const hasSupportDirectory = segments.some((segment) => TEST_SUPPORT_SEGMENTS.has(segment));
  const tokens = testNameTokens(file);
  const hasTestMarker = tokens.includes("test") || tokens.includes("tests");
  const hasSupportMarker = tokens.some((token) => TEST_SUPPORT_SEGMENTS.has(token));
  return (hasTestContext && (hasSupportDirectory || hasSupportMarker))
    || (hasTestMarker && hasSupportMarker);
}

function isTestFile(file) {
  if (hasExecutableTestMarker(file)) return true;
  if (isTestSupportFile(file)) return false;
  return /(^|\/)(__tests__|tests)(\/|$)/.test(file);
}

function isConfigFile(file) {
  const name = fileName(file);
  return /^(?:package(?:-lock)?|tsconfig(?:\.[^.]+)?|next\.config|vite\.config|vitest\.config|eslint\.config|prettier\.config|postcss\.config|tailwind\.config|vercel|docker-compose|turbo|Makefile|Dockerfile|\.env[^/]*|\.editorconfig|\.gitignore|\.gitattributes|\.npmrc|\.nvmrc|pnpm-workspace|biome\.json)/.test(name)
    || /\.(?:json|ya?ml|toml|ini|config\.[cm]?[jt]s)$/.test(name);
}

function kebabSegment(value) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

export function classifyStyle(stem) {
  const parts = stem.split(".");
  if (parts.length > 1 && parts.every(kebabSegment)) return "kebab-case";
  if (parts.length > 1) return "exception";
  if (kebabSegment(stem)) return "kebab-case";
  if (/^[A-Z][A-Za-z0-9]*$/.test(stem)) return "PascalCase";
  if (/^[a-z][A-Za-z0-9]*$/.test(stem) && /[A-Z]/.test(stem)) return "camelCase";
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(stem) || /^__[^_]+__$/.test(stem)) return "snake_case";
  return "exception";
}

export function classifyFile(file) {
  const normalized = normalizePath(file);
  const name = fileName(normalized);
  if (/(^|\/)(node_modules|vendor|generated|dist|build)(\/|$)/.test(normalized) || /\.generated\./.test(normalized)) {
    return "generated/vendor";
  }
  const classified = classifyRepositoryFile(normalized);
  if (classified.nature === "documentation") return "documentation";
  if (classified.nature === "migration") return "migrations SQL";
  if (classified.isNextReserved && isJsOrTsFile(normalized)) return "Next reserved";
  if (classified.runtime === "python" && isPythonFile(normalized)) return "Python";
  if (classified.nature === "test-support") return "test support";
  if (classified.nature === "test") return "tests";
  if (classified.nature === "configuration" || (isConfigFile(normalized) && !isJsOrTsFile(normalized))) return "config";
  if (isJsOrTsFile(normalized)) return "TS/TSX";
  if (name.endsWith(".sql")) return "SQL";
  return "other";
}

function pythonNameIsValid(stem) {
  return /^_?[a-z0-9]+(?:_[a-z0-9]+)*$/.test(stem) || stem === "__init__";
}

function pythonTestNameIsValid(name, file) {
  if (!/(?:^|\/)tests\//.test(normalizePath(file))) return true;
  return /^(?:test_[a-z0-9_]+|[a-z0-9_]+_test|conftest|__init__)\.py$/.test(name);
}

function migrationNameIsValid(name) {
  return /^\d{14}_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/.test(name);
}

function testNameIsValid(name, file) {
  const testMatch = name.match(/^(.+)\.test\.(?:[cm]?[jt]sx?)$/);
  if (testMatch) {
    return classifyStyle(testMatch[1]) === "kebab-case";
  }
  return normalizePath(file).startsWith("e2e/") && /^.+\.spec\.(?:ts|mts|js|mjs)$/.test(name);
}

export function findNamingViolations(trackedFiles) {
  const violations = [];
  for (const rawFile of trackedFiles) {
    const file = normalizePath(rawFile);
    const category = classifyFile(file);
    const name = fileName(file);
    const stem = extensionlessName(file);
    if (category === "TS/TSX") {
      const observedStyle = classifyStyle(stem);
      if (observedStyle !== "kebab-case") violations.push({ path: file, rule: "ts-tsx-kebab-case", observedStyle });
    } else if (category === "test support" && isJsOrTsFile(file)) {
      const observedStyle = classifyStyle(stem);
      if (observedStyle !== "kebab-case") violations.push({ path: file, rule: "test-support-kebab-case", observedStyle });
    } else if (category === "tests" && isJsOrTsFile(file) && !testNameIsValid(name, file)) {
      violations.push({ path: file, rule: "test-suffix", observedStyle: "legacy-test-name" });
    } else if (category === "Python" && !pythonNameIsValid(stem)) {
      violations.push({ path: file, rule: "python-snake-case", observedStyle: classifyStyle(stem) });
    } else if (category === "Python" && !pythonTestNameIsValid(name, file)) {
      violations.push({ path: file, rule: "python-pytest-naming", observedStyle: "non-pytest-name" });
    } else if (category === "migrations SQL" && !migrationNameIsValid(name)) {
      violations.push({ path: file, rule: "supabase-timestamped-migration", observedStyle: "legacy-migration-name" });
    }
  }
  return violations.sort((left, right) => left.path.localeCompare(right.path));
}

function isBaselineException(file, rule, baseline) {
  return (Array.isArray(baseline?.exceptions) ? baseline.exceptions : [])
    .some((exception) => normalizePath(exception?.path ?? "") === file && exception?.rule === rule);
}

function reviewableNamingFiles(trackedFiles) {
  return trackedFiles
    .map(normalizePath)
    .filter((file) => REVIEWABLE_NAMING_CATEGORIES.has(classifyFile(file)));
}

function ownerDomain(file) {
  const segments = normalizePath(file).split("/");
  const srcIndex = segments.lastIndexOf("src");
  if (srcIndex >= 0) return segments.slice(srcIndex + 1, srcIndex + 3).join("/") || "src";
  const appsIndex = segments.indexOf("apps");
  if (appsIndex >= 0) return segments.slice(appsIndex + 1, appsIndex + 3).join("/") || "apps";
  return segments.slice(0, 2).join("/") || "root";
}

function addReviewCandidate(candidates, candidate) {
  const key = `${candidate.path}\0${candidate.rule}`;
  if (!candidates.some((entry) => `${entry.path}\0${entry.rule}` === key)) candidates.push(candidate);
}

export function findNamingReviewCandidates(trackedFiles, baseline = {}) {
  const files = [...new Set(reviewableNamingFiles(trackedFiles))]
    .sort((left, right) => left.localeCompare(right, "en"));
  const candidates = [];
  const byStem = new Map();
  const byDirectory = new Map();

  for (const file of files) {
    const stem = extensionlessName(file).toLowerCase();
    const directory = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : ".";
    const entries = byStem.get(stem) ?? [];
    entries.push(file);
    byStem.set(stem, entries);
    const directoryEntries = byDirectory.get(directory) ?? [];
    directoryEntries.push(file);
    byDirectory.set(directory, directoryEntries);

    if (GENERIC_FILE_STEMS.has(stem)) {
      addReviewCandidate(candidates, {
        path: file,
        rule: "generic-basename",
        blocking: false,
        reason: `basename '${stem}.ts' may hide the owning responsibility`,
      });
    }
    if (
      classifyFile(file) === "test support"
      && /\.(?:test|tests)\.[^.]+\.(?:[cm]?[jt]sx?)$/.test(fileName(file))
      && !/\.(?:test-helpers|test-fixtures|test-mocks)\.(?:[cm]?[jt]sx?)$/.test(fileName(file))
    ) {
      addReviewCandidate(candidates, {
        path: file,
        rule: "legacy-test-support-suffix",
        blocking: false,
        reason: "prefer module.test-helpers.<ext>, module.test-fixtures.<ext>, or module.test-mocks.<ext>",
      });
    }
  }

  for (const [stem, entries] of byStem) {
    if (entries.length < 2 || GENERIC_FILE_STEMS.has(stem)) continue;
    const domains = [...new Set(entries.map(ownerDomain))];
    if (domains.length < 2) continue;
    for (const file of entries) {
      addReviewCandidate(candidates, {
        path: file,
        rule: "ambiguous-domain-basename",
        blocking: false,
        reason: `basename '${stem}' is reused across domains: ${domains.join(", ")}`,
        relatedPaths: entries.filter((entry) => entry !== file),
      });
    }
  }

  for (const [directory, entries] of byDirectory) {
    const styled = entries
      .filter((file) => !isBaselineException(file, "ts-tsx-kebab-case", baseline))
      .map((file) => ({ file, style: classifyStyle(extensionlessName(file)) }))
      .filter(({ style }) => style !== "exception");
    const styles = [...new Set(styled.map(({ style }) => style))];
    if (styles.length < 2) continue;
    for (const { file } of styled) {
      addReviewCandidate(candidates, {
        path: file,
        rule: "mixed-directory-conventions",
        blocking: false,
        reason: `directory '${directory}' mixes naming styles: ${styles.join(", ")}`,
      });
    }
  }

  return candidates.sort((left, right) => left.path.localeCompare(right.path, "en") || left.rule.localeCompare(right.rule, "en"));
}

export function summarizeTrackedFiles(trackedFiles) {
  const categories = new Map();
  for (const file of trackedFiles) {
    const category = classifyFile(file);
    categories.set(category, (categories.get(category) ?? 0) + 1);
  }
  return Object.fromEntries([...categories.entries()].sort(([left], [right]) => left.localeCompare(right)));
}

export function validateNaming({ trackedFiles, baseline }) {
  const normalizedFiles = [...new Set(trackedFiles.map(normalizePath))].sort((left, right) => left.localeCompare(right, "en"));
  const violations = findNamingViolations(normalizedFiles);
  const exceptions = Array.isArray(baseline?.exceptions) ? baseline.exceptions : [];
  const baselineByPath = new Map();
  const configurationErrors = [];
  for (const exception of exceptions) {
    const exceptionPath = normalizePath(exception?.path ?? "");
    if (!exceptionPath || baselineByPath.has(exceptionPath)) {
      configurationErrors.push(`duplicate or empty baseline exception: ${exceptionPath || "<empty>"}`);
      continue;
    }
    baselineByPath.set(exceptionPath, { ...exception, path: exceptionPath });
  }
  const violationsByPath = new Map(violations.map((violation) => [violation.path, violation]));
  const accepted = [];
  const newViolations = [];
  for (const violation of violations) {
    const exception = baselineByPath.get(violation.path);
    if (exception?.rule === violation.rule) accepted.push({ ...violation, exception });
    else newViolations.push(violation);
  }
  const staleExceptions = exceptions
    .map((exception) => normalizePath(exception?.path ?? ""))
    .filter((exceptionPath) => !violationsByPath.has(exceptionPath));
  return {
    trackedFiles: normalizedFiles,
    categories: summarizeTrackedFiles(normalizedFiles),
    violations,
    accepted,
    newViolations,
    staleExceptions,
    configurationErrors,
    reviewCandidates: findNamingReviewCandidates(normalizedFiles, baseline),
  };
}

export function listTrackedFiles(root = repositoryRoot, { normalize = true } = {}) {
  return execFileSync(gitExecutable(), ["ls-files", "-z", "--"], { cwd: root })
    .toString("utf8").split("\0").filter(Boolean)
    .map((file) => normalize ? normalizePath(file) : file)
    .sort((left, right) => left.localeCompare(right, "en"));
}

export function loadBaseline(root = repositoryRoot, baselinePath = DEFAULT_BASELINE_PATH) {
  const absolutePath = path.isAbsolute(baselinePath) ? baselinePath : path.join(root, baselinePath);
  return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
}

export function runNamingCheck({ root = repositoryRoot, baselinePath = DEFAULT_BASELINE_PATH } = {}) {
  return validateNaming({ trackedFiles: listTrackedFiles(root), baseline: loadBaseline(root, baselinePath) });
}

function parseArgs(argv) {
  const options = { root: repositoryRoot, baselinePath: DEFAULT_BASELINE_PATH, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--root" && next) { options.root = path.resolve(next); index += 1; }
    else if (arg.startsWith("--root=")) options.root = path.resolve(arg.slice("--root=".length));
    else if (arg === "--baseline" && next) { options.baselinePath = next; index += 1; }
    else if (arg.startsWith("--baseline=")) options.baselinePath = arg.slice("--baseline=".length);
    else if (arg === "--json") options.json = true;
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = runNamingCheck(options);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`File naming audit: ${result.trackedFiles.length} tracked file(s).`);
    for (const [category, count] of Object.entries(result.categories)) console.log(`- ${category}: ${count}`);
    console.log(`Historical naming exceptions accepted: ${result.accepted.length}`);
    console.log(`Non-blocking naming review candidates: ${result.reviewCandidates.length}`);
  }
  const errors = [
    ...result.configurationErrors,
    ...result.newViolations.map((violation) => `new naming violation (${violation.rule}): ${violation.path}`),
    ...result.staleExceptions.map((file) => `stale naming exception: ${file}`),
  ];
  if (errors.length > 0) {
    console.error("File naming check failed.");
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
  } else console.log("File naming check passed: tracked files follow the current convention or an explicit baseline exception.");
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === invokedFile) main();
