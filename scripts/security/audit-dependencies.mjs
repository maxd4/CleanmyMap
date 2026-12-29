#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCandidateSha, writeQualityEvidence } from "../checks/quality-evidence.mjs";
import { extractAuditFindings as extractFindings, mitigationMatches } from "./audit-dependencies-analysis.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "../..");
const GOVERNANCE_DOCUMENT = "documentation/security/dependency-advisory-governance.md";
const SECURITY_EVIDENCE_ROOT = "artifacts/ci/security-evidence";

export function extractAuditFindings(auditReport, lockfile = {}) {
  return extractFindings(auditReport, lockfile, {
    explicitMitigations: EXPLICIT_MITIGATIONS,
    explicitNotApplicable: EXPLICIT_NOT_APPLICABLE,
    exactAdvisoryExceptions: EXACT_ADVISORY_EXCEPTIONS,
    blockedUpstreamAdvisories: BLOCKED_UPSTREAM_ADVISORIES,
  });
}

export const AUDIT_SEVERITIES = Object.freeze(["high", "critical"]);

// These are exact, repository-owned backports. No wildcard, package-wide, or
// severity-wide exception belongs in this registry.
export const EXPLICIT_MITIGATIONS = Object.freeze([
  Object.freeze({
    advisory: "GHSA-w3rx-r6r6-pgpr",
    packageName: "image-size",
    version: "2.0.3",
    path: "apps/mobile/vendor/image-size",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/image-size-security.test.mjs",
  }),
  Object.freeze({
    advisory: "GHSA-5p2g-fcmc-qvqq",
    packageName: "image-size",
    version: "2.0.3",
    path: "apps/mobile/vendor/image-size",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/image-size-security.test.mjs",
  }),
  Object.freeze({
    advisory: "GHSA-528h-pc64-c93x",
    packageName: "stream-json",
    version: "1.9.1",
    path: "apps/mobile/vendor/stream-json",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/stream-json-jayson-security.test.mjs",
  }),
  Object.freeze({
    advisory: "GHSA-mjw6-4jj6-33hc",
    packageName: "stream-json",
    version: "1.9.1",
    path: "apps/mobile/vendor/stream-json",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/stream-json-jayson-security.test.mjs",
  }),
  Object.freeze({
    advisory: "GHSA-86w9-cpqp-85rv",
    packageName: "node-forge",
    version: "1.4.0",
    path: "apps/mobile/vendor/node-forge",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/node-forge-security.test.mjs",
  }),
  Object.freeze({
    advisory: "GHSA-VFJ7-8CJW-P6XM",
    packageName: "braces",
    version: "3.0.4",
    path: "apps/mobile/vendor/braces",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/braces-security.test.mjs",
  }),
  Object.freeze({
    advisory: "GHSA-GCQX-W48M-W2H4",
    packageName: "deepmerge",
    version: "4.3.2",
    path: "apps/mobile/vendor/deepmerge",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/deepmerge-security.test.mjs",
  }),
]);

// These are exact, repository-owned non-applicability decisions. They are
// scoped to one package, version and path and require the same evidence as a
// local backport; they are not package-wide or severity-wide exceptions.
export const EXPLICIT_NOT_APPLICABLE = Object.freeze([
  Object.freeze({
    advisory: "GHSA-hqr4-qq8f-hg3x",
    packageName: "stream-json",
    version: "1.9.1",
    path: "apps/mobile/vendor/stream-json",
    documentation: GOVERNANCE_DOCUMENT,
    verification: "apps/mobile/security/stream-json-jayson-security.test.mjs",
  }),
]);

const EXACT_ADVISORY_EXCEPTIONS = Object.freeze([
  ...EXPLICIT_MITIGATIONS,
  ...EXPLICIT_NOT_APPLICABLE,
]);

// Diagnostic classification only: this entry covers the still-blocking
// upstream vulnerable `braces@3.0.3` path. The exact local `braces@3.0.4`
// backport is accepted only through EXPLICIT_MITIGATIONS and is not an upstream
// release or a broader exemption.
export const BLOCKED_UPSTREAM_ADVISORIES = Object.freeze({
  "GHSA-VFJ7-8CJW-P6XM": Object.freeze({
    packageName: "braces",
    vulnerableVersion: "3.0.3",
  }),
});

