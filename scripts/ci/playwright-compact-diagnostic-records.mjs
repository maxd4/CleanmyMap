import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import * as investigationState from "./validation-investigation-state.mjs";
import * as redactionTools from "./diagnostic-redaction.mjs";
import { suiteTestOutcome, visitReportSuiteTests, visitSuiteTests } from "./playwright-compact-diagnostic-suite.mjs";
const createInvestigationSignatureId = investigationState.createInvestigationSignatureId ?? investigationState.default?.createInvestigationSignatureId;
const redactDiagnosticSecrets = redactionTools.redactDiagnosticSecrets ?? redactionTools.default?.redactDiagnosticSecrets;
const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;
const INFRASTRUCTURE_ERROR_PATTERNS = Object.freeze([
  /timeout|timed out|ECONN|ENOTFOUND|socket hang up/i,
  /browser.*(?:closed|crashed)|webServer|process.*exit/i,
  /no tests found|test discovery|cannot find module|module_not_found/i,
  /committed application and pilot-harness|candidate identity cannot be inferred/i,
]);

export function clean(value, max = 500) {
  if (value === undefined || value === null) return null;
  return redactDiagnosticSecrets(value)
    .replace(UUID, "[REDACTED_ID]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/https?:\/\/[^\s)]+/g, (url) => {
      try {
        const parsed = new URL(url);
        parsed.username = "";
        parsed.password = "";
        parsed.search = "";
        parsed.hash = "";
        return parsed.toString();
      } catch {
        return "[REDACTED_URL]";
      }
    })
    .replace(/(?:[A-Z]:)?[\\/](?:[^\\/\s:]+[\\/])+([^\\/\s:]+\.(?:spec|test)\.[cm]?[jt]sx?)/gi, "$1")
    .slice(0, max);
}

