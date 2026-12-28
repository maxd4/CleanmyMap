import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as investigationState from "./validation-investigation-state.mjs";
import * as artifactRetention from "../dev/artifact-retention.mjs";
import * as validationEvidence from "./validation-evidence.mjs";
import * as anomalyRegistry from "./browser-anomaly-registry.mjs";
import {
  buildBehavioralProof, attachCompleteFailureSignatures, buildCompactPlaywrightDiagnostic,
  collectSuiteScenarios, loadHistoricalBaseline,
} from "./playwright-compact-diagnostic-projection.mjs";
import { errorRecords, compactGroups, observedErrorRecord } from "./playwright-compact-diagnostic-records.mjs";
export { buildBehavioralProof } from "./playwright-compact-diagnostic-projection.mjs";
export { attachCompleteFailureSignatures, compareCompactDiagnostics, buildCompactPlaywrightDiagnostic } from "./playwright-compact-diagnostic-projection.mjs";
const resolveInvestigationCandidateIdentity = investigationState.resolveInvestigationCandidateIdentity ?? investigationState.default?.resolveInvestigationCandidateIdentity;
const recordInvestigationAttempts = investigationState.recordInvestigationAttempts ?? investigationState.default?.recordInvestigationAttempts;
const pruneArtifactRetention = artifactRetention.pruneArtifactRetention ?? artifactRetention.default?.pruneArtifactRetention;
const verifyDynamicCandidateMaterialization = validationEvidence.verifyDynamicCandidateMaterialization ?? validationEvidence.default?.verifyDynamicCandidateMaterialization;
const verifyCiCheckoutCandidate = validationEvidence.verifyCiCheckoutCandidate;
const generateRegistry = anomalyRegistry.generateRegistry ?? anomalyRegistry.default?.generateRegistry;
const DEFAULT_LIMIT_BYTES = 4096;
const PRIVATE_OUTPUT_DIRECTORY = "artifacts/ci/playwright-diagnostics";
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
