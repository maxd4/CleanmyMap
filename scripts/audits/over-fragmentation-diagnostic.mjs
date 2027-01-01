import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { listFunctionSyntaxMetadata } from "../checks/complexity-policy.mjs";
import { normalizeKnipReport, runKnipReport } from "../checks/dead-code-policy.mjs";

export const OVER_FRAGMENTATION_CONFIG = Object.freeze({
  singleUseMaxCyclomatic: 1,
  singleUseMaxStatements: 3,
  smallExtractionMinCognitiveComplexity: 1,
  smallExtractionMaxCognitiveComplexity: 2,
  smallExtractionMaxStatements: 3,
  forwardingChainMinDelegations: 3,
  sourceRoots: ["apps/web/src", "apps/mobile"],
  excludedDirectories: ["node_modules", ".expo", ".next", "dist", "build", "out", "vendor", "__tests__", "tests", "test", "__fixtures__", "fixtures", "generated", "coverage"],
});

const sourceExtensions = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/i;
const testFile = /(?:^|[./_-])(?:test|spec)(?:[./_-]|$)/i;
const functionKinds = new Set([ts.SyntaxKind.FunctionDeclaration, ts.SyntaxKind.MethodDeclaration, ts.SyntaxKind.ArrowFunction, ts.SyntaxKind.FunctionExpression]);
const branchKinds = new Set([ts.SyntaxKind.IfStatement, ts.SyntaxKind.ConditionalExpression, ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement, ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CatchClause, ts.SyntaxKind.CaseClause]);
const logicalKinds = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

function nameOf(node) {
  if (node.name && (ts.isIdentifier(node.name) || ts.isPrivateIdentifier(node.name))) return node.name.text;
  if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) return node.parent.name.text;
  if (ts.isPropertyAssignment(node.parent) && (ts.isIdentifier(node.parent.name) || ts.isStringLiteral(node.parent.name))) return node.parent.name.text;
  return `<anonymous@${node.getStart()}>`;
}

function statements(node) {
  const body = node.body;
  if (!body) return [];
  return ts.isBlock(body) ? [...body.statements] : [body];
}

function complexity(node) {
  const result = { cyclomatic: 1, cognitive: 0 };
  if (node.body) visitComplexity(node.body, node, 0, result);
  return result;
}

function visitComplexity(current, root, nesting, result) {
  if (current !== root && ts.isFunctionLike(current)) return;
  const branch = branchKinds.has(current.kind);
  if (branch) { result.cyclomatic++; result.cognitive += nesting + 1; }
  if (ts.isBinaryExpression(current) && logicalKinds.has(current.operatorToken.kind)) { result.cyclomatic++; result.cognitive++; }
  if (ts.isSwitchStatement(current)) result.cyclomatic--;
  ts.forEachChild(current, (child) => visitComplexity(child, root, nesting + (branch ? 1 : 0), result));
}

function directCall(node) {
  const body = node.body;
  if (!body) return null;
  const expression = ts.isBlock(body) && body.statements.length === 1 && ts.isReturnStatement(body.statements[0])
    ? body.statements[0].expression : body;
  if (!expression || !ts.isCallExpression(expression)) return null;
  const target = expression.expression;
  if (!ts.isIdentifier(target) && !(ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.expression))) return null;
  const args = [...expression.arguments].map((argument) => argument.getText());
  const params = [...node.parameters].map((parameter) => parameter.name.getText());
  const forwards = args.length === params.length && args.every((arg, index) => arg === params[index]);
  return { target: target.getText(), forwards, args };
}

function exclusion(node, file, exportedNames, callbackNames, callbackNodes) {
  const normalized = file.replaceAll("\\", "/");
  const name = nameOf(node);
  return publicBoundaryExclusion(normalized, name, exportedNames)
    ?? reactContextDefaultExclusion(node)
    ?? securityBoundaryExclusion(normalized, name)
    ?? contractBoundaryExclusion(node, name)
    ?? callbackExclusion(node, normalized, name, callbackNames, callbackNodes)
    ?? namedDomainExclusion(name);
}

