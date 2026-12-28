#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AUDIT_COMMANDS, auditExportIdentity } from "./audit-command-registry.mjs";
import { exportAuditArchive } from "./audit-export-archive.mjs";
import { auditCandidate } from "./audit-contract.mjs";
import { planQualityAudit } from "./quality-audit-catalog.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const logLimit = 16 * 1024 * 1024;
const qualityBaselines = {
  "architecture-boundary": ["architecture-import-boundary-baseline.json"], cycles: ["cycles-baseline.json"],
  "file-naming": ["file-naming-baseline.json"], "dead-code": ["dead-code-baseline.json", "dead-code-justifications.json"],
  duplication: ["duplication-metrics-baseline.json", "duplication-runtime-baseline.json", "duplication-tests-baseline.json", "duplication-data-baseline.json", "duplication-sql-tests-baseline.json", "duplication-justifications.json"],
  complexity: ["complexity-baseline.json"], "top-heavy": ["heavy-files-baseline.json"],
  coverage: ["coverage-baseline.json", "coverage-mobile-baseline.json"], mutation: ["mutation-baseline.json"],
};
const familyReferences = {
  vercel: ["documentation/operations/github-vercel-governance-audit.md", "documentation/operations/audits/vercel-surface-report.md"],
  supabase: ["documentation/operations/runbook-supabase-convergence.md", "documentation/database/supabase-quota-audit.md"],
  security: ["documentation/operations/clerk-supabase-audit.md"],
  product: ["documentation/product/vision-et-objectifs.md"],
  repository: ["documentation/architecture/system-overview.md"],
  science: ["documentation/product/SCIENTIFIC_PROTOCOL.md"],
};

function appendQualityBaselineInputs(files, args) {
  try {
    const plan = planQualityAudit(args.find((arg) => !arg.startsWith("--")));
    for (const producer of plan.ordered) {
      files.push(...(qualityBaselines[producer.id] ?? []).map((file) => `scripts/checks/${file}`));
    }
  } catch { /* Invalid commands still receive an export with diagnostics. */ }
}

function canonicalInputs(name, args) {
  const files = [];
  const family = name.slice("audit:".length);
  files.push(...(familyReferences[family] ?? []));
  if (family === "vercel" && args.includes("quota")) files.push("scripts/audits/vercel-quota-audit-baseline.json");
  if (family === "vercel" && args.includes("k6-uptime")) files.push(
    "scripts/performance/run-k6-uptime.mjs",
    "scripts/performance/k6-uptime.js",
    "apps/web/src/app/api/uptime/route.ts",
    "apps/web/src/lib/rate-limit/middleware.ts",
    "documentation/development/TESTING.md",
    "documentation/operations/platform-cost-governance.md",
  );
  if (name === "audit:supabase-migration-trees") files.push(...familyReferences.supabase);
  if (name === "audit:gitnexus" || name === "audit:gitnexus:cycles") files.push("documentation/architecture/system-overview.md");
  if (name === "audit:quality") {
    appendQualityBaselineInputs(files, args);
    files.push(
      "documentation/development/testing-quality-audits.md",
      "documentation/development/testing-quality-coverage.md",
      "documentation/development/quality-fix-rigor.md",
      "documentation/development/quality-audit-control-inventory.md",
      "documentation/development/quality-audit-history.md",
    );
  }
  return files;
}

const auditCommandsWithoutExport = new Set(["audit:mobile-api-discovery", "audit:operations-discovery"]);

export function auditExportEnabled(env, args, name) {
  const operation = args.find((arg) => !arg.startsWith("--"));
  const repositoryTreeSelfTest = name === "audit:repository" && operation === "tree-self-test";
  if (auditCommandsWithoutExport.has(name) || repositoryTreeSelfTest || env.CMM_AUDIT_EXPORT_CHILD) return false;
  if (args.some((arg) => ["--help", "--list"].includes(arg))) return false;
  if (env.CMM_AUDIT_EXPORT === "1") return true;
  return Boolean(env.CODEX_THREAD_ID && !env.CI && !env.NODE_TEST_CONTEXT);
}

