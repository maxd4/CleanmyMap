#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SOURCE_ROOTS = ["apps/web/src", "apps/mobile"];
const EXCLUDED_DIRECTORIES = new Set([
  "node_modules", ".next", ".expo", "dist", "build", "out", "coverage", "generated", "vendor",
  "__tests__", "tests", "test", "__fixtures__", "fixtures",
]);
const SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?)$/i;
const TEST_FILE = /(?:^|[./_-])(?:test|spec)(?:[./_-]|$)/i;
const RULES = Object.freeze({
  EMPTY_CATCH: "high",
  SUPABASE_COUNT_COALESCE_ZERO: "high",
  FETCH_WITHOUT_SIGNAL: "high",
  SUPABASE_SELECT_UNBOUNDED: "medium",
  DYNAMIC_PROMISE_ALL: "medium",
});
const RULE_GROUPS = Object.freeze({
  "silent-failures": ["EMPTY_CATCH", "SUPABASE_COUNT_COALESCE_ZERO"],
  "unbounded-io": ["FETCH_WITHOUT_SIGNAL", "SUPABASE_SELECT_UNBOUNDED", "DYNAMIC_PROMISE_ALL"],
});

function parseArgs(argv) {
  const options = { rule: null, scope: null, json: null, help: false };
  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--rule=")) {
      options.rule = arg.slice("--rule=".length);
      if (!Object.hasOwn(RULE_GROUPS, options.rule)) throw new Error("RUNTIME_HAZARDS_ARGUMENT_INVALID");
    } else if (arg.startsWith("--scope=")) {
      options.scope = arg.slice("--scope=".length);
      if (!options.scope.trim()) throw new Error("RUNTIME_HAZARDS_ARGUMENT_INVALID");
    } else if (arg.startsWith("--json=")) {
      options.json = arg.slice("--json=".length);
      if (!options.json.trim()) throw new Error("RUNTIME_HAZARDS_ARGUMENT_INVALID");
    } else throw new Error("RUNTIME_HAZARDS_ARGUMENT_INVALID");
  }
  return options;
}

function normalizedRelative(root, candidate) {
  const absolute = path.resolve(root, candidate);
  const relative = path.relative(root, absolute).replaceAll("\\", "/");
  if (!relative || relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) return null;
  return relative;
}

function resolveScope(root, requestedScope) {
  if (!requestedScope) return SOURCE_ROOTS.filter((sourceRoot) => fs.existsSync(path.join(root, sourceRoot)));
  if (path.isAbsolute(requestedScope)) throw new Error("RUNTIME_HAZARDS_SCOPE_INVALID");
  const relative = normalizedRelative(root, requestedScope);
  const normalized = relative?.replaceAll("\\", "/");
  if (!normalized || !SOURCE_ROOTS.some((sourceRoot) => normalized === sourceRoot || normalized.startsWith(`${sourceRoot}/`))) {
    throw new Error("RUNTIME_HAZARDS_SCOPE_INVALID");
  }
  const absolute = path.join(root, normalized);
  if (!fs.existsSync(absolute)) throw new Error("RUNTIME_HAZARDS_SCOPE_INVALID");
  const resolvedScope = fs.realpathSync(absolute);
  const isInsideAllowedRoot = SOURCE_ROOTS.some((sourceRoot) => {
    const allowedRoot = path.join(root, sourceRoot);
    if (!fs.existsSync(allowedRoot)) return false;
    const relative = path.relative(fs.realpathSync(allowedRoot), resolvedScope);
    return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  });
  if (!isInsideAllowedRoot) throw new Error("RUNTIME_HAZARDS_SCOPE_INVALID");
  return [normalized];
}