function reactContextDefaultExclusion(node) {
  let cursor = node;
  while (cursor && !ts.isVariableDeclaration(cursor)) cursor = cursor.parent;
  const name = cursor?.name;
  if (!name || !ts.isIdentifier(name) || !/^(?:DEFAULT|EMPTY)_.*CONTEXT$/i.test(name.text)) return null;
  return /\bcreateContext\s*(?:<[^;]*?>)?\s*\(/.test(node.getSourceFile().text) ? "React Context default value" : null;
}

function publicBoundaryExclusion(normalized, name, exportedNames) {
  if (exportedNames.has(name)) return "public contract export";
  if (/(?:^|\/)(?:page|layout|route|middleware|instrumentation)\.[^/]+$/i.test(normalized)
    || (/^(?:use[A-Z].*)$/.test(name) && (normalized.includes("/hooks/") || normalized.endsWith(".tsx")))) return "framework entry point or React hook";
  return null;
}

function securityBoundaryExclusion(normalized, name) {
  if (/(?:auth|authn|authz|permission|policy|validate|validation|guard|security|ownership|owner|identity)/i.test(`${normalized} ${name}`)) return "security or server validation boundary";
  return null;
}

function contractBoundaryExclusion(node, name) {
  if (/^(?:then|on[A-Z].*)$/.test(name)) return "adapter or event callback contract";
  const leadingText = node.getFullText().slice(0, node.getStart());
  if (/(?:no[- ]?op|stub|interface contract)/i.test(leadingText.slice(-240))) return "documented no-op or contract stub";
  return null;
}

function callbackExclusion(node, normalized, name, callbackNames, callbackNodes) {
  const parent = node.parent;
  if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments?.includes(node)) return "callback or handler passed as an argument";
  if (normalized.endsWith(".tsx")) {
    let ancestor = parent;
    while (ancestor && !ts.isJsxElement(ancestor) && !ts.isJsxSelfClosingElement(ancestor)) {
      if (ts.isJsxAttribute(ancestor)) return "callback or handler passed as an argument";
      ancestor = ancestor.parent;
    }
  }
  if (callbackNames.has(name)) return "callback or handler passed as an argument";
  if (callbackNodes.has(node)) return "callback or handler passed as an argument";
  return null;
}

function namedDomainExclusion(name) {
  if (/adapter|predicate|is[A-Z].*|has[A-Z].*/i.test(name)) return "named adapter or domain predicate";
  return null;
}

function singleUseTrivialExclusion(record) {
  const { file, name, node } = record;
  if (/\.(?:ts|tsx)$/i.test(file) && /^use[A-Z]/.test(name)) return "React hook";
  if (/\.tsx$/i.test(file) && /^[A-Z]/.test(name) && containsJsx(node)) return "local React component";
  if (/^(?:format|create[A-Z].*Icon)/.test(name) || /(?:Label|Copy)$/.test(name) || /^formatted/i.test(name)) return "UI formatting, icon, or label helper";
  if (/^(?:assert|ensure|require|throw)/i.test(name)) return "domain guard or assertion";
  return null;
}

function containsJsx(node) {
  let found = false;
  const visit = (current) => {
    if (found || (current !== node && ts.isFunctionLike(current))) return;
    if (ts.isJsxElement(current) || ts.isJsxSelfClosingElement(current) || ts.isJsxFragment(current)) {
      found = true;
      return;
    }
    ts.forEachChild(current, visit);
  };
  visit(node);
  return found;
}

function exportedNames(sourceFile) {
  const names = new Set();
  for (const statement of sourceFile.statements) {
    if (!ts.canHaveModifiers(statement) || !ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (statement.name) names.add(statement.name.text);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
    }
  }
  return names;
}

function callbackMetadata(sourceFile, nodes) {
  const callbackNames = new Set();
  const callbackNodes = new WeakSet();
  function findCallbacks(node) {
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && node.arguments) {
      for (const argument of node.arguments) {
        if (ts.isIdentifier(argument)) callbackNames.add(argument.text);
          else if (functionKinds.has(argument.kind)) callbackNodes.add(argument);
      }
    }
    ts.forEachChild(node, findCallbacks);
  }
  findCallbacks(sourceFile);
  for (const callback of nodes) {
    let parent = callback.parent;
      while (parent && !functionKinds.has(parent.kind)) parent = parent.parent;
    if (!parent || !callbackNodes.has(parent)) continue;
    let cursor = callback.parent;
    let returnedByCallback = parent.body === callback;
    while (cursor && cursor !== parent) {
      if (ts.isReturnStatement(cursor) && cursor.expression === callback) { returnedByCallback = true; break; }
      cursor = cursor.parent;
    }
    if (returnedByCallback) callbackNodes.add(callback);
  }
  return { callbackNames, callbackNodes };
}

