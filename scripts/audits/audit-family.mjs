#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCommandWithTimeout } from "../ci/validation-process.mjs";
import { auditCandidate, auditContractHelp, auditMetadata } from "./audit-contract.mjs";
import { QUALITY_CATALOG, QUALITY_PROFILES, planQualityAudit } from "./quality-audit-catalog.mjs";
import { registerAuditExportInputs } from "./audit-export-inputs.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const AUDIT_TIMEOUT_MS = 600_000;
const surface = (name) => ["scripts/audits/audit-vercel-surface.mjs", `list-${name}`];

// Each entry delegates to the existing owner and preserves its argument contract.
export const AUDIT_FAMILIES = Object.freeze({
  vercel: {
    ...Object.fromEntries(["api-routes", "dynamic-pages", "force-dynamic", "revalidate-zero", "no-store", "cookies", "headers", "auth", "heavy-imports", "polling", "external-fetches"].map((name) => [name, surface(name)])),
    quota: ["scripts/audits/audit-vercel-quota.mjs", "--report-only"],
    ci: ["scripts/audits/audit-vercel-ci.mjs"],
    "k6-uptime": ["scripts/performance/run-k6-uptime.mjs"],
  },
  supabase: {
    quota: ["apps/web/scripts/supabase-quota-audit.mjs"],
    "migration-trees": ["scripts/audits/audit-supabase-migration-trees.mjs"],
  },
  security: {
    "clerk-supabase": ["scripts/audits/audit-clerk-supabase.mjs"],
  },
  product: {
    surface: ["scripts/audits/generate-product-surface-audit.mjs", "--ref=HEAD"],
  },
  repository: {
    architecture: ["scripts/reports/architecture-audit.mjs", "--ref=HEAD"],
    "import-graph": ["scripts/reports/generate-architecture-import-graph.mjs"],
    modularity: ["scripts/reports/generate-modularity-radar.mjs", "--ref=HEAD"],
    documentation: ["scripts/audits/documentation-maintainability.mjs"],
    "route-drift": ["scripts/checks/check-pages-site-route-drift.mjs"],
    "heavy-files": ["scripts/reports/analyze-heavy-files.mjs"],
    "dead-code": ["node_modules/knip/bin/knip.js", "--config", "scripts/knip.json", "--no-progress", "--reporter", "compact"],
    tree: ["scripts/ci/run-powershell.mjs", "--core", "scripts/audits/audit-repository-tree.ps1"],
    "tree-self-test": ["scripts/ci/run-powershell.mjs", "--core", "scripts/audits/audit-repository-tree.ps1", "-SelfTestOnly"],
  },
  science: {
    "quiz-quality": ["scripts/audits/audit-quiz-quality.mjs"],
    "quiz-sources": ["scripts/audits/audit-quiz-sources.mjs"],
    "plastic-origins": ["scripts/audits/audit-plastic-origins.mjs", "--source-dir", "artifacts/plastic-origins-audit"],
  },
});

const nativeOptions = {
  "vercel/quota": ["--enforce", "--report-only"],
  "supabase/migration-trees": ["--staged", "--base-ref=", "--retry-base-ref=", "--format="],
  "security/clerk-supabase": ["--limit=", "--out="],
  "product/surface": ["--ref=", "--output=", "--generated-at=", "--allow-historical"],
  "repository/architecture": ["--ref=", "--output=", "--require-current"],
  "repository/import-graph": ["--ref=", "--source=", "--output="],
  "repository/modularity": ["--ref=", "--output=", "--top=", "--allow-historical"],
  "repository/documentation": ["--dry-run", "--root=", "--sha=", "--run-id="],
  "repository/route-drift": ["--report="],
  "science/plastic-origins": ["--source-dir=", "--report="],
};
const nativeStrict = new Set(["product/surface", "repository/route-drift"]);
const operationCost = (family, operation) => family === "repository" && ["architecture", "import-graph", "modularity", "dead-code"].includes(operation) ? "high" : "medium";

const completenessByOperation = {
  "product/surface": "COMMITTED_SURFACE",
  "repository/route-drift": "ROUTE_POLICY",
  "repository/documentation": "COMMITTED_DOCUMENTATION",
  "science/plastic-origins": "SOURCE_FILES",
};
const splitOptionsByOperation = {
  "repository/import-graph": ["--source", "--output", "--ref"],
  "repository/documentation": ["--root", "--sha", "--run-id"],
  "repository/route-drift": ["--report"],
  "science/plastic-origins": ["--source-dir", "--report"],
};

