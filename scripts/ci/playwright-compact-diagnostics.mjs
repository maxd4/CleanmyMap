import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as investigationState from "./validation-investigation-state.mjs";
import * as redactionTools from "./diagnostic-redaction.mjs";
import * as artifactRetention from "../dev/artifact-retention.mjs";
import * as validationEvidence from "./validation-evidence.mjs";
import { verifyCiCheckoutCandidate } from "./validation-evidence.mjs";
import * as anomalyRegistry from "./browser-anomaly-registry.mjs";
import * as safePathTools from "./safe-paths.mjs";

const DEFAULT_LIMIT_BYTES = 4096;
const PRIVATE_OUTPUT_DIRECTORY = "artifacts/ci/playwright-diagnostics";
const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;
const MAX_HISTORICAL_PROOF_BYTES = 8 * 1024 * 1024;
const createInvestigationSignatureId = investigationState.createInvestigationSignatureId
  ?? investigationState.default?.createInvestigationSignatureId;
const recordInvestigationAttempts = investigationState.recordInvestigationAttempts
  ?? investigationState.default?.recordInvestigationAttempts;
const resolveInvestigationCandidateIdentity = investigationState.resolveInvestigationCandidateIdentity
  ?? investigationState.default?.resolveInvestigationCandidateIdentity;
const redactDiagnosticSecrets = redactionTools.redactDiagnosticSecrets ?? redactionTools.default?.redactDiagnosticSecrets;
const pruneArtifactRetention = artifactRetention.pruneArtifactRetention ?? artifactRetention.default?.pruneArtifactRetention;
const verifyDynamicCandidateMaterialization = validationEvidence.verifyDynamicCandidateMaterialization
  ?? validationEvidence.default?.verifyDynamicCandidateMaterialization;
const generateRegistry = anomalyRegistry.generateRegistry ?? anomalyRegistry.default?.generateRegistry;
const readFileNoFollowSync = safePathTools.readFileNoFollowSync ?? safePathTools.default?.readFileNoFollowSync;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;

const requiredReporterHelpers = {
  createInvestigationSignatureId,
  recordInvestigationAttempts,
  resolveInvestigationCandidateIdentity,
  redactDiagnosticSecrets,
  pruneArtifactRetention,
  verifyDynamicCandidateMaterialization,
  generateRegistry,
  readFileNoFollowSync,
  resolvePathWithinRoot,
};
for (const [name, helper] of Object.entries(requiredReporterHelpers)) {
  if (typeof helper !== "function") {
    throw new Error(`HOST_ENVIRONMENT: Playwright reporter helper ${name} is unavailable through ESM/CJS interop.`);
  }
}

function clean(value, max = 500) {
  if (value === undefined || value === null) return null;
  return redactDiagnosticSecrets(value)
    .replace(UUID, "[REDACTED_ID]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/https?:\/\/[^\s)]+/g, (url) => {
      try { const parsed = new URL(url); parsed.username = ""; parsed.password = ""; parsed.search = ""; parsed.hash = ""; return parsed.toString(); } catch { return "[REDACTED_URL]"; }
    })
    .replace(/(?:[A-Z]:)?[\\/](?:[^\\/\s:]+[\\/])+([^\\/\s:]+\.(?:spec|test)\.[cm]?[jt]sx?)/gi, "$1")
    .slice(0, max);
}