function createRecords(sources) {
  const records = [];
  for (const [file, text] of [...sources].sort(([a], [b]) => a.localeCompare(b))) {
    const metadata = listFunctionSyntaxMetadata(file, text);
    const sourceFile = metadata[0]?.sourceFile ?? ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
    const nodes = metadata.map((entry) => entry.node);
    const callbacks = callbackMetadata(sourceFile, nodes);
    const exports = exportedNames(sourceFile);
    for (const entry of metadata) {
      const { node } = entry;
      records.push({ file, name: nameOf(node), node, sourceFile, metadata: entry, complexity: complexity(node),
        instructionCount: statements(node).length, call: directCall(node), consumers: 0, callers: [],
        exportedNames: exports, ...callbacks });
    }
  }
  const returnedByHooks = hookReturnedFunctions(records);
  for (const record of records) record.returnedByHook = returnedByHooks.has(record.node);
  return records;
}

function hookReturnedFunctions(records) {
  const namedRecords = new Map();
  for (const record of records) {
    let names = namedRecords.get(record.sourceFile);
    if (!names) { names = new Map(); namedRecords.set(record.sourceFile, names); }
    const matches = names.get(record.name) ?? [];
    matches.push(record.node);
    names.set(record.name, matches);
  }
  const returned = new WeakSet();
  const addNamed = (sourceFile, name) => {
    for (const node of namedRecords.get(sourceFile)?.get(name) ?? []) returned.add(node);
  };
  for (const hook of records.filter((record) => /^use[A-Z]/.test(record.name))) {
    function visit(node) {
      if (node !== hook.node && ts.isFunctionLike(node)) return;
      if (ts.isReturnStatement(node) && node.expression && ts.isObjectLiteralExpression(node.expression)) {
        for (const property of node.expression.properties) {
          if (ts.isShorthandPropertyAssignment(property)) addNamed(hook.sourceFile, property.name.text);
          else if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.initializer)) addNamed(hook.sourceFile, property.initializer.text);
          else if (ts.isPropertyAssignment(property) && functionKinds.has(property.initializer.kind)) returned.add(property.initializer);
          else if (functionKinds.has(property.kind) && namedRecords.get(hook.sourceFile)) returned.add(property);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(hook.node);
  }
  return returned;
}

function collectConsumers(records) {
  const callsByFile = new Map();
  for (const record of records) {
    if (!callsByFile.has(record.sourceFile)) callsByFile.set(record.sourceFile, new Map());
    const calls = callsByFile.get(record.sourceFile);
    if (!calls.has(record.name)) calls.set(record.name, []);
    calls.get(record.name).push(record);
  }
  for (const sourceFile of new Set(records.map((record) => record.sourceFile))) {
    const calls = callsByFile.get(sourceFile);
    function visit(node) {
      const identifier = ts.isCallExpression(node) && ts.isIdentifier(node.expression) ? node.expression
        : ts.isIdentifier(node) && !ts.isDeclarationName(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
          && !(ts.isCallExpression(node.parent) && node.parent.expression === node) ? node : null;
      if (identifier) for (const target of calls.get(identifier.text) ?? []) {
        target.consumers++;
        target.callers.push(nameOf(node.parent));
      }
      ts.forEachChild(node, visit);
    }
    visit(sourceFile);
  }
}

function indexCalls(records) {
  const byFile = new Map();
  for (const record of records) {
    if (!byFile.has(record.sourceFile)) byFile.set(record.sourceFile, new Map());
    const byName = byFile.get(record.sourceFile);
    if (!byName.has(record.name)) byName.set(record.name, []);
    byName.get(record.name).push(record);
  }
  return byFile;
}

function callChain(record, byFile) {
  const chain = [];
  const seen = new Set();
  let cursor = record;
  while (cursor?.call && !seen.has(cursor)) {
    seen.add(cursor);
    chain.push(cursor.name);
    const next = byFile.get(cursor.sourceFile)?.get(cursor.call.target)?.[0];
    if (!next) { chain.push(cursor.call.target); return chain; }
    cursor = next;
  }
  if (cursor && !seen.has(cursor)) chain.push(cursor.name);
  return chain;
}

function rulesFor(record, { config, knipFindings, incomingForwarders, chain, excluded, dynamic }) {
  const rules = [];
  const usesIntlFormatting = /\bIntl\s*\./.test(record.node.getText());
  if (record.call?.forwards && record.consumers < 2 && !record.returnedByHook && !usesIntlFormatting) {
    rules.push(["TRIVIAL_WRAPPER", "transmet ses paramètres et son résultat sans transformation", "high"]);
  }
  const excludedSingleUse = singleUseTrivialExclusion(record) || usesIntlFormatting;
  const trivialHelper = singleUseTrivialRule(record, config, excludedSingleUse);
  if (trivialHelper) rules.push(trivialHelper);
  const smallExtraction = singleUseSmallExtractionRule(record, config, excludedSingleUse);
  if (smallExtraction) rules.push(smallExtraction);
  const forwarding = forwardingChainRule(record, config, incomingForwarders, chain);
  if (forwarding) rules.push(forwarding);
  const empty = emptyImplementationRule(record);
  if (empty) rules.push(empty);
  const unreachable = unreachableRule(record, knipFindings, dynamic, excluded);
  if (unreachable) rules.push(unreachable);
  return rules;
}

function singleUseTrivialRule(record, config, excluded) {
  if (excluded || record.consumers !== 1 || record.complexity.cognitive !== 0) return null;
  if (record.complexity.cyclomatic > config.singleUseMaxCyclomatic) return null;
  if (record.instructionCount > config.singleUseMaxStatements) return null;
  const confidence = record.instructionCount === 1 ? "medium" : "low";
  return ["SINGLE_USE_TRIVIAL_HELPER", "fonction triviale avec un seul consommateur interne", confidence];
}

function singleUseSmallExtractionRule(record, config, excluded) {
  if (excluded || record.consumers !== 1 || record.name.startsWith("<anonymous")) return null;
  if (record.complexity.cognitive < config.smallExtractionMinCognitiveComplexity) return null;
  if (record.complexity.cognitive > config.smallExtractionMaxCognitiveComplexity) return null;
  if (record.instructionCount > config.smallExtractionMaxStatements) return null;
  return ["SINGLE_USE_SMALL_EXTRACTION", "petite extraction nommée à un seul consommateur, à examiner", "low"];
}

function forwardingChainRule(record, config, incomingForwarders, chain) {
  if (!record.call?.forwards || record.name.startsWith("<anonymous") || incomingForwarders.has(record.name)
    || chain.length < config.forwardingChainMinDelegations || chain.length !== new Set(chain).size) return null;
  return ["FORWARDING_CHAIN", "chaîne de délégations successives sans logique propre", "high"];
}

function emptyImplementationRule(record) {
  if (ts.isConstructorDeclaration(record.node)) return null;
  return statements(record.node).length === 0 ? ["EMPTY_IMPLEMENTATION", "corps réellement vide", "medium"] : null;
}

function unreachableRule(record, knipFindings, dynamic, excluded) {
  const dead = knipFindings.some((finding) => finding.file === record.file && finding.name === record.name && ["exports", "files"].includes(finding.type));
  if (!dead || !(record.consumers === 0 || dynamic) || (excluded && excluded !== "public contract export")) return null;
  const reason = dynamic ? "Knip ne trouve pas d’usage; présence de motifs d’usage dynamique" : "aucun chemin d’utilisation trouvé par Knip";
  return ["UNREACHABLE_FUNCTION", reason, dynamic ? "low" : "high"];
}

function findingsFor(records, context) {
  const findings = [];
  for (const record of records) {
    const excluded = exclusion(record.node, record.file, record.exportedNames, record.callbackNames, record.callbackNodes);
    const dynamic = record.sourceFile.text.includes(record.name)
      && /(?:\[[^\]]+\]|Object\.(?:keys|values|entries)|(?:require|import)\s*\()/m.test(record.sourceFile.text);
    const chain = callChain(record, context.byName);
    for (const [rule, reason, confidence] of rulesFor(record, { ...context, chain, excluded, dynamic })) {
      findings.push({ file: record.file, function: record.name, cyclomaticComplexity: record.complexity.cyclomatic,
        cognitiveComplexity: record.complexity.cognitive, instructionCount: record.instructionCount, consumerCount: record.consumers,
        callChain: chain, rule, reason, confidence,
        ...(excluded && !(rule === "UNREACHABLE_FUNCTION" && excluded === "public contract export")
          ? { status: "excluded", exclusionReason: excluded } : {}) });
    }
  }
  return findings;
}

export function analyzeSources(sources, { config = OVER_FRAGMENTATION_CONFIG, knipFindings = [], deadCodeReport = null, duplicationReport = null } = {}) {
  const resolvedKnipFindings = knipFindings.length ? knipFindings : deadCodeReport?.currentFindings ?? deadCodeReport?.findings ?? [];
  const records = createRecords(sources);
  collectConsumers(records);
  const incomingForwarders = new Set(records.map((record) => record.call?.target).filter(Boolean));
  const findings = findingsFor(records, { config, knipFindings: resolvedKnipFindings, incomingForwarders, byName: indexCalls(records) });
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.function.localeCompare(b.function) || a.rule.localeCompare(b.rule));
  return { schemaVersion: 1, configuration: config,
    integrations: { complexity: "TypeScript AST inventory and metrics; no policy threshold is evaluated",
      consumers: "static identifier and call references within the same source file",
      deadCode: resolvedKnipFindings.length ? `Knip findings reused (${resolvedKnipFindings.length})` : "no Knip findings supplied",
      duplication: duplicationReport ? `same-run duplication report reused (${duplicationReport.measurementStatus ?? "status unavailable"})`
        : "NOT_MEASURED: no same-snapshot jscpd report was available; no duplicate-function detector is introduced" },
    findings };
}

function collectSources(root = process.cwd(), config = OVER_FRAGMENTATION_CONFIG) {
  const files = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory() && config.excludedDirectories.includes(entry.name)) continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && sourceExtensions.test(entry.name) && !/\.d\.ts$/i.test(entry.name)
        && !/\.generated\.[^.]+$/i.test(entry.name) && !testFile.test(entry.name)) files.push(absolute);
    }
  }
  for (const sourceRoot of config.sourceRoots) walk(path.join(root, sourceRoot));
  return files.map((absolute) => [path.relative(root, absolute).replaceAll("\\", "/"), fs.readFileSync(absolute, "utf8")]);
}