function collectSources(root, sourceRoots) {
  const files = [];
  const visitDirectory = (absolute, relative) => {
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isDirectory() && EXCLUDED_DIRECTORIES.has(entry.name)) continue;
      const childPath = path.join(absolute, entry.name);
      const childRelative = `${relative}/${entry.name}`;
      if (entry.isDirectory()) visitDirectory(childPath, childRelative);
      else if (entry.isFile() && SOURCE_EXTENSION.test(entry.name) && !/\.d\.ts$/i.test(entry.name)
        && !/\.generated\.[^.]+$/i.test(entry.name) && !TEST_FILE.test(entry.name)) {
        files.push([childRelative, fs.readFileSync(childPath, "utf8")]);
      }
    }
  };
  for (const sourceRoot of sourceRoots) {
    const absolute = path.join(root, sourceRoot);
    if (!fs.existsSync(absolute)) continue;
    const stat = fs.statSync(absolute);
    if (stat.isFile()) {
      if (SOURCE_EXTENSION.test(absolute) && !/\.d\.ts$/i.test(absolute)
        && !/\.generated\.[^.]+$/i.test(absolute) && !TEST_FILE.test(absolute)) {
        files.push([sourceRoot, fs.readFileSync(absolute, "utf8")]);
      }
    } else visitDirectory(absolute, sourceRoot);
  }
  return files.sort(([left], [right]) => left.localeCompare(right));
}

function methodName(expression) {
  return ts.isPropertyAccessExpression(expression) ? expression.name.text : null;
}

function containsCallMethod(expression, method) {
  if (ts.isCallExpression(expression)) {
    if (methodName(expression.expression) === method) return true;
    return ts.isPropertyAccessExpression(expression.expression)
      && containsCallMethod(expression.expression.expression, method);
  }
  return ts.isPropertyAccessExpression(expression) && containsCallMethod(expression.expression, method);
}

function callName(expression) {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return null;
}

function isFetchCall(call) {
  const expression = call.expression;
  if (ts.isIdentifier(expression)) return expression.text === "fetch";
  return ts.isPropertyAccessExpression(expression) && expression.name.text === "fetch"
    && ts.isIdentifier(expression.expression) && ["globalThis", "window"].includes(expression.expression.text);
}