export function validateMitigationRegistry(repositoryRoot = REPO_ROOT) {
  const seen = new Set();
  for (const mitigation of EXACT_ADVISORY_EXCEPTIONS) {
    const fields = [mitigation.advisory, mitigation.packageName, mitigation.version, mitigation.path];
    if (fields.some((field) => typeof field !== "string" || field.length === 0 || field.includes("*"))) {
      throw new Error("Invalid dependency advisory mitigation registry entry");
    }
    const key = fields.join("|");
    if (seen.has(key)) throw new Error(`Duplicate dependency advisory mitigation: ${key}`);
    seen.add(key);

    for (const relativePath of [mitigation.documentation, mitigation.verification]) {
      const absolutePath = path.join(repositoryRoot, relativePath);
      if (!fs.existsSync(absolutePath)) {
        throw new Error(`Missing mitigation evidence: ${relativePath}`);
      }
    }
    const documentation = fs.readFileSync(
      path.join(repositoryRoot, mitigation.documentation),
      "utf8",
    );
    for (const marker of [mitigation.advisory, mitigation.packageName, mitigation.version, mitigation.path]) {
      if (!documentation.includes(marker)) {
        throw new Error(`Mitigation documentation is missing ${marker}: ${key}`);
      }
    }
  }
}

export function evaluateAuditPolicy({ auditReport, lockfile, repositoryRoot = REPO_ROOT } = {}) {
  validateMitigationRegistry(repositoryRoot);
  const findings = extractAuditFindings(auditReport, lockfile);
  const gatedFindings = findings.filter((finding) => AUDIT_SEVERITIES.includes(finding.severity));
  const mitigated = gatedFindings.filter((finding) =>
    EXPLICIT_MITIGATIONS.some((mitigation) => mitigationMatches(finding, mitigation)));
  const notApplicable = findings.filter((finding) =>
    EXPLICIT_NOT_APPLICABLE.some((entry) => mitigationMatches(finding, entry)));
  const unmitigated = gatedFindings.filter((finding) =>
    !EXACT_ADVISORY_EXCEPTIONS.some((entry) => mitigationMatches(finding, entry)));
  return Object.freeze({
    findings: Object.freeze(findings),
    gatedFindings: Object.freeze(gatedFindings),
    mitigated: Object.freeze(mitigated),
    notApplicable: Object.freeze(notApplicable),
    unmitigated: Object.freeze(unmitigated),
    passed: unmitigated.length === 0,
  });
}

export function parseAuditOutput(output) {
  const text = String(output ?? "").trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace < 0 || lastBrace < firstBrace) {
    throw new Error("npm audit did not return a JSON object");
  }
  try {
    return JSON.parse(text.slice(firstBrace, lastBrace + 1));
  } catch (error) {
    throw new Error(`Unable to parse npm audit JSON: ${error.message}`);
  }
}

export function buildNpmAuditInvocation() {
  return {
    executable: process.platform === "win32" ? "npm.cmd" : "npm",
    args: ["audit", "--json"],
  };
}

function formatFinding(finding) {
  return [
    finding.severity.toUpperCase(),
    finding.advisory ?? "UNKNOWN_ADVISORY",
    `${finding.packageName}@${finding.version ?? "unknown"}`,
    finding.path,
  ].join(" | ");
}

function formatFindingDiagnostics(finding) {
  const rootAdvisories = finding.rootAdvisories.length > 0
    ? finding.rootAdvisories.join(", ")
    : "UNKNOWN_ADVISORY";
  const transitivePaths = finding.rootPaths.length > 0
    ? finding.rootPaths
      .map((rootPath) => `${rootPath.path.join(" -> ")} -> ${rootPath.advisory}`)
      .join(" || ")
    : "UNKNOWN_ADVISORY";
  return [
    `ROOT_ADVISORY: ${rootAdvisories}`,
    `AFFECTED_PACKAGE: ${finding.packageName}@${finding.version ?? "unknown"}`,
    `TRANSITIVE_PATH: ${transitivePaths}`,
    `PARENT_PACKAGES: ${finding.parentPackages.length > 0 ? finding.parentPackages.join(", ") : "none"}`,
    `RUNTIME_SCOPE: ${finding.runtimeScope}`,
    `MITIGATION_STATUS: ${finding.mitigationStatus}`,
  ].join("\n");
}