export function buildOverFragmentationReport({ root = process.cwd(), scope = "all", knipFindings = [], deadCodeReport = null, duplicationReport = null } = {}) {
  const sourceRoots = scope === "web" ? ["apps/web/src"] : scope === "mobile" ? ["apps/mobile"] : OVER_FRAGMENTATION_CONFIG.sourceRoots;
  const config = { ...OVER_FRAGMENTATION_CONFIG, sourceRoots };
  return analyzeSources(new Map(collectSources(root, config)), { config, knipFindings, deadCodeReport, duplicationReport });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    const knipFindings = normalizeKnipReport(runKnipReport());
    const report = buildOverFragmentationReport({ knipFindings });
    const jsonPath = process.argv.find((arg) => arg.startsWith("--json="))?.slice(7);
    if (jsonPath) {
      fs.mkdirSync(path.dirname(path.resolve(jsonPath)), { recursive: true });
      fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    }
    const counts = Object.groupBy(report.findings, (item) => `${item.rule}/${item.confidence}/${item.status ?? "active"}`);
    console.error(`Over-fragmentation: ${report.findings.length} findings (${Object.entries(counts).map(([key, value]) => `${key}=${value.length}`).join(", ") || "aucun"})`);
    if (jsonPath) console.error(`JSON: ${jsonPath}`); else process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