function numeric(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function classify(text) {
  if (INFRASTRUCTURE_ERROR_PATTERNS.some((pattern) => pattern.test(text))) {
    return "infrastructure";
  }
  if (/unauthorized|forbidden|401|403|sign.?in|auth(?:entication|orization)?|clerk|session/i.test(text)) return "authentication";
  if (/expected:|received:|toBe|toEqual|toHave|assertion|expect\(/i.test(text)) return "assertion";
  if (/business|not found|invalid state|conflict|denied|not allowed/i.test(text)) return "business";
  return "unknown";
}

function classifyDiagnosticDomain(text, category) {
  if (/unauthorized|forbidden|401|403|sign.?in|auth(?:entication|orization)?|clerk|session|rls|permission/i.test(text) || category === "authentication") {
    return {
      kind: "AuthN/AuthZ",
      supposedCause: "Accès refusé ou session/autorisation Clerk/RLS non valide pour la ressource ciblée (hypothèse).",
    };
  }
  if (/seed|fixture|E2E_FIXTURE|ephemeral.*credential|managed.*user|global setup|teardown/i.test(text)) {
    return {
      kind: "fixture",
      supposedCause: "Données de fixture éphémères ou compte temporaire absents/incohérents (hypothèse).",
    };
  }
  if (/sqlstate|postgres|supabase|pgrst|schema cache|235\d\d|40001|42501|migration|persist|upsert|insert|update|delete/i.test(text)) {
    return {
      kind: "persistance",
      supposedCause: "Contrainte SQL, cache de schéma PostgREST ou écriture Supabase rejetée (hypothèse).",
    };
  }
  if (/ECONN|ENOTFOUND|ETIMEDOUT|429|rate limit|webServer|supabase.*start|docker|network|environment|env|cannot find module|module_not_found/i.test(text)) {
    return {
      kind: "environnement",
      supposedCause: "Service local, variable d'environnement, dépendance ou quota temporairement indisponible (hypothèse).",
    };
  }
  if (/timeout|timed out|browser.*(?:closed|crashed)|target page|navigation|strict mode violation|hydration|aborted/i.test(text) || category === "infrastructure") {
    return {
      kind: "runtime",
      supposedCause: "Latence de rendu/hydratation, sélecteur ambigu ou interruption du runtime navigateur/Next.js (hypothèse).",
    };
  }
  return {
    kind: "assertion",
    supposedCause: "Écart entre l'état ou le contrat observé et l'assertion attendue (hypothèse).",
  };
}

function normalizeFailureText(value) {
  return String(value ?? "")
    .replace(UUID, "<ID>")
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g, "<TIMESTAMP>")
    .replace(/\b\d+(?:\.\d+)?\s*(?:ms|s)\b/gi, "<DURATION>")
    .replace(/:\d{2,5}\b/g, ":<PORT>")
    .replace(/\b\d{4,}\b/g, "<NUM>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export function safeSpecFile(value) {
  const raw = String(value ?? "").replaceAll("\\", "/");
  const match = raw.match(/(?:^|\/)e2e\/(.+)$/i);
  const relative = raw.startsWith("e2e/") ? raw : match ? `e2e/${match[1]}` : "";
  if (!relative || relative.split("/").some((part) => part === "..") || !/\.(?:spec|test)\.[cm]?[jt]sx?$/i.test(relative)) return null;
  return relative;
}

function shellQuotePowerShell(value) { return `'${String(value).replaceAll("'", "''")}'`; }
function exactGrep(title) { return `^${String(title).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`; }

function extractBusinessState(text) {
  const httpStatus = text.match(/\b(?:HTTP|status|Received:?)\s*(\d{3})\b/i)?.[1] ?? null;
  const sqlstate = text.match(/\bSQLSTATE\s*([0-9A-Z]{5})\b/i)?.[1] ?? null;
  const route = text.match(/\/api\/[a-z0-9/_-]+/i)?.[0] ?? text.match(/\/(?:actions|reports|reglages|spogomi|sections|sponsor-portal|dashboard)[a-z0-9/_-]*/i)?.[0] ?? null;
  const state = {};
  if (httpStatus) state.httpStatus = Number(httpStatus);
  if (sqlstate) state.sqlstate = sqlstate;
  if (route) state.route = clean(route, 80);
  return Object.keys(state).length > 0 ? state : null;
}

function buildReproCommand({ file, projectName, scenarioTitle }) {
  const specPath = safeSpecFile(file);
  const project = clean(projectName, 80);
  if (!specPath || !project || !scenarioTitle) return null;
  const parts = ["npx playwright test", shellQuotePowerShell(specPath), "--project", shellQuotePowerShell(project), "--grep", shellQuotePowerShell(exactGrep(scenarioTitle))];
  return parts.join(" ");
}

function buildObservedFacts({ phase, file, line, code, businessState, assertion }) {
  const facts = [];
  if (phase) facts.push(`phase=${phase}`);
  if (file) facts.push(`loc=${file}${line ? `:${line}` : ""}`);
  if (code) facts.push(`code=${code}`);
  if (businessState?.httpStatus) facts.push(`http=${businessState.httpStatus}`);
  if (businessState?.sqlstate) facts.push(`sqlstate=${businessState.sqlstate}`);
  if (assertion) facts.push(`msg=${clean(assertion, 90)}`);
  return facts;
}

function finalErrors(result) {
  if (Array.isArray(result?.errors) && result.errors.length) return result.errors;
  return result?.error ? [result.error] : [];
}

function recordPlaywrightFailure({ error, test, projectName, titlePath, lastStep }) {
  const message = String(error.message ?? error.value ?? error.name ?? "Playwright test failed");
  const fullText = `${message} ${error.stack ?? ""}`;
  const locationMatch = String(error.stack ?? "").match(/(?:^|\n)\s*at .*?\((?:.*?[\\/])?([^\\/:\s]+\.[cm]?[jt]sx?):(\d+):(\d+)\)/);
  const category = classify(fullText);
  const file = safeSpecFile(test.location?.file ?? locationMatch?.[1]) ?? "unknown";
  const line = Number.isInteger(test.location?.line) ? test.location.line : locationMatch ? Number(locationMatch[2]) : null;
  const assertion = clean(message.split("\n")[0]);
  const code = clean(error.code ?? error.name ?? "TEST_FAILURE");
  const businessState = extractBusinessState(fullText);
  const domain = classifyDiagnosticDomain(fullText, category);
  return {
    phase: "test",
    scenario: clean([...titlePath, projectName].filter(Boolean).join(" › ")),
    file,
    line,
    assertion,
    expected: clean(error.expected ?? message.match(/Expected:\s*(.+)/)?.[1]),
    actual: clean(error.actual ?? message.match(/Received:\s*(.+)/)?.[1]),
    code,
    category,
    diagnosticKind: domain.kind,
    observedFacts: buildObservedFacts({ phase: "test", file, line, code, businessState, assertion }),
    supposedCause: domain.supposedCause,
    functionalStep: clean(lastStep ?? test.title ?? "test", 100),
    businessState,
    reproCommand: buildReproCommand({ file, projectName, scenarioTitle: test.title }),
    detail: clean(message.split("\n")[0], 240),
    _sourceFile: test.location?.file,
    _text: fullText,
  };
}

function recordsFromPlaywrightSuite(suite) {
  const records = [];
  visitSuiteTests(suite, (test) => {
    const outcome = suiteTestOutcome(test);
    if (outcome !== "unexpected") return;
    const finalResult = Array.isArray(test.results) ? test.results.at(-1) : null;
    if (!finalResult) return;
    const errors = finalErrors(finalResult);
    const projectName = test.parent?.project?.()?.name;
    const titlePath = typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean);
    const lastStep = Array.isArray(finalResult.steps) ? finalResult.steps.at(-1)?.title : null;
    for (const error of errors) records.push(recordPlaywrightFailure({ error, test, projectName, titlePath, lastStep }));
  });
  return records;
}

function reportFailureLocation(node, spec, error) {
  const locationMatch = String(error.stack ?? "").match(/(?:^|\n)\s*at .*?\((?:.*?[\\/])?([^\\/:\s]+\.[cm]?[jt]sx?):(\d+):(\d+)\)/);
  const file = safeSpecFile(spec.file ?? node.file) ?? clean(locationMatch?.[1] ?? spec.file ?? node.file ?? "unknown");
  const line = Number.isInteger(spec.line) ? spec.line : locationMatch ? Number(locationMatch[2]) : null;
  return { file, line };
}

function reportFailureRecord({ node, spec, test, parents, result, error }) {
  const expected = error.expected ?? String(error.message ?? "").match(/Expected:\s*(.+)/)?.[1];
  const actual = error.actual ?? String(error.message ?? "").match(/Received:\s*(.+)/)?.[1];
  const { file, line } = reportFailureLocation(node, spec, error);
  const fullText = `${error.message ?? ""} ${error.stack ?? ""}`;
  const category = classify(fullText);
  const assertion = clean(error.message?.split("\n")[0] ?? error.name ?? "failure");
  const code = clean(error.code ?? error.name);
  const phase = clean(result.phase ?? result.status ?? "test");
  const businessState = extractBusinessState(fullText);
  const domain = classifyDiagnosticDomain(fullText, category);
  const scenarioTitle = [...parents, spec.title].filter(Boolean).join(" › ");
  return {
    phase,
    scenario: clean([...parents, spec.title, test.projectName].filter(Boolean).join(" › ")),
    file,
    line,
    assertion,
    expected: clean(expected),
    actual: clean(actual),
    code,
    category,
    diagnosticKind: domain.kind,
    observedFacts: buildObservedFacts({ phase, file, line, code, businessState, assertion }),
    supposedCause: domain.supposedCause,
    functionalStep: clean(spec.title ?? phase, 100),
    businessState,
    reproCommand: buildReproCommand({ file, projectName: test.projectName, scenarioTitle }),
    detail: clean(error.message?.split("\n")[0] ?? error.stack?.split("\n")[0], 240),
    _sourceFile: spec.file ?? node.file,
    _text: fullText,
  };
}

function appendReportTestErrors(records, node, spec, test, parents) {
  const outcome = suiteTestOutcome(test);
  const finalResult = (Array.isArray(test.results) ? test.results : []).at(-1);
  if (["expected", "flaky", "skipped"].includes(outcome)) return;
  if (finalResult?.status === "passed" && outcome !== "unexpected") return;
  for (const result of finalResult ? [finalResult] : []) {
    for (const error of finalErrors(result)) records.push(reportFailureRecord({ node, spec, test, parents, result, error }));
  }
}

function recordsFromSuiteReport(suite) {
  const records = [];
  visitReportSuiteTests({ suites: [suite] }, ({ node, spec, test, nodeParents }) => {
    appendReportTestErrors(records, node, spec, test, nodeParents);
  });
  return records;
}

function recordsFromJestReport(report) {
  const records = [];
  for (const fileResult of Array.isArray(report?.testResults) ? report.testResults : []) {
    for (const assertion of Array.isArray(fileResult?.assertionResults) ? fileResult.assertionResults : []) {
      appendJestAssertionRecords(records, fileResult, assertion);
    }
  }
  return records;
}

function appendJestAssertionRecords(records, fileResult, assertion) {
  if (assertion.status !== "failed") return;
  const messages = Array.isArray(assertion.failureMessages) && assertion.failureMessages.length
    ? assertion.failureMessages : [assertion.title ?? assertion.fullName ?? "failed assertion"];
  for (const message of messages) {
    const text = String(message ?? "");
    const location = assertion.location ?? {};
    records.push({
      phase: "test",
      scenario: clean(assertion.fullName ?? assertion.title ?? "unknown"),
      file: clean(fileResult.name ?? "unknown"),
      line: Number.isInteger(location.line) ? location.line : null,
      assertion: clean(text.split("\n")[0] || assertion.title || "failed assertion"),
      expected: clean(text.match(/Expected:\s*(.+)/)?.[1] ?? null),
      actual: clean(text.match(/Received:\s*(.+)/)?.[1] ?? null),
      code: "ASSERTION_FAILURE",
      category: classify(text),
      detail: clean(text.split("\n")[0], 240),
      _sourceFile: fileResult.name,
      _text: text,
    });
  }
}

export function errorRecords(report) {
  if (report?.suite && typeof report.suite.allTests === "function") {
    return recordsFromPlaywrightSuite(report.suite);
  }
  return [
    ...(Array.isArray(report?.suites) ? report.suites.flatMap(recordsFromSuiteReport) : []),
    ...recordsFromJestReport(report),
  ];
}

function recordGroupKey(record) {
  return JSON.stringify([
    record.phase, record.scenario, record.file, record.line, record.assertion, record.expected,
    record.actual, record.code, record.category, record.businessState?.route ?? null,
    record.businessState?.sqlstate ?? null,
  ]);
}

function groupRecords(records) {
  const groups = new Map();
  for (const record of records) {
    const key = recordGroupKey(record);
    const existing = groups.get(key);
    if (existing) existing.occurrences += 1;
    else groups.set(key, { ...record, occurrences: 1 });
  }
  return [...groups.values()];
}

function normalizedRecordKey(record, normalizedPattern) {
  return JSON.stringify([record.diagnosticKind ?? "assertion", record.code, record.phase, record.file, record.line,
    record.businessState?.route ?? null, record.businessState?.sqlstate ?? null, record.expected ?? null,
    record.actual ?? null, normalizedPattern]);
}

function createNormalizedRecord(record, normalizedPattern) {
  const identity = {
    diagnosticKind: record.diagnosticKind ?? "assertion",
    code: record.code,
    phase: record.phase,
    file: record.file,
    line: record.line,
    route: record.businessState?.route ?? null,
    sqlstate: record.businessState?.sqlstate ?? null,
    expected: record.expected ?? null,
    actual: record.actual ?? null,
    pattern: normalizedPattern,
  };
  return {
    normalizedSignatureId: createInvestigationSignatureId(identity),
    diagnosticKind: identity.diagnosticKind,
    commonCause: normalizedPattern,
    supposedCause: record.supposedCause ?? null,
    occurrences: record.occurrences,
    scenarios: record.scenario ? [record.scenario] : [],
    reproCommand: record.reproCommand ?? null,
  };
}

function addNormalizedRecord(normalizedMap, record) {
  const normalizedPattern = normalizeFailureText(record.assertion ?? record.detail);
  const key = normalizedRecordKey(record, normalizedPattern);
  const existing = normalizedMap.get(key);
  if (!existing) {
    normalizedMap.set(key, createNormalizedRecord(record, normalizedPattern));
    return;
  }
  existing.occurrences += record.occurrences;
  if (record.scenario && !existing.scenarios.includes(record.scenario)) existing.scenarios.push(record.scenario);
}

function groupSignature(record) {
  return createInvestigationSignatureId({
    phase: record.phase,
    scenario: record.scenario,
    file: record.file,
    line: record.line,
    assertion: record.assertion,
    expected: record.expected,
    actual: record.actual,
    code: record.code,
    category: record.category,
  });
}

function firstSignalSummary(all) {
  const first = all.find(({ category }) => category !== "assertion") ?? all[0] ?? null;
  if (!first) return null;
  return {
    category: first.category,
    diagnosticKind: first.diagnosticKind ?? null,
    phase: first.phase,
    scenario: first.scenario,
    file: first.file,
    line: first.line,
    code: first.code,
    reproCommand: first.reproCommand ?? null,
  };
}

export function compactGroups(records) {
  const all = groupRecords(records);
  const normalizedMap = new Map();
  for (const record of all) addNormalizedRecord(normalizedMap, record);
  return {
    groups: all.map(({ _text, _sourceFile, ...record }) => ({ ...record, signatureId: groupSignature(record) })),
    normalizedGroups: [...normalizedMap.values()],
    sourceFiles: [...new Set(all.map(({ _sourceFile }) => _sourceFile).filter(Boolean))],
    firstSignal: firstSignalSummary(all),
  };
}

export function readI3Evidence(directory, failures = [], { candidateSha, executionId } = {}) {
  if (failures.length === 0 || !/^[0-9a-f]{40}$/i.test(String(candidateSha ?? "")) || !executionId) return [];
  try {
    const prefix = `${candidateSha}-${executionId}-`;
    return readdirSync(directory).filter((name) => name.startsWith(prefix) && name.endsWith(".json")).flatMap((name) => {
      try {
        const item = JSON.parse(readFileSync(path.join(directory, name), "utf8"));
        if (item.candidateSha !== candidateSha || item.executionId !== executionId) return [];
        const scenario = clean(item.scenario?.id ?? name);
        if (!failures.some((failure) => failure.scenario?.includes(scenario))) return [];
        const viewport = item.viewport ?? {};
        const contrast = item.contrast ?? {};
        const overflow = Array.isArray(viewport.offenders) ? viewport.offenders : [];
        return [{
          scenario,
          stage: clean(item.stage),
          viewport: { viewport: numeric(viewport.viewport), content: numeric(viewport.content), main: numeric(viewport.main) },
          overflow: overflow.slice(0, 8).map(({ tag, right, width }) => ({ tag: clean(tag, 40), right: numeric(right), width: numeric(width) })),
          overflowCount: overflow.length,
          contrast: {
            inspectedTextNodes: numeric(contrast.inspectedTextNodes),
            measured: numeric(contrast.measured),
            numericTextCandidates: numeric(contrast.numericTextCandidates),
            numericTextMeasured: numeric(contrast.numericTextMeasured),
            numericTextUnmeasurable: numeric(contrast.numericTextUnmeasurable),
            numericTextFilteredAsPictogram: numeric(contrast.numericTextFilteredAsPictogram),
            failures: Array.isArray(contrast.failures)
              ? contrast.failures.slice(0, 8).map(({ ratio, target, tag, foreground, background }) => ({
                ratio: numeric(ratio),
                target: clean(target, 60),
                tag: clean(tag, 40),
                foreground: clean(foreground, 30),
                background: clean(background, 30),
              }))
              : [],
            failureCount: Array.isArray(contrast.failures) ? contrast.failures.length : null,
            unmeasurable: Array.isArray(contrast.unmeasurable) ? contrast.unmeasurable.slice(0, 8).map(({ reason, count }) => ({ reason: clean(reason, 60), count: numeric(count) })) : [],
          },
        }];
      } catch { return []; }
    });
  } catch { return []; }
}

export function observedErrorRecord(entry) {
  const error = entry.error ?? entry;
  const message = error.message ?? String(error);
  const location = String(error.stack ?? "").match(/(?:^|\n)\s*at .*?\((?:.*?[\\/])?([^\\/:\s]+\.[cm]?[jt]sx?):(\d+):(\d+)\)/);
  return {
    phase: clean(entry.phase ?? "test"),
    scenario: clean(entry.scenario ?? "Playwright runner"),
    file: clean(entry.file ?? location?.[1] ?? "unknown"),
    line: Number.isInteger(entry.line) ? entry.line : location ? Number(location[2]) : null,
    assertion: clean(message.split("\n")[0]),
    expected: clean(error.expected ?? message.match(/Expected:\s*(.+)/)?.[1]),
    actual: clean(error.actual ?? message.match(/Received:\s*(.+)/)?.[1]),
    code: clean(error.code ?? error.name ?? "RUNNER_ERROR"),
    category: classify(message + " " + (error.stack ?? "")),
    detail: clean(message.split("\n")[0], 240),
    _sourceFile: entry.file,
    _text: message,
  };
}

function addSuiteOutcome(counts, test) {
  const outcome = suiteTestOutcome(test);
  if (outcome === "flaky") counts.flaky += 1;
  else if (outcome === "skipped" || test.expectedStatus === "skipped") counts.skipped += 1;
  else if (outcome === "unexpected") counts.unexpected += 1;
  else if (outcome === "expected") counts.expected += 1;
}

function suiteSummaryStats(suite) {
  const counts = { expected: 0, unexpected: 0, skipped: 0, flaky: 0 };
  visitSuiteTests(suite, (test) => addSuiteOutcome(counts, test));
  return counts;
}

export function summaryStats(report, suite) {
  if (suite && typeof suite.allTests === "function") return suiteSummaryStats(suite);
  if (report?.stats && typeof report.stats === "object") return {
    expected: report.stats.expected ?? null,
    unexpected: report.stats.unexpected ?? null,
    skipped: report.stats.skipped ?? null,
    flaky: report.stats.flaky ?? null,
  };
  if (Array.isArray(report?.testResults) && Number.isInteger(report?.numTotalTests)) return {
    expected: report.numPassedTests ?? null,
    unexpected: report.numFailedTests ?? null,
    skipped: Number.isInteger(report.numPendingTests) ? report.numPendingTests + (report.numTodoTests ?? 0) : null,
    flaky: report.numFlakyTests ?? null,
  };
  return null;
}