function describeFamilyOperation(family, operation, [entry, ...defaults]) {
  const key = `${family}/${operation}`;
  const completeness = entry.endsWith("audit-vercel-surface.mjs") ? "VERIFIED_LIST"
    : completenessByOperation[key] ?? (key.startsWith("science/quiz-") ? "QUIZ_POLICY" : "UNVERIFIED_NATIVE_CONTRACT");
  return { entry, defaults, cost: operationCost(family, operation), scope: "NATIVE_ENGINE_INPUTS",
    dependencies: [], nativeOptions: nativeOptions[key] ?? [], nativeStrict: nativeStrict.has(key),
    selectors: ["--json", "--strict", "--help"], completeness };
}

export function describeAuditCatalog() {
  const families = Object.fromEntries(Object.entries(AUDIT_FAMILIES).map(([family, operations]) => [family,
    Object.fromEntries(Object.entries(operations).map(([operation, command]) =>
      [operation, describeFamilyOperation(family, operation, command)]))]));
  return { schemaVersion: 1, families, quality: {
    entry: "scripts/audits/run-quality-audit.mjs", selectors: ["--scope", "--files", "--changed", "--base-ref", "--json", "--strict", "--measure", "--help"],
    profiles: Object.fromEntries(QUALITY_PROFILES.map((profile) => [profile, planQualityAudit(profile).requested])),
    producers: QUALITY_CATALOG,
  }, gitnexus: { entry: "scripts/audits/audit-gitnexus.mjs", selectors: ["--cycles", "--help", "--list"], scope: "GITNEXUS_INDEX", cost: "high" } };
}

function validateFamilyOptions(family, operation, args) {
  const key = `${family}/${operation}`;
  const allowed = nativeOptions[key] ?? [];
  for (const arg of args) {
    if (["--json", "--strict", "--help"].includes(arg)) continue;
    if (!allowed.some((option) => option.endsWith("=") ? arg.startsWith(option) && arg.length > option.length : arg === option)) {
      throw new Error(`Option non prise en charge pour ${key} ${arg}`);
    }
  }
}

export function resolveAuditCommand(family, operation, args = []) {
  if (args.some((arg) => ["--write", "--write-baseline", "--export"].includes(arg))) return null;
  const command = Object.hasOwn(AUDIT_FAMILIES, family) && Object.hasOwn(AUDIT_FAMILIES[family], operation)
    ? AUDIT_FAMILIES[family][operation] : null;
  if (!command) return null;
  const [entry, ...defaults] = command;
  const nodeFlags = family === "science" && operation.startsWith("quiz-") ? ["--experimental-strip-types"] : [];
  const options = args.some((arg) => arg.startsWith("--ref=")) ? defaults.filter((arg) => !arg.startsWith("--ref=")) : defaults;
  const key = `${family}/${operation}`;
  const splitOptions = splitOptionsByOperation[key] ?? [];
  let base = [...options];
  const forwarded = args.flatMap((arg) => {
    const index = arg.indexOf("=");
    const name = arg.slice(0, index);
    if (index < 0 || !splitOptions.includes(name)) return [arg];
    if (key === "science/plastic-origins") {
      const previous = base.indexOf(name);
      if (previous >= 0) base.splice(previous, 2);
    }
    return [name, arg.slice(index + 1)];
  });
  return [...nodeFlags, path.resolve(root, entry), ...base, ...forwarded];
}

function parseNativeAuditReport(stdout) {
  try { return JSON.parse(stdout); } catch { return null; }
}