function numeric(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function classify(text) {
  if (/timeout|timed out|ECONN|ENOTFOUND|socket hang up|browser.*(?:closed|crashed)|webServer|process.*exit|no tests found|test discovery|cannot find module|module_not_found|committed application and pilot-harness|candidate identity cannot be inferred/i.test(text)) return "infrastructure";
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

function safeSpecFile(value) {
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

function errorRecords(report) {
  const records = [];
  if (report?.suite && typeof report.suite.allTests === "function") {
    for (const test of report.suite.allTests()) {
      const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
      if (outcome !== "unexpected") continue;
      const finalResult = Array.isArray(test.results) ? test.results.at(-1) : null;
      if (!finalResult) continue;
      const errors = Array.isArray(finalResult.errors) && finalResult.errors.length
        ? finalResult.errors : finalResult.error ? [finalResult.error] : [];
      const projectName = test.parent?.project?.()?.name;
      const titlePath = typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean);
      const lastStep = Array.isArray(finalResult.steps) ? finalResult.steps.at(-1)?.title : null;
      for (const error of errors) {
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
        records.push({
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
        });
      }
    }
    return records;
  }
  for (const suite of Array.isArray(report?.suites) ? report.suites : []) {
    const visit = (node, parents = []) => {
      const suites = Array.isArray(node?.suites) ? node.suites : [];
      for (const spec of Array.isArray(node?.specs) ? node.specs : []) {
        for (const test of Array.isArray(spec.tests) ? spec.tests : []) {
          const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
          const results = Array.isArray(test.results) ? test.results : [];
          const finalResult = results.at(-1);
          if (["expected", "flaky", "skipped"].includes(outcome) || (finalResult?.status === "passed" && outcome !== "unexpected")) continue;
          for (const result of finalResult ? [finalResult] : []) {
            const errors = Array.isArray(result.errors) && result.errors.length
              ? result.errors : result.error ? [result.error] : [];
            for (const error of errors) {
              const expectedMatch = String(error.message ?? "").match(/Expected:\s*(.+)/);
              const actualMatch = String(error.message ?? "").match(/Received:\s*(.+)/);
              const locationMatch = String(error.stack ?? "").match(/(?:^|\n)\s*at .*?\((?:.*?[\\/])?([^\\/:\s]+\.[cm]?[jt]sx?):(\d+):(\d+)\)/);
              const fullText = `${error.message ?? ""} ${error.stack ?? ""}`;
              const category = classify(fullText);
              const file = safeSpecFile(spec.file ?? node.file) ?? clean(locationMatch?.[1] ?? spec.file ?? node.file ?? "unknown");
              const line = Number.isInteger(spec.line) ? spec.line : locationMatch ? Number(locationMatch[2]) : null;
              const assertion = clean(error.message?.split("\n")[0] ?? error.name ?? "failure");
              const code = clean(error.code ?? error.name);
              const phase = clean(result.phase ?? result.status ?? "test");
              const businessState = extractBusinessState(fullText);
              const domain = classifyDiagnosticDomain(fullText, category);
              records.push({
                phase,
                scenario: clean([...parents, spec.title, test.projectName].filter(Boolean).join(" › ")),
                file,
                line,
                assertion,
                expected: clean(error.expected ?? expectedMatch?.[1]),
                actual: clean(error.actual ?? actualMatch?.[1]),
                code,
                category,
                diagnosticKind: domain.kind,
                observedFacts: buildObservedFacts({ phase, file, line, code, businessState, assertion }),
                supposedCause: domain.supposedCause,
                functionalStep: clean(spec.title ?? phase, 100),
                businessState,
              reproCommand: buildReproCommand({ file, projectName: test.projectName, scenarioTitle: [...parents, spec.title].filter(Boolean).join(" › ") }),
                detail: clean(error.message?.split("\n")[0] ?? error.stack?.split("\n")[0], 240),
                _sourceFile: spec.file ?? node.file,
                _text: fullText,
              });
            }
          }
        }
      }
      for (const child of suites) visit(child, [...parents, node.title].filter(Boolean));
    };
    visit(suite);
  }
  for (const fileResult of Array.isArray(report?.testResults) ? report.testResults : []) {
    for (const assertion of Array.isArray(fileResult?.assertionResults) ? fileResult.assertionResults : []) {
      if (assertion.status !== "failed") continue;
      const messages = Array.isArray(assertion.failureMessages) && assertion.failureMessages.length
        ? assertion.failureMessages : [assertion.title ?? assertion.fullName ?? "failed assertion"];
      for (const message of messages) {
        const text = String(message ?? "");
        const location = assertion.location ?? {};
        const expected = text.match(/Expected:\s*(.+)/)?.[1] ?? null;
        const actual = text.match(/Received:\s*(.+)/)?.[1] ?? null;
        records.push({
          phase: "test",
          scenario: clean(assertion.fullName ?? assertion.title ?? "unknown"),
          file: clean(fileResult.name ?? "unknown"),
          line: Number.isInteger(location.line) ? location.line : null,
          assertion: clean(text.split("\n")[0] || assertion.title || "failed assertion"),
          expected: clean(expected),
          actual: clean(actual),
          code: "ASSERTION_FAILURE",
          category: classify(text),
          detail: clean(text.split("\n")[0], 240),
          _sourceFile: fileResult.name,
          _text: text,
        });
      }
    }
  }
  return records;
}

function compactGroups(records) {
  const groups = new Map();
  for (const record of records) {
    const key = JSON.stringify([record.phase, record.scenario, record.file, record.line, record.assertion, record.expected, record.actual, record.code, record.category, record.businessState?.route ?? null, record.businessState?.sqlstate ?? null]);
    const group = groups.get(key);
    if (group) group.occurrences += 1;
    else groups.set(key, { ...record, occurrences: 1 });
  }
  const all = [...groups.values()];
  const normalizedMap = new Map();
  for (const record of all) {
    const normalizedPattern = normalizeFailureText(record.assertion ?? record.detail);
    const normKey = JSON.stringify([record.diagnosticKind ?? "assertion", record.code, record.phase, record.file, record.line,
      record.businessState?.route ?? null, record.businessState?.sqlstate ?? null, record.expected ?? null, record.actual ?? null, normalizedPattern]);
    const existing = normalizedMap.get(normKey);
    if (existing) {
      existing.occurrences += record.occurrences;
      if (record.scenario && !existing.scenarios.includes(record.scenario)) existing.scenarios.push(record.scenario);
    } else {
      normalizedMap.set(normKey, {
        normalizedSignatureId: createInvestigationSignatureId({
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
        }),
        diagnosticKind: record.diagnosticKind ?? "assertion",
        commonCause: normalizedPattern,
        supposedCause: record.supposedCause ?? null,
        occurrences: record.occurrences,
        scenarios: record.scenario ? [record.scenario] : [],
        reproCommand: record.reproCommand ?? null,
      });
    }
  }
  const first = all.find(({ category }) => category !== "assertion") ?? all[0] ?? null;
  return {
    groups: all.map(({ _text, _sourceFile, ...record }) => ({ ...record, signatureId: createInvestigationSignatureId({
      phase: record.phase,
      scenario: record.scenario,
      file: record.file,
      line: record.line,
      assertion: record.assertion,
      expected: record.expected,
      actual: record.actual,
      code: record.code,
      category: record.category,
    }) })),
    normalizedGroups: [...normalizedMap.values()],
    sourceFiles: [...new Set(all.map(({ _sourceFile }) => _sourceFile).filter(Boolean))],
    firstSignal: first ? { category: first.category, diagnosticKind: first.diagnosticKind ?? null, phase: first.phase, scenario: first.scenario, file: first.file, line: first.line, code: first.code, reproCommand: first.reproCommand ?? null } : null,
  };
}

function readI3Evidence(directory, failures = [], { candidateSha, executionId } = {}) {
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
            failures: Array.isArray(contrast.failures) ? contrast.failures.slice(0, 8).map(({ ratio, target, tag, foreground, background }) => ({ ratio: numeric(ratio), target: clean(target, 60), tag: clean(tag, 40), foreground: clean(foreground, 30), background: clean(background, 30) })) : [],
            failureCount: Array.isArray(contrast.failures) ? contrast.failures.length : null,
            unmeasurable: Array.isArray(contrast.unmeasurable) ? contrast.unmeasurable.slice(0, 8).map(({ reason, count }) => ({ reason: clean(reason, 60), count: numeric(count) })) : [],
          },
        }];
      } catch { return []; }
    });
  } catch { return []; }
}

