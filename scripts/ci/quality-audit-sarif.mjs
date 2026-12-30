#!/usr/bin/env node

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const includedProducers = new Set([
  "dead-code", "complexity", "top-heavy", "cycles", "type-safety", "quality-gaming",
  "file-naming", "path-integrity", "architecture-boundary", "public-facades", "root-hygiene",
  "stack-doc-drift", "route-drift",
]);
const NOISY_PROXIMITY_RULES = new Set([
  "near-complexity-threshold",
  "near-function-length-threshold",
]);

function normalizedUri(file) {
  const value = String(file ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
  if (!value || value.startsWith("/") || /^[A-Za-z]:/.test(value) || value.split("/").includes("..")) return null;
  return value.split("/").map(encodeURIComponent).join("/");
}

function findingLevel(finding, producer) {
  if (["JUSTIFIED", "FALSE_POSITIVE", "INFORMATIONAL"].includes(finding.disposition)) return null;
  const nativeRule = String(finding.rule ?? finding.finding?.rule ?? finding.finding?.type ?? "");
  if (NOISY_PROXIMITY_RULES.has(nativeRule)) return null;
  if (producer === "complexity" && finding.baselineStatus === "HISTORICAL" && finding.ratchetViolation !== true) {
    return null;
  }
  if (finding.policyImpact === "BLOCKING" || finding.ratchetViolation === true) return "error";
  if (["WARNING", "warning"].includes(finding.severity) || finding.policyImpact === "WARNING") return "warning";
  if (["ACTIONABLE", "UNCLASSIFIED"].includes(finding.disposition)) return "warning";
  return null;
}

function findingMessage(finding) {
  const raw = finding.finding ?? {};
  const message = raw.message ?? raw.reason ?? raw.detail ?? raw.review?.reason ?? finding.message;
  if (typeof message === "string" && message.trim()) return message.trim();
  const rule = finding.rule ?? raw.rule ?? raw.type ?? "active quality finding";
  return `${finding.sources?.[0] ?? "quality"}: ${rule}`;
}

export function toQualitySarif(findings) {
  const results = [];
  for (const finding of findings ?? []) {
    const producer = finding.sources?.find((source) => includedProducers.has(source));
    if (!producer) continue;
    const level = findingLevel(finding, producer);
    if (level !== "error" && level !== "warning") continue;
    const file = normalizedUri(finding.file ?? finding.locations?.[0]);
    if (!file) continue;
    const line = Number(finding.line ?? finding.finding?.line ?? finding.finding?.startLine ?? 1);
    const validLine = Number.isInteger(line) && line >= 1 ? line : 1;
    const nativeRule = String(finding.rule ?? finding.finding?.rule ?? finding.finding?.type ?? "finding");
    const ruleId = `cleanmymap/${producer}/${nativeRule.replace(/[^A-Za-z0-9._-]+/g, "-")}`;
    const identity = finding.defectId ?? finding.id ?? `${producer}:${file}:${nativeRule}:${validLine}:${findingMessage(finding)}`;
    const fingerprint = createHash("sha256").update(String(identity)).digest("hex");
    results.push({
      ruleId,
      level,
      message: { text: findingMessage(finding) },
      locations: [{ physicalLocation: {
        artifactLocation: { uri: file },
        region: { startLine: validLine },
      } }],
      partialFingerprints: { "cleanmymap/v1": fingerprint },
    });
  }
  results.sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.locations[0].physicalLocation.artifactLocation.uri.localeCompare(b.locations[0].physicalLocation.artifactLocation.uri) || a.partialFingerprints["cleanmymap/v1"].localeCompare(b.partialFingerprints["cleanmymap/v1"]));
  const ruleIds = [...new Set(results.map((result) => result.ruleId))].sort();
  return {
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [{ tool: { driver: { name: "CleanMyMap quality audit", rules: ruleIds.map((id) => ({ id })) } }, results }],
  };
}

async function generateQualityAuditSarif({ output, dryRun = false, log = console.error } = {}) {
  const audit = spawnSync(process.execPath, [path.join(root, "scripts/audits/run-quality-audit.mjs"), "all", "--json"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    shell: false,
    windowsHide: true,
  });
  if (audit.error) throw audit.error;
  let report;
  try { report = JSON.parse(audit.stdout); }
  catch { throw new Error(`Quality audit did not return JSON (exit ${audit.status}): ${audit.stderr.slice(-4000)}`); }
  const orchestration = report.orchestration;
  if (!orchestration || !Array.isArray(orchestration.findings) || !Array.isArray(orchestration.producers)) {
    throw new Error("Quality audit returned no consolidated findings contract.");
  }
  const sarif = toQualitySarif(orchestration.findings);
  const target = path.resolve(root, output ?? "artifacts/ci/cleanmymap-quality.sarif");
  if (!target.startsWith(`${root}${path.sep}`)) throw new Error("SARIF output must stay under the repository root");
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(sarif, null, 2)}\n`, { flag: "w" });
  log(`QUALITY_SARIF_RESULTS=${sarif.runs[0].results.length}`);
  log(`QUALITY_SARIF_OUTPUT=${path.relative(root, target).replaceAll("\\", "/")}`);
  log(`QUALITY_AUDIT_EXECUTION=${orchestration.executionStatus}; completeness=${orchestration.completeness}; dryRun=${dryRun}`);
  for (const producer of orchestration.producers.filter((entry) => includedProducers.has(entry.id) && entry.executionStatus === "FAIL")) {
    log(`QUALITY_PRODUCER_FAILED=${producer.id}`);
  }
  return { sarif, orchestration, output: target };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const output = process.argv.slice(2).find((arg) => arg.startsWith("--output="))?.slice(9);
    await generateQualityAuditSarif({ output, dryRun: process.argv.includes("--dry-run") });
  } catch (error) {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 1;
  }
}