function captureAuditProcess({ repositoryRoot, engine, engineArgs, childEnv, enabled }) {
  const output = { stdout: [], stderr: [] };
  const sizes = { stdout: 0, stderr: 0 };
  const truncated = new Set();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [...engine, ...engineArgs], { cwd: repositoryRoot, env: childEnv,
      stdio: enabled ? ["inherit", "pipe", "pipe"] : "inherit", windowsHide: true });
    const interrupt = () => child.kill("SIGINT");
    const terminate = () => child.kill("SIGTERM");
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", terminate);
    for (const stream of ["stdout", "stderr"]) child[stream]?.on("data", (chunk) => {
      process[stream].write(chunk);
      const available = logLimit - sizes[stream];
      if (chunk.length > available) truncated.add(stream);
      if (available > 0) { const part = chunk.subarray(0, available); output[stream].push(part); sizes[stream] += part.length; }
    });
    let spawnFailed = false;
    child.once("error", (error) => { spawnFailed = true; output.stderr.push(Buffer.from(error.message)); });
    child.once("close", (code, signal) => {
      process.removeListener("SIGINT", interrupt);
      process.removeListener("SIGTERM", terminate);
      const exitCode = spawnFailed ? 1 : Number.isInteger(code) && code >= 0 ? code : signal === "SIGINT" ? 130 : 1;
      resolve({ exitCode, output, truncated });
    });
  });
}

function exportCapturedAudit({ repositoryRoot, name, args, engineArgs, env, candidate, startedAt, started,
  index, output, truncated, exitCode, fullRaw }) {
  const records = fs.existsSync(index) ? fs.readFileSync(index, "utf8").split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line)) : [];
  const stdout = Buffer.concat(output.stdout).toString("utf8");
  let contract = null;
  try {
    const report = JSON.parse(stdout);
    const source = report.orchestration?.contract ?? report.qualityOrchestration?.contract ?? report.contract ?? report;
    if (source.requestedScope && source.analyzedScope) {
      const { requestedScope, analyzedScope, executionStatus, policyStatus, completeness, provenance, exclusions, limits } = source;
      contract = { requestedScope, analyzedScope, executionStatus, policyStatus, completeness, provenance, exclusions, limits };
    }
  } catch { /* Native text output has no verified structured contract. */ }
  return exportAuditArchive({ root: repositoryRoot, outputRoot: env.CMM_CANONICAL_REPO_ROOT ?? repositoryRoot,
    identity: auditExportIdentity(name, engineArgs), command: `npm run ${name} --`, args, candidate, startedAt,
    durationMs: Math.round(performance.now() - started), exitCode,
    files: [...canonicalInputs(name, engineArgs), ...records.flatMap((record) => record.files ?? [])],
    qualityReport: records.at(-1)?.qualityReport ?? null, stdout, stderr: Buffer.concat(output.stderr).toString("utf8"),
    metadata: contract ?? records.at(-1)?.metadata ?? null, limits: [...truncated].map((stream) => `${stream}_TRUNCATED`), fullRaw,
  });
}

export async function runAuditCommand({ repositoryRoot = root, name, engine = AUDIT_COMMANDS[name], args = [], env = process.env }) {
  if (!engine) throw new Error("Commande d’audit inconnue.");
  const fullRaw = name === "audit:quality" && args.includes("--full-raw");
  const engineArgs = fullRaw ? args.filter((arg) => arg !== "--full-raw") : args;
  const enabled = auditExportEnabled(env, args, name);
  const startedAt = new Date().toISOString();
  const started = performance.now();
  const candidate = enabled ? auditCandidate(repositoryRoot) : null;
  const temporary = enabled ? fs.mkdtempSync(path.join(os.tmpdir(), "cmm-audit-export-")) : null;
  const index = temporary && path.join(temporary, "inputs.jsonl");
  const childEnv = { ...env, CMM_AUDIT_EXPORT_CHILD: "1", ...(index ? { CMM_AUDIT_EXPORT_INDEX: index } : {}) };
  try {
    const { exitCode, output, truncated } = await captureAuditProcess({ repositoryRoot, engine, engineArgs, childEnv, enabled });
    if (!enabled) return { exitCode };
    const result = exportCapturedAudit({ repositoryRoot, name, args, engineArgs, env, candidate, startedAt, started,
      index, output, truncated, exitCode, fullRaw });
    return { exitCode: result.manifest.exitCode, archive: result };
  } finally { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, ...args] = process.argv.slice(2);
  try {
    const result = await runAuditCommand({ name, args });
    if (result.archive) console.error(`AUDIT_EXPORT: ${result.archive.path} (${result.archive.bytes} bytes, SHA-256 ${result.archive.sha256})`);
    for (const entry of result.archive?.replacedArchives ?? []) console.error(`AUDIT_EXPORT_REPLACED: ${entry.path} (${entry.bytes} bytes, SHA-256 ${entry.sha256})`);
    process.exitCode = result.exitCode;
  } catch (error) { console.error(`AUDIT_EXPORT_FAILED: ${error.message}`); process.exitCode = 1; }
}