function hasSignalOption(call) {
  const options = call.arguments[1];
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  return options.properties.some((property) => {
    if (ts.isPropertyAssignment(property) || ts.isMethodDeclaration(property) || ts.isGetAccessor(property)) {
      return (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === "signal";
    }
    return ts.isShorthandPropertyAssignment(property) && property.name.text === "signal";
  });
}

function selectHasHeadOption(call) {
  return call.arguments.some((argument) => ts.isObjectLiteralExpression(argument)
    && argument.properties.some((property) => ts.isPropertyAssignment(property)
      && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === "head"
      && property.initializer.kind === ts.SyntaxKind.TrueKeyword));
}

function selectHasBoundParent(call) {
  let current = call;
  while (current.parent) {
    const parent = current.parent;
    if (ts.isPropertyAccessExpression(parent) && parent.expression === current) {
      const method = parent.name.text;
      if (["limit", "range", "single", "maybeSingle"].includes(method)) return true;
      current = parent;
      continue;
    }
    if (ts.isCallExpression(parent) && parent.expression === current) {
      current = parent;
      continue;
    }
    break;
  }
  return false;
}

function isDynamicPromiseAll(call) {
  if (callName(call.expression) !== "all" || !ts.isPropertyAccessExpression(call.expression)
    || !ts.isIdentifier(call.expression.expression) || call.expression.expression.text !== "Promise") return false;
  const iterable = call.arguments[0];
  if (!iterable || !ts.isCallExpression(iterable) || methodName(iterable.expression) !== "map"
    || !ts.isPropertyAccessExpression(iterable.expression)) return false;
  const receiverText = iterable.expression.expression.getText();
  return !/\b(?:chunk|chunks|chunked|batch|batches|batched|slice|sliced|limit|limited|take|taken|page|pages|paginate|paginated)\b/i.test(receiverText);
}

function catchIsLoggedOrRethrown(catchClause) {
  const body = catchClause.block.getText();
  return /\bthrow\b/.test(body) || /\b(?:console|logger|log|sentry)\s*\./i.test(body)
    || /\b(?:captureException|reportError|logError|log|warn|error|debug|info)\s*\(/i.test(body);
}

function inspectCountCoalesce(node, add) {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) return;
  const left = node.left;
  const isCount = (ts.isPropertyAccessExpression(left) && left.name.text === "count")
    || (ts.isElementAccessExpression(left) && left.argumentExpression
      && ts.isStringLiteral(left.argumentExpression) && left.argumentExpression.text === "count");
  if (isCount && ts.isNumericLiteral(node.right) && Number(node.right.text) === 0) {
    add(node, "SUPABASE_COUNT_COALESCE_ZERO", "count is converted to zero when unknown");
  }
}

function inspectCall(node, add) {
  if (isFetchCall(node) && !hasSignalOption(node)) add(node, "FETCH_WITHOUT_SIGNAL", "fetch call has no signal option");
  const isSupabaseSelect = ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "select"
    && containsCallMethod(node.expression.expression, "from");
  if (isSupabaseSelect && !selectHasHeadOption(node) && !selectHasBoundParent(node)) {
    add(node, "SUPABASE_SELECT_UNBOUNDED", "Supabase select has no limit, range, single, maybeSingle, or head option");
  }
  if (isDynamicPromiseAll(node)) add(node, "DYNAMIC_PROMISE_ALL", "Promise.all receives a map over an unbatched expression");
}

function analyzeSource(file, source) {
  const findings = [];
  const scriptKind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".jsx") ? ts.ScriptKind.JSX
    : /\.[cm]?js$/i.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind);
  const add = (node, rule, detail, severity = RULES[rule]) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    findings.push({ rule, severity, file, line: line + 1, detail });
  };
  const visit = (node) => {
    if (ts.isCatchClause(node) && !catchIsLoggedOrRethrown(node)) {
      const empty = node.block.statements.length === 0;
      add(node, "EMPTY_CATCH", empty ? "catch has no statements" : "catch does not rethrow or log", empty ? "high" : "medium");
    }
    inspectCountCoalesce(node, add);
    if (ts.isCallExpression(node)) inspectCall(node, add);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

export function analyzeRuntimeHazards(sources, { rule = null, sourceRoots = [] } = {}) {
  if (rule !== null && !Object.hasOwn(RULE_GROUPS, rule)) throw new Error("RUNTIME_HAZARDS_RULE_INVALID");
  const allowedRules = rule ? new Set(RULE_GROUPS[rule]) : null;
  const findings = [...sources.entries()].sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([file, source]) => analyzeSource(file.replaceAll("\\", "/"), source))
    .filter((finding) => !allowedRules || allowedRules.has(finding.rule))
    .sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line || left.rule.localeCompare(right.rule));
  return {
    schemaVersion: 1,
    sourceRoots: [...sourceRoots],
    ruleGroup: rule,
    rules: rule ? RULE_GROUPS[rule].slice() : Object.keys(RULES),
    summary: {
      findingCount: findings.length,
      high: findings.filter((finding) => finding.severity === "high").length,
      medium: findings.filter((finding) => finding.severity === "medium").length,
    },
    findings,
  };
}

export function buildRuntimeHazardsReport({ root = REPO_ROOT, scope = null, rule = null } = {}) {
  const roots = resolveScope(root, scope);
  return analyzeRuntimeHazards(new Map(collectSources(root, roots)), { rule, sourceRoots: roots });
}

function renderSummary(report, scope) {
  return [
    `Runtime hazards: ${report.summary.findingCount} finding(s)`,
    `high=${report.summary.high}`,
    `medium=${report.summary.medium}`,
    `scope=${scope ?? "apps/web/src,apps/mobile"}`,
  ].join("; ");
}

async function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      process.stdout.write("Usage: audit:runtime-hazards [--rule=silent-failures|unbounded-io] [--scope=<path>] [--json=<path>]\n");
      return 0;
    }
    const report = buildRuntimeHazardsReport({ rule: options.rule, scope: options.scope });
    if (options.json) {
      const jsonPath = path.resolve(options.json);
      fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
      fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    } else process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.stderr.write(`${renderSummary(report, options.scope)}\n`);
    return 0;
  } catch (error) {
    const safeCodes = new Set(["RUNTIME_HAZARDS_ARGUMENT_INVALID", "RUNTIME_HAZARDS_SCOPE_INVALID", "RUNTIME_HAZARDS_RULE_INVALID"]);
    const code = error instanceof Error && safeCodes.has(error.message) ? error.message : "RUNTIME_HAZARDS_EXECUTION_FAILED";
    process.stderr.write(`${code}\n`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