export function formatAuditPolicyResult(result) {
  const lines = [
    `npm audit High/Critical findings: ${result.gatedFindings.length}`,
    `Mitigated exact exceptions: ${result.mitigated.length}`,
    `Not-applicable exact exceptions: ${result.notApplicable.length}`,
    "High/Critical advisory diagnostics:",
  ];
  for (const finding of result.notApplicable) {
    lines.push(`NOT_APPLICABLE: ${formatFinding(finding)}`);
  }
  for (const finding of result.gatedFindings) {
    lines.push(formatFindingDiagnostics(finding));
  }
  if (result.unmitigated.length > 0) {
    lines.push("Unmitigated High/Critical findings:");
    lines.push(...result.unmitigated.map(formatFinding));
  }
  lines.push(result.passed
    ? "Dependency advisory policy: PASS"
    : "Dependency advisory policy: FAIL");
  return lines.join("\n");
}

export function runDependencyAudit({ repositoryRoot = REPO_ROOT, spawn = spawnSync } = {}) {
  const invocation = buildNpmAuditInvocation();
  const spawnExecutable = process.platform === "win32"
    ? process.env.ComSpec || "cmd.exe"
    : invocation.executable;
  const spawnArgs = process.platform === "win32"
    ? ["/d", "/s", "/c", `${invocation.executable} ${invocation.args.join(" ")}`]
    : invocation.args;
  const result = spawn(spawnExecutable, spawnArgs, {
    cwd: repositoryRoot,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const auditReport = parseAuditOutput(output);
  const lockfile = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "package-lock.json"), "utf8"));
  const policy = evaluateAuditPolicy({ auditReport, lockfile, repositoryRoot });
  return Object.freeze({
    ...policy,
    npmExitCode: result.status,
    invocation,
  });
}

function severityCounts(findings) {
  return findings.reduce((counts, finding) => {
    const severity = finding.severity ?? "unknown";
    counts[severity] = (counts[severity] ?? 0) + 1;
    return counts;
  }, {});
}

function writeDependencyEvidence(result, status = result.passed ? "PASS" : "FAIL") {
  writeQualityEvidence({
    repositoryRoot: REPO_ROOT,
    evidenceRoot: SECURITY_EVIDENCE_ROOT,
    fileKey: "dependency-advisory",
    gate: "dependencies",
    candidateSha: resolveCandidateSha(REPO_ROOT),
    candidateRef: process.env.CANDIDATE_SHA ?? "HEAD",
    status,
    findings: result.gatedFindings.length,
    metrics: {
      allFindings: result.findings.length,
      highCriticalFindings: result.gatedFindings.length,
      mitigatedHighCritical: result.mitigated.length,
      unmitigatedHighCritical: result.unmitigated.length,
      npmExitCode: result.npmExitCode,
      severityCounts: severityCounts(result.findings),
    },
  });
}

function main() {
  try {
    const result = runDependencyAudit();
    writeDependencyEvidence(result);
    console.log(formatAuditPolicyResult(result));
    process.exitCode = result.passed ? 0 : 1;
  } catch (error) {
    try {
      writeQualityEvidence({
        repositoryRoot: REPO_ROOT,
        evidenceRoot: SECURITY_EVIDENCE_ROOT,
        fileKey: "dependency-advisory",
        gate: "dependencies",
        candidateSha: resolveCandidateSha(REPO_ROOT),
        candidateRef: process.env.CANDIDATE_SHA ?? "HEAD",
        status: "FAIL",
        findings: null,
        metrics: {},
        details: { executionError: error?.constructor?.name ?? "Error" },
      });
    } catch {
      // Preserve the blocking audit error if evidence cannot be written.
    }
    console.error(`Dependency advisory policy: ERROR\n${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) {
  main();
}