async function runAuditFamilyCli() {
  const [family, operation, ...args] = process.argv.slice(2);
  const allArgs = process.argv.slice(2);
  const json = allArgs.includes("--json");
  if (allArgs.includes("--list") && allArgs.every((arg) => ["--list", "--json"].includes(arg) || Object.hasOwn(AUDIT_FAMILIES, arg))) {
    const catalog = describeAuditCatalog();
    console.log(json ? JSON.stringify(catalog) : JSON.stringify(catalog, null, 2));
    process.exit(0);
  }
  if (!operation || operation === "--help" || args.includes("--help")) {
    const catalog = describeAuditCatalog();
    console.log(`Usage: npm run audit:${family ?? "<famille>"} -- <opération> [options]\n${auditContractHelp()}`);
    if (catalog.families[family]) console.log(JSON.stringify(catalog.families[family], null, 2));
    else console.log(`Familles ${Object.keys(AUDIT_FAMILIES).join(", ")}`);
    process.exit(0);
  }
  try { validateFamilyOptions(family, operation, args); }
  catch (error) { console.error(error.message); process.exit(2); }
  const strict = args.includes("--strict");
  const nativeArgs = args.filter((arg) => arg !== "--json" && (arg !== "--strict" || nativeStrict.has(`${family}/${operation}`)));
  const structuredSurface = family === "vercel" && Object.hasOwn(AUDIT_FAMILIES.vercel, operation)
    && AUDIT_FAMILIES.vercel[operation][0].endsWith("audit-vercel-surface.mjs");
  const structuredProduct = family === "product" && operation === "surface";
  const structuredPlastic = family === "science" && operation === "plastic-origins";
  const structuredRoute = family === "repository" && operation === "route-drift";
  const structuredDocumentation = family === "repository" && operation === "documentation";
  const structuredQuiz = family === "science" && ["quiz-quality", "quiz-sources"].includes(operation);
  if ((structuredSurface || structuredProduct || structuredRoute || structuredQuiz || structuredDocumentation) && (json || strict)) nativeArgs.push("--json");
  if ((structuredProduct || structuredRoute) && (json || strict)) {
    const index = nativeArgs.indexOf("--strict");
    if (index >= 0) nativeArgs.splice(index, 1);
  }
  const command = resolveAuditCommand(family, operation, nativeArgs);
  if (!command) {
    const operations = Object.hasOwn(AUDIT_FAMILIES, family) ? Object.keys(AUDIT_FAMILIES[family]).join(", ") : null;
    console.error(["--write", "--write-baseline", "--export"].some((flag) => args.includes(flag))
      ? "Les opérations d’écriture utilisent leurs commandes dédiées."
      : operations ? `Audit ${family} disponible pour ${operations}.` : `Familles disponibles ${Object.keys(AUDIT_FAMILIES).join(", ")}.`);
    process.exitCode = 2;
  } else {
    const candidate = json || strict ? auditCandidate(root) : null;
    const result = await runCommandWithTimeout({
      command: { executable: process.execPath, args: command }, cwd: root, timeoutMs: AUDIT_TIMEOUT_MS,
      ...(json ? { onStdout: () => {}, onStderr: () => {} } : { onStdout: (text) => process.stdout.write(text), onStderr: (text) => process.stderr.write(text) }),
    });
    const outputPath = result.stdout.match(/^ARCHITECTURE_AUDIT_OUTPUT:\s*(.+)$/m)?.[1]?.trim();
    const explicitOutput = args.filter((arg) => /^--(?:output|report)=/.test(arg)).map((arg) => arg.slice(arg.indexOf("=") + 1));
    registerAuditExportInputs({ files: [outputPath, ...explicitOutput], metadata: {
      family, operation, nativeExitCode: result.exitCode, executionStatus: result.status,
      scope: "NATIVE_ENGINE_INPUTS", durationMs: Math.round(result.elapsedSeconds * 1000),
    } });
    if (json || strict) {
      let nativeReport = null;
      if ((structuredSurface || structuredProduct || structuredPlastic || structuredRoute || structuredQuiz || structuredDocumentation) && [0, 1].includes(result.exitCode)) {
        nativeReport = parseNativeAuditReport(result.stdout);
      }
      const verifiedList = result.status === "PASS" && structuredSurface && nativeReport?.completeness === "COMPLETE" && Array.isArray(nativeReport.findings) && Array.isArray(nativeReport.scope);
      const verifiedProduct = result.status === "PASS" && structuredProduct && /^[a-f0-9]{40}$/i.test(nativeReport?.refInfo?.resolved ?? "")
        && Array.isArray(nativeReport?.rows) && Array.isArray(nativeReport?.invariantErrors) && Array.isArray(nativeReport?.findingsReview);
      const verifiedPlastic = result.status === "PASS" && structuredPlastic && Array.isArray(nativeReport?.sourceErrors)
        && Number.isInteger(nativeReport?.sourceRows) && Number.isInteger(nativeReport?.exactDuplicateRowsGrouped);
      const verifiedRoute = result.status === "PASS" && structuredRoute && typeof nativeReport?.driftDetected === "boolean" && !!nativeReport.report?.counts;
      const verifiedDocumentation = result.status === "PASS" && structuredDocumentation && nativeReport?.kind === "documentation-maintainability"
        && /^[a-f0-9]{40}$/i.test(nativeReport.auditedHead ?? "") && Array.isArray(nativeReport.documents)
        && Array.isArray(nativeReport.contractReviews) && Number.isInteger(nativeReport.summary?.notMeasuredContracts);
      const verifiedQuiz = structuredQuiz && Number.isInteger(nativeReport?.totalQuestions)
        && (operation === "quiz-quality" ? Number.isInteger(nativeReport.totalErrors) && Array.isArray(nativeReport.findings)
          : Number.isInteger(nativeReport.blockingIssuesCount) && Array.isArray(nativeReport.questionsToReview));
      const quizFailures = verifiedQuiz ? nativeReport.totalErrors ?? nativeReport.blockingIssuesCount : null;
      const verified = verifiedList || verifiedProduct || verifiedRoute || verifiedQuiz
        || verifiedDocumentation && nativeReport.summary.notMeasuredContracts === 0
          && nativeReport.contractInventory?.sqlMigrations?.runtimePresence === "MEASURED"
        || verifiedPlastic && nativeReport.sourceErrors.length === 0;
      const report = auditMetadata({ command: { executable: process.execPath, args: command, cwd: root }, candidate,
        requestedScope: { family, operation, args }, analyzedScope: verifiedList ? { mode: "GLOBAL", roots: nativeReport.scope }
          : verifiedProduct ? { mode: "GIT_TREE", sha: nativeReport.refInfo.resolved, scope: "PRODUCT_SURFACE" }
          : verifiedRoute ? { mode: "GLOBAL", scope: "PAGES_SITE_ROUTE_COHERENCE" }
          : verifiedDocumentation ? { mode: "GIT_TREE", sha: nativeReport.auditedHead, scope: "DOCUMENTATION_MAINTAINABILITY" }
          : verifiedQuiz ? { mode: "GLOBAL", scope: "QUIZ_QUESTION_BANK", questions: nativeReport.totalQuestions }
          : verifiedPlastic ? { mode: "SOURCE_FILES", directory: args.find((arg) => arg.startsWith("--source-dir="))?.slice(13) ?? "artifacts/plastic-origins-audit" }
          : { mode: "NATIVE_ENGINE_INPUTS", entry: AUDIT_FAMILIES[family][operation][0] },
        durationMs: Math.round(result.elapsedSeconds * 1000), executionStatus: verifiedQuiz ? "PASS" : result.status,
        policyStatus: verifiedList ? nativeReport.policyStatus : verifiedProduct ? nativeReport.invariantErrors.length ? "FAIL" : "PASS"
          : verifiedRoute ? nativeReport.driftDetected ? "FAIL" : "PASS" : verifiedQuiz ? quizFailures ? "FAIL" : "PASS"
            : verifiedDocumentation ? "NOT_APPLICABLE" : verifiedPlastic ? "NOT_APPLICABLE" : "NOT_EVALUATED",
        completeness: verified ? "COMPLETE" : verifiedPlastic || verifiedDocumentation ? "PARTIAL" : "UNVERIFIED",
        provenance: verifiedProduct || verifiedDocumentation ? "COMMITTED_SNAPSHOT" : "WORKTREE_LIVE_NATIVE_ENGINE",
        findings: verifiedList ? nativeReport.findings : verifiedProduct ? [...nativeReport.invariantErrors, ...nativeReport.findingsReview]
          : verifiedRoute ? nativeReport.driftDetected ? [{ rule: "ROUTE_DRIFT", details: nativeReport.report }] : []
          : verifiedQuiz ? operation === "quiz-quality" ? nativeReport.findings.filter((entry) => entry.errors.length || entry.warnings.length)
            : Object.entries(nativeReport).filter(([, value]) => Array.isArray(value)).flatMap(([category, entries]) => entries.map((entry) => ({ category, ...entry })))
          : verifiedDocumentation ? nativeReport.documents.filter((entry) => ["REVIEW_REQUIRED", "ARCHITECTURE_REVIEW"].includes(entry.level))
          : verifiedPlastic ? [...nativeReport.sourceErrors.map((message) => ({ message })),
            ...(nativeReport.exactDuplicateRowsGrouped ? [{ rule: "EXACT_DUPLICATE_ROWS", count: nativeReport.exactDuplicateRowsGrouped }] : [])] : null,
        limits: [...(verifiedPlastic ? nativeReport.sourceErrors : verifiedDocumentation ? [
          ...nativeReport.contractReviews.filter((entry) => entry.status === "NOT_MEASURED"),
          ...(nativeReport.contractInventory?.sqlMigrations?.runtimePresence !== "MEASURED"
            ? [nativeReport.contractInventory?.sqlMigrations?.runtimeReason ?? "SQL_RUNTIME_PRESENCE_NOT_MEASURED"] : [])]
          : verified ? [] : ["Native output has no verified common measurement contract."]), ...(result.error ? [result.error.message] : [])] });
      if (json) process.stdout.write(`${JSON.stringify({ ...report, native: { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr } })}\n`);
      if (strict && !verified) console.error("Réception stricte impossible pour ce contrat natif sans preuve de complétude.");
      if (strict && !json && verified) process.stdout.write(`${JSON.stringify(report)}\n`);
      if (strict && (!verified || report.policyStatus === "FAIL")) process.exitCode = 1;
      else process.exitCode = result.exitCode ?? 1;
    } else {
      if (result.error) console.error(result.error.message);
      if (result.timedOut) console.error(`Audit ${family}/${operation} interrompu après ${AUDIT_TIMEOUT_MS} ms.`);
      process.exitCode = result.exitCode ?? 1;
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runAuditFamilyCli();
}