function observedErrorRecord(entry) {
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

function summaryStats(report, suite) {
  if (suite && typeof suite.allTests === "function") {
    const counts = { expected: 0, unexpected: 0, skipped: 0, flaky: 0 };
    for (const test of suite.allTests()) {
      const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
      if (outcome === "flaky") counts.flaky += 1;
      else if (outcome === "skipped" || test.expectedStatus === "skipped") counts.skipped += 1;
      else if (outcome === "unexpected") counts.unexpected += 1;
      else if (outcome === "expected") counts.expected += 1;
    }
    return counts;
  }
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

export function buildBehavioralProof(suite, execution) {
  if (!execution?.attestable || !/^[a-f0-9]{40}$/i.test(execution.sha ?? "") || !/^[a-f0-9]{40}$/i.test(execution.treeSha ?? "")
    || (!suite || typeof suite.allTests !== "function") && !Array.isArray(execution.report?.suites)) return null;
  const passedScenarios = [];
  for (const test of suite.allTests()) {
    const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
    const finalResult = Array.isArray(test.results) ? test.results.at(-1) : null;
    if (outcome !== "expected" || test.expectedStatus !== "passed" || finalResult?.status !== "passed") continue;
    const projectName = test.parent?.project?.()?.name;
    const titlePath = typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean);
    const scenario = clean([...titlePath, projectName].filter(Boolean).join(" › "));
    if (scenario) passedScenarios.push(scenario);
  }
  const scenarios = collectSuiteScenarios(suite, execution.config, execution.failures ?? [], execution.report);
  if (!passedScenarios.length && scenarios) passedScenarios.push(...scenarios.entries.filter((entry) => entry.status === "passed").map((entry) => entry.scenario));
  return {
    schemaVersion: 1,
    kind: "playwright-behavioral-proof",
    execution: { candidateSha: execution.sha, candidateTreeSha: execution.treeSha, id: execution.id ?? null, completedAt: execution.completedAt ?? new Date().toISOString(), attestable: true },
    passedScenarios: [...new Set(passedScenarios)].sort(),
    campaign: scenarios,
  };
}

function safeConditions(config) {
  const allowed = ["browserName", "locale", "timezoneId", "colorScheme", "isMobile", "hasTouch", "reducedMotion", "deviceScaleFactor", "viewport"];
  const projects = (config?.projects ?? []).map((project) => ({
    name: clean(project.name, 80),
    use: Object.fromEntries(allowed.filter((key) => project.use?.[key] !== undefined).map((key) => [key, project.use[key]])),
  })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return {
    configurationAvailable: Boolean(config),
    projects,
    grep: clean(config?.grep?.source ?? config?.grep?.toString?.() ?? "", 160),
    grepInvert: clean(config?.grepInvert?.source ?? config?.grepInvert?.toString?.() ?? "", 160),
    retries: Number.isInteger(config?.retries) ? config.retries : null,
    fullyParallel: typeof config?.fullyParallel === "boolean" ? config.fullyParallel : null,
    workers: Number.isInteger(config?.workers) ? config.workers : null,
    ci: process.env.CI === "true",
    runnerOs: clean(process.env.RUNNER_OS ?? process.platform, 40),
  };
}

function scenarioStatus(test) {
  const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
  const result = Array.isArray(test.results) ? test.results.at(-1) : null;
  if (outcome === "flaky") return "flaky";
  if (outcome === "skipped" || test.expectedStatus === "skipped") return "skipped";
  if (outcome === "unexpected") return "failed";
  if (outcome === "expected" && result?.status === "passed") return "passed";
  return "unknown";
}

function collectSuiteScenarios(suite, config, failures = [], report = null) {
  const entries = [];
  const tests = [];
  if (suite && typeof suite.allTests === "function") {
    for (const test of suite.allTests()) tests.push({ test, parents: [] });
  } else {
    const visit = (node, parents = []) => {
      for (const spec of node?.specs ?? []) for (const test of spec.tests ?? []) {
        tests.push({
          reportTest: test,
          parents: [...parents, spec.title].filter(Boolean),
          file: spec.file ?? node.file,
        });
      }
      for (const child of node?.suites ?? []) visit(child, [...parents, child.title].filter(Boolean));
    };
    for (const root of report?.suites ?? []) visit(root);
  }
  for (const { test, reportTest, parents, file: reportFile } of tests) {
    const sourceTest = test ?? reportTest;
    const project = test ? test.parent?.project?.()?.name : reportTest?.projectName;
    const titlePath = test ? (typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean)) : parents;
    const scenario = clean([...titlePath, project].filter(Boolean).join(" › "));
    const file = safeSpecFile(test?.location?.file ?? reportFile);
    if (!scenario || !project || !file) continue;
    const status = test ? scenarioStatus(test) : reportScenarioStatus(sourceTest);
    entries.push({
      id: createHash("sha256").update(JSON.stringify([file, scenario, project])).digest("hex"),
      file,
      project: clean(project, 80),
      scenario,
      status,
      failureSignatures: failures.filter((failure) => failure.signature?.scenario === scenario).map((failure) => failure.signatureId).sort(),
    });
  }
  const conditions = safeConditions(config);
  const projects = [...new Set(entries.map((entry) => entry.project))].sort();
  const selection = entries.map(({ id }) => id).sort();
  return {
    complete: Boolean(config) && entries.length > 0 && entries.every((entry) => entry.status !== "unknown" && (entry.status !== "failed" || entry.failureSignatures.length > 0)) && entries.length === new Set(selection).size,
    selectionHash: createHash("sha256").update(JSON.stringify(selection)).digest("hex"),
    projects,
    conditionsHash: createHash("sha256").update(JSON.stringify(conditions)).digest("hex"),
    conditions,
    entries: entries.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function reportScenarioStatus(test) {
  const result = Array.isArray(test?.results) ? test.results.at(-1) : null;
  if (test?.status === "flaky") return "flaky";
  if (test?.status === "skipped" || result?.status === "skipped") return "skipped";
  if (test?.status === "unexpected" || result?.status === "failed") return "failed";
  if (test?.status === "expected" && result?.status === "passed") return "passed";
  return "unknown";
}

export function attachCompleteFailureSignatures(diagnostic, investigationFailures) {
  return {
    ...diagnostic,
    failures: investigationFailures.map(({ signatureId, signature }) => ({ ...signature, signatureId })),
    totalSignatures: investigationFailures.length,
    omittedSignatures: 0,
    truncated: false,
  };
}

function fitsWithin(output, maxBytes) {
  const serialized = `${JSON.stringify(output)}\n`;
  return { serialized, bytes: Buffer.byteLength(serialized), fits: Buffer.byteLength(serialized) <= maxBytes };
}

export function compareCompactDiagnostics(current, baseline) {
  const currentCampaign = current?.campaignEvidence;
  const baselineCampaign = baseline?.campaignEvidence;
  if (!baseline || typeof baseline !== "object" || baseline.kind !== "playwright-compact-diagnostic") {
    return {
      comparable: false,
      reason: "NO_COMPATIBLE_BASELINE",
      nouveaux: [],
      persistants: [],
      resolus: [],
      intermittents: (currentCampaign?.entries ?? []).filter((entry) => entry.status === "flaky").map((entry) => entry.scenario),
      nonExecutes: [],
      nonComparables: (current?.failures ?? []).map((f) => f.signatureId),
    };
  }
  const currentScope = current?.execution?.scope ?? "UNVERIFIED";
  const baselineScope = baseline?.execution?.scope ?? "UNVERIFIED";
  const reason = currentScope !== baselineScope ? "SCOPE_MISMATCH"
    : current?.outcome === "INCOMPLETE" || baseline?.outcome === "INCOMPLETE" ? "INCOMPLETE_CAMPAIGN"
      : current?.truncated || current?.omittedSignatures > 0 || baseline?.truncated || baseline?.omittedSignatures > 0 ? "TRUNCATED_FAILURE_EVIDENCE"
        : !currentCampaign?.complete || !baselineCampaign?.complete ? "MISSING_COMPLETE_SCENARIO_EVIDENCE"
          : currentCampaign.selectionHash !== baselineCampaign.selectionHash ? "SCENARIO_SELECTION_MISMATCH"
            : JSON.stringify(currentCampaign.projects) !== JSON.stringify(baselineCampaign.projects) ? "PROJECT_MISMATCH"
              : currentCampaign.conditionsHash !== baselineCampaign.conditionsHash ? "EXECUTION_CONDITIONS_MISMATCH" : null;
  if (reason) {
    const currentIds = new Set(currentCampaign?.entries?.map((entry) => entry.id) ?? []);
    const notRun = (baselineCampaign?.entries ?? []).filter((entry) => !currentIds.has(entry.id) || currentCampaign?.entries?.find((item) => item.id === entry.id)?.status === "skipped").map((entry) => entry.scenario);
    return {
      comparable: false,
      reason,
      nouveaux: [],
      persistants: [],
      resolus: [],
      intermittents: (currentCampaign?.entries ?? []).filter((entry) => entry.status === "flaky").map((entry) => entry.scenario),
      nonExecutes: notRun,
      nonComparables: (current?.failures ?? []).map((f) => f.signatureId),
    };
  }
  const currentBySig = new Map((current?.failures ?? []).map((f) => [f.signatureId, f]));
  const baselineBySig = new Map((baseline?.failures ?? []).map((f) => [f.signatureId, f]));
  const currentByScenario = new Map(currentCampaign.entries.map((entry) => [entry.id, entry]));
  const baselineScenarioIdByName = new Map(baselineCampaign.entries.map((entry) => [entry.scenario, entry.id]));
  const nouveaux = [...currentBySig.keys()].filter((id) => !baselineBySig.has(id));
  const persistants = [...currentBySig.keys()].filter((id) => baselineBySig.has(id));
  const resolus = [...baselineBySig].filter(([id, failure]) => {
    if (currentBySig.has(id)) return false;
    const scenarioId = baselineScenarioIdByName.get(failure.scenario);
    return scenarioId && currentByScenario.get(scenarioId)?.status === "passed";
  }).map(([id]) => id);
  const intermittents = currentCampaign.entries.filter((entry) => entry.status === "flaky").map((entry) => entry.scenario);
  const nonExecutes = baselineCampaign.entries.filter((entry) => {
    const now = currentByScenario.get(entry.id);
    return !now || now.status === "skipped";
  }).map((entry) => entry.scenario);
  return {
    comparable: true,
    baselineExecutionId: baseline?.execution?.id ?? null,
    nouveaux,
    persistants,
    resolus,
    intermittents,
    nonExecutes,
    nonComparables: nonExecutes.length ? [...baselineBySig.keys()].filter((id) => !currentBySig.has(id)) : [],
  };
}

function loadHistoricalBaseline(repositoryRoot, currentCampaign, currentScope, currentExecutionId, explicitPath = null) {
  if (!currentCampaign?.complete && !explicitPath) return null;
  const root = path.join(repositoryRoot, PRIVATE_OUTPUT_DIRECTORY);
  let candidates = [];
  try {
    const requested = explicitPath ? path.resolve(repositoryRoot, explicitPath) : null;
    if (requested) {
      const relative = path.relative(root, requested);
      if (!relative || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || !requested.endsWith(".json")) return null;
      const safeDiagnosticPath = resolvePathWithinRoot(repositoryRoot, path.relative(repositoryRoot, requested), { label: "historical Playwright diagnostic" });
      const safeProofPath = resolvePathWithinRoot(repositoryRoot, path.relative(repositoryRoot, `${requested}.behavior.json`), { label: "historical Playwright behavioral proof" });
      const diagnostic = JSON.parse(readFileNoFollowSync(safeDiagnosticPath, { maxBytes: MAX_HISTORICAL_PROOF_BYTES, label: "historical Playwright diagnostic" }).bytes.toString("utf8"));
      const proof = JSON.parse(readFileNoFollowSync(safeProofPath, { maxBytes: MAX_HISTORICAL_PROOF_BYTES, label: "historical Playwright behavioral proof" }).bytes.toString("utf8"));
      if (proof.kind !== "playwright-behavioral-proof" || !proof.campaign?.complete || proof.execution?.attestable !== true
        || proof.execution?.id !== diagnostic.execution?.id || proof.execution?.candidateSha !== diagnostic.execution?.candidateSha
        || proof.execution?.candidateTreeSha !== diagnostic.execution?.candidateTreeSha) return null;
      const treeSha = execFileSync("git", ["rev-parse", `${proof.execution.candidateSha}^{tree}`], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (treeSha !== proof.execution.candidateTreeSha) return null;
      candidates.push({ ...diagnostic, failures: proof.campaign.entries.flatMap((entry) => (entry.failureSignatures ?? []).map((signatureId) => ({ signatureId, scenario: entry.scenario }))), campaignEvidence: proof.campaign, truncated: false, omittedSignatures: 0, _completedAt: Date.parse(diagnostic.execution?.completedAt ?? "") || 0 });
    } else {
    for (const sha of readdirSync(root)) {
      if (!/^[a-f0-9]{40}$/i.test(sha)) continue;
      const directory = path.join(root, sha);
      for (const name of readdirSync(directory)) {
        if (!name.endsWith(".json") || name.endsWith(".behavior.json")) continue;
        const filename = path.join(directory, name);
        try {
          const safeDiagnosticPath = resolvePathWithinRoot(repositoryRoot, path.relative(repositoryRoot, filename), { label: "historical Playwright diagnostic" });
          const diagnostic = JSON.parse(readFileNoFollowSync(safeDiagnosticPath, { maxBytes: MAX_HISTORICAL_PROOF_BYTES, label: "historical Playwright diagnostic" }).bytes.toString("utf8"));
          if (diagnostic.execution?.id === currentExecutionId || diagnostic.kind !== "playwright-compact-diagnostic") continue;
          const proofPath = resolvePathWithinRoot(repositoryRoot, path.relative(repositoryRoot, `${filename}.behavior.json`), { label: "historical Playwright behavioral proof" });
          const proof = JSON.parse(readFileNoFollowSync(proofPath, { maxBytes: MAX_HISTORICAL_PROOF_BYTES, label: "historical Playwright behavioral proof" }).bytes.toString("utf8"));
          const campaignEvidence = proof?.campaign;
          const execution = diagnostic.execution;
          if (proof.kind !== "playwright-behavioral-proof" || proof.execution?.attestable !== true
            || proof.execution.id !== execution.id || proof.execution.candidateSha !== sha
            || proof.execution.candidateSha !== execution.candidateSha || proof.execution.candidateTreeSha !== execution.candidateTreeSha
            || !campaignEvidence?.complete) continue;
          const treeSha = execFileSync("git", ["rev-parse", `${sha}^{tree}`], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
          if (treeSha !== proof.execution.candidateTreeSha) continue;
          candidates.push({ ...diagnostic, failures: campaignEvidence.entries.flatMap((entry) => (entry.failureSignatures ?? []).map((signatureId) => ({ signatureId, scenario: entry.scenario }))), campaignEvidence, truncated: false, omittedSignatures: 0, _completedAt: Date.parse(execution.completedAt ?? "") || 0 });
        } catch { /* Missing, partial, or unattested historical evidence is not a baseline. */ }
      }
    }
    }
  } catch { return null; }
  if (explicitPath) return candidates[0] ?? null;
  return candidates.filter((candidate) => candidate.execution.scope === currentScope
    && candidate.campaignEvidence.selectionHash === currentCampaign.selectionHash
    && JSON.stringify(candidate.campaignEvidence.projects) === JSON.stringify(currentCampaign.projects)
    && candidate.campaignEvidence.conditionsHash === currentCampaign.conditionsHash)
    .sort((a, b) => b._completedAt - a._completedAt)[0] ?? null;
}

export function buildCompactPlaywrightDiagnostic(report, { maxBytes = DEFAULT_LIMIT_BYTES, i3EvidenceDirectory, observedErrors = [], suite, campaignConfig, campaignEvidence = null, candidateIdentity, executionId, baselineDiagnostic = null, diagnosticPath = null } = {}) {
  const finalStatus = report?.status;
  const records = [...errorRecords({ ...report, suite }), ...observedErrors.map(observedErrorRecord)];
  const { groups, normalizedGroups, sourceFiles, firstSignal } = compactGroups(records);
  const investigationFailures = groups.map(({ signatureId, ...signature }) => ({ signatureId, signature }));
  const campaign = campaignEvidence ?? collectSuiteScenarios(suite, campaignConfig, investigationFailures, report);
  if (campaign && candidateIdentity?.scope) campaign.scope = candidateIdentity.scope;
  const stats = summaryStats(report, suite);
  const i3 = i3EvidenceDirectory && candidateIdentity?.attestable === true
    ? readI3Evidence(i3EvidenceDirectory, groups, { candidateSha: candidateIdentity.sha, executionId })
    : [];
  const failed = records.length > 0 || stats?.unexpected > 0 || report?.stats?.ok === false
    || report?.numFailedTests > 0 || report?.success === false
    || ["failed", "timedout", "interrupted"].includes(finalStatus);
  const knownCount = (value) => Number.isInteger(value) && value >= 0;
  const hasCompletedScenarios = (stats?.expected ?? 0) + (stats?.flaky ?? 0) > 0
    && knownCount(stats?.expected) && knownCount(stats?.unexpected)
    && knownCount(stats?.skipped) && (knownCount(stats?.flaky) || stats?.flaky === null && report?.success === true);
  // A reporter status or the existence of counters alone cannot prove execution.
  const outcome = failed ? "FAIL"
    : hasCompletedScenarios && (finalStatus === undefined || finalStatus === "passed") ? "PASS" : "INCOMPLETE";
  const output = {
    schemaVersion: 1,
    kind: "playwright-compact-diagnostic",
    outcome,
    execution: {
      id: executionId ?? null,
      candidateSha: candidateIdentity?.attestable ? candidateIdentity.sha : null,
      candidateTreeSha: candidateIdentity?.attestable ? candidateIdentity.treeSha : null,
      scope: candidateIdentity?.scope ?? "UNVERIFIED",
      attestable: candidateIdentity?.attestable === true,
      attestationMethod: candidateIdentity?.attestationMethod ?? null,
      completedAt: new Date().toISOString(),
    },
    stats,
    failures: groups,
    normalizedGroups,
    totalSignatures: groups.length,
    omittedSignatures: 0,
    firstSignal: firstSignal ? { ...firstSignal, detail: clean(records.find((record) => record.category === firstSignal.category && record.phase === firstSignal.phase && record.file === firstSignal.file)?.detail, 180) } : null,
    comparison: baselineDiagnostic ? compareCompactDiagnostics({ outcome, execution: { scope: candidateIdentity?.scope ?? "UNVERIFIED" }, stats, failures: investigationFailures.map(({ signatureId, signature }) => ({ ...signature, signatureId })), campaignEvidence: campaign }, baselineDiagnostic) : null,
    evidenceRefs: {
      diagnostic: diagnosticPath ? clean(diagnosticPath, 160) : null,
      behaviorProof: diagnosticPath && candidateIdentity?.attestable ? clean(`${diagnosticPath}.behavior.json`, 175) : null,
      i3EvidenceCount: i3.length,
    },
    i3,
    i3TotalScenarios: i3.length,
    i3OmittedScenarios: 0,
    truncated: false,
  };
  let current = fitsWithin(output, maxBytes);
  if (!current.fits) {
    output.truncated = true;
    while (output.normalizedGroups.length && !current.fits) {
      output.normalizedGroups.pop();
      current = fitsWithin(output, maxBytes);
    }
    while (output.failures.length && !current.fits) {
      output.failures.pop();
      output.omittedSignatures = output.totalSignatures - output.failures.length;
      current = fitsWithin(output, maxBytes);
    }
    if (!current.fits && output.comparison) {
      output.comparison = { comparable: output.comparison.comparable, reason: output.comparison.reason ?? null };
      current = fitsWithin(output, maxBytes);
    }
    if (!current.fits && output.i3.length) {
      output.i3 = output.i3.map((entry) => ({
        scenario: clean(entry.scenario, 48), stage: clean(entry.stage, 24),
        viewport: entry.viewport,
        overflowCount: entry.overflowCount,
        overflow: entry.overflow.slice(0, 2),
        contrast: {
          measured: entry.contrast.measured,
          numericTextCandidates: entry.contrast.numericTextCandidates,
          numericTextMeasured: entry.contrast.numericTextMeasured,
          failures: entry.contrast.failures.slice(0, 2),
          failureCount: entry.contrast.failureCount,
        },
      }));
      current = fitsWithin(output, maxBytes);
      while (!current.fits && output.i3.length) {
        output.i3.pop();
        output.i3OmittedScenarios = output.i3TotalScenarios - output.i3.length;
        current = fitsWithin(output, maxBytes);
      }
    }
    if (!current.fits && output.firstSignal) {
      output.firstSignal = {
        category: output.firstSignal.category,
        phase: clean(output.firstSignal.phase, 24),
        file: clean(output.firstSignal.file, 48),
        line: output.firstSignal.line,
        code: clean(output.firstSignal.code, 32),
        detail: clean(output.firstSignal.detail, 64),
      };
      current = fitsWithin(output, maxBytes);
    }
    if (!current.fits) {
      output.firstSignal = output.firstSignal ? {
        category: output.firstSignal.category,
        phase: clean(output.firstSignal.phase, 16),
        file: clean(output.firstSignal.file, 24),
        line: output.firstSignal.line,
        code: clean(output.firstSignal.code, 20),
        detail: clean(output.firstSignal.detail, 32),
      } : null;
      current = fitsWithin(output, maxBytes);
    }
  }
  if (!current.fits) throw new Error(`Compact Playwright diagnostic cannot fit within ${maxBytes} bytes without dropping its required outcome and counters.`);
  return { diagnostic: output, serialized: current.serialized, bytes: current.bytes, investigationFailures, sourceFiles };
}

export class CompactPlaywrightDiagnosticsReporter {
  constructor(options = {}) {
    this.repositoryRoot = path.resolve(options.repositoryRoot ?? process.env.CMM_CANONICAL_REPO_ROOT ?? process.cwd());
    this.candidateIdentity = resolveInvestigationCandidateIdentity({ repositoryRoot: this.repositoryRoot });
    this.candidateSourceRoot = this.candidateIdentity.sourceRoot ?? this.repositoryRoot;
    const executionBase = options.executionId ?? process.env.CMM_PLAYWRIGHT_EXECUTION_ID ?? (process.env.GITHUB_RUN_ID
      ? `gh-${process.env.GITHUB_RUN_ID}-a${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`
      : `local-${process.pid}`);
    this.executionId = options.executionId ?? `${executionBase}-${randomUUID()}`;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(this.executionId)) this.executionId = `run-${createHash("sha256").update(this.executionId).digest("hex").slice(0, 24)}`;
    const candidateDirectory = /^[0-9a-f]{40}$/i.test(this.candidateIdentity.sha) ? this.candidateIdentity.sha : "unverified";
    this.outputFile = options.outputFile ?? process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_PATH ?? path.join(PRIVATE_OUTPUT_DIRECTORY, candidateDirectory, `${this.executionId}.json`);
    this.writeInvestigationState = options.investigationStateFile !== false && (options.investigationStateFile !== undefined || !options.outputFile && !process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_PATH);
    this.investigationStateFile = typeof options.investigationStateFile === "string" ? options.investigationStateFile : undefined;
    this.recordInvestigationStateInCi = options.recordInvestigationState === true;
    this.baselinePath = options.baselinePath ?? null;
    this.maxBytes = Number(options.maxBytes ?? process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_MAX_BYTES) || DEFAULT_LIMIT_BYTES;
    this.i3EvidenceDirectory = options.i3EvidenceDirectory ?? process.env.CMM_I3_EVIDENCE_DIR;
    this.observedErrors = [];
    this.suite = null;
    this.config = null;
  }

  onBegin(config, suite) { this.config = config; this.suite = suite; }

  onError(error) {
    this.observedErrors.push({ error, phase: "runner", scenario: "Playwright runner" });
  }

  onEnd(result) {
    let candidateIdentity = this.candidateIdentity;
    if (candidateIdentity.attestable && ["DYNAMIC_CANDIDATE", "CI_CHECKOUT"].includes(candidateIdentity.scope)) {
      const currentProof = candidateIdentity.scope === "DYNAMIC_CANDIDATE"
        ? verifyDynamicCandidateMaterialization({
          repositoryRoot: this.repositoryRoot,
          candidateRoot: this.candidateSourceRoot,
          candidateSha: candidateIdentity.sha,
        })
        : verifyCiCheckoutCandidate({ repositoryRoot: this.repositoryRoot, candidateSha: candidateIdentity.sha, expectedSha: process.env.GITHUB_SHA });
      if (!currentProof.verified || currentProof.candidateTreeSha !== candidateIdentity.treeSha) {
        candidateIdentity = { sha: "UNVERIFIED", treeSha: "UNVERIFIED", scope: "WORKTREE_LIVE", attestable: false, attestationReason: currentProof.reason ?? "CANDIDATE_TREE_CHANGED" };
      }
    }
    const output = path.resolve(this.repositoryRoot, this.outputFile);
    const relativeOutput = path.relative(this.repositoryRoot, output).replaceAll("\\", "/");
    const preliminary = [...errorRecords({ ...result, suite: this.suite }), ...this.observedErrors.map(observedErrorRecord)];
    const preliminarySignatures = compactGroups(preliminary).groups.map(({ signatureId, ...signature }) => ({ signatureId, signature }));
    const campaign = collectSuiteScenarios(this.suite, this.config, preliminarySignatures, result);
    if (campaign && candidateIdentity.scope) campaign.scope = candidateIdentity.scope;
    const baselineDiagnostic = loadHistoricalBaseline(this.repositoryRoot, campaign, candidateIdentity.scope, this.executionId, this.baselinePath);
    const { diagnostic, serialized, bytes, investigationFailures, sourceFiles } = buildCompactPlaywrightDiagnostic(result, {
      maxBytes: this.maxBytes,
      i3EvidenceDirectory: this.i3EvidenceDirectory,
      observedErrors: this.observedErrors,
      suite: this.suite,
      campaignConfig: this.config,
      campaignEvidence: campaign,
      baselineDiagnostic,
      candidateIdentity,
      executionId: this.executionId,
      diagnosticPath: !relativeOutput.startsWith("../") && !path.isAbsolute(relativeOutput) ? relativeOutput : null,
    });
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, serialized, "utf8");
    const behavioralProof = buildBehavioralProof(this.suite, {
      sha: candidateIdentity.sha,
      treeSha: candidateIdentity.treeSha,
      id: this.executionId,
      completedAt: diagnostic.execution.completedAt,
      attestable: candidateIdentity.attestable,
      config: this.config,
      failures: investigationFailures,
      report: result,
    });
    if (behavioralProof && !relativeOutput.startsWith("../") && !path.isAbsolute(relativeOutput)) {
      writeFileSync(`${output}.behavior.json`, `${JSON.stringify(behavioralProof, null, 2)}\n`, "utf8");
    }
    try {
      const fullDiagnostic = attachCompleteFailureSignatures(diagnostic, investigationFailures);
      generateRegistry({
        repositoryRoot: this.repositoryRoot,
        incomingDiagnostics: [{ diagnostic: fullDiagnostic, reference: relativeOutput }],
      });
    } catch (error) {
      console.error(`[browser-anomaly-registry] deferred: ${error instanceof Error ? error.message : "generation failed"}`);
    }
    const failureCount = diagnostic.stats?.unexpected ?? diagnostic.failures.reduce((sum, failure) => sum + failure.occurrences, 0);
    console.log(`[playwright-diagnostic] ${failureCount} final failures; ${bytes} bytes; execution=${this.executionId}; detail=${path.relative(this.repositoryRoot, output)}`);
    const localStateAllowed = this.recordInvestigationStateInCi || (process.env.GITHUB_ACTIONS !== "true" && process.env.CI !== "true");
    if (this.writeInvestigationState && localStateAllowed && (diagnostic.outcome === "FAIL" || diagnostic.outcome === "INCOMPLETE")) {
      try {
        const observedFiles = [...sourceFiles, ...this.observedErrors.map(({ file }) => file)].map((file) => {
          if (!file) return null;
          const relative = path.isAbsolute(file) ? path.relative(this.candidateSourceRoot, file) : file;
          return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : relative;
        }).filter(Boolean);
        const configuredFiles = String(process.env.CMM_VALIDATION_RELEVANT_FILES ?? "").split(path.delimiter).filter(Boolean);
        recordInvestigationAttempts({
          repositoryRoot: this.repositoryRoot,
          stateFile: this.investigationStateFile,
          candidateIdentity,
          sourceRoot: this.candidateSourceRoot,
          failures: investigationFailures,
          relevantFiles: [...observedFiles, ...configuredFiles],
          result: diagnostic.outcome,
          nextAction: `Diagnose ${diagnostic.firstSignal?.category ?? "unknown"} cause before rerunning the minimal affected scenario.`,
        });
      } catch (error) {
        console.error(`[playwright-diagnostic] local investigation state unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
    try { pruneArtifactRetention({ root: this.repositoryRoot, apply: true, scope: "compact-diagnostics", logger: () => {} }); }
    catch (error) { console.error(`[artifact-retention] deferred: ${error.message}`); }
  }
}

export default CompactPlaywrightDiagnosticsReporter;

function main() {
  const args = process.argv.slice(2);
  const flags = args.filter((arg) => arg.startsWith("--"));
  const positional = args.filter((arg) => !arg.startsWith("--"));
  const baselinePath = flags.find((arg) => arg.startsWith("--baseline="))?.slice("--baseline=".length) ?? null;
  const reportPath = positional[0] ?? "artifacts/playwright/results.json";
  const outputFile = positional[1];
  const maxBytes = Number(positional[2]) || DEFAULT_LIMIT_BYTES;
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  new CompactPlaywrightDiagnosticsReporter({ outputFile, maxBytes, baselinePath, i3EvidenceDirectory: process.env.CMM_I3_EVIDENCE_DIR }).onEnd(report);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
