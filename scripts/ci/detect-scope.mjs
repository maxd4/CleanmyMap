import { execFileSync } from "node:child_process";
import fs from "node:fs";
import process from "node:process";
import { gitExecutable } from "./git-executable.mjs";
import { getCandidateDiffFiles, isWebCoverageRelevantFile, isWebRuntimeCoverageRelevantFile } from "./coverage-publication.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/i;

// Keep this list aligned with the Python dependency manifests consumed by the
// repository's validation lanes. A dependency-only change is executable risk:
// it must select the Python lane even when no .py source file changed.
const PYTHON_DEPENDENCY_MANIFESTS = new Set([
  "maintenance/python/requirements.txt",
  "maintenance/python/requirements-dev.txt",
  "maintenance/python/requirements-lock.txt",
  "maintenance/python/requirements-pip-audit.txt",
  "maintenance/python/requirements-sonarqube-source.txt",
]);

const EMPTY_SCOPE = Object.freeze({
  docsOnly: false,
  governanceRelevant: false,
  githubActionsRelevant: false,
  webCodeRelevant: false,
  mobileCodeRelevant: false,
  webOnly: false,
  mobileOnly: false,
  buildRelevant: false,
  dependencyGraphRelevant: false,
  dependencyAuditRelevant: false,
  dependencyAuditControllerRelevant: false,
  securityToolingRelevant: false,
  webCoverageRelevant: false,
  nodeCoverageRelevant: false,
  pythonCoverageRelevant: false,
});

const FULL_SCOPE = Object.freeze({
  docsOnly: false,
  governanceRelevant: true,
  githubActionsRelevant: true,
  webCodeRelevant: true,
  mobileCodeRelevant: true,
  webOnly: false,
  mobileOnly: false,
  buildRelevant: true,
  dependencyGraphRelevant: true,
  dependencyAuditRelevant: true,
  dependencyAuditControllerRelevant: false,
  securityToolingRelevant: true,
  webCoverageRelevant: true,
  nodeCoverageRelevant: true,
  pythonCoverageRelevant: true,
});

const MOBILE_SCOPE = Object.freeze({
  ...EMPTY_SCOPE,
  mobileCodeRelevant: true,
  mobileOnly: true,
});

const OUTPUT_KEYS = Object.freeze({
  docsOnly: "docs_only",
  governanceRelevant: "governance_relevant",
  githubActionsRelevant: "github_actions_relevant",
  webCodeRelevant: "web_code_relevant",
  mobileCodeRelevant: "mobile_code_relevant",
  webOnly: "web_only",
  mobileOnly: "mobile_only",
  buildRelevant: "build_relevant",
  dependencyGraphRelevant: "dependency_graph_relevant",
  dependencyAuditRelevant: "dependency_audit_relevant",
  dependencyAuditControllerRelevant: "dependency_audit_controller_relevant",
  securityToolingRelevant: "security_tooling_relevant",
  webCoverageRelevant: "web_coverage_relevant",
  nodeCoverageRelevant: "node_coverage_relevant",
  pythonCoverageRelevant: "python_coverage_relevant",
});

function normalize(value) {
  return String(value ?? "").trim();
}

function isDocumentationFile(file) {
  const normalized = String(file).replaceAll("\\", "/");
  return normalized.startsWith("documentation/") || /\.(md|mdx)$/i.test(normalized);
}

function isPythonCoverageRelevantFile(file) {
  return (
    /^maintenance\/python\/(src|scripts)\/.*\.py$/.test(file) ||
    PYTHON_DEPENDENCY_MANIFESTS.has(file) ||
    file === "scripts/ci/run-python-coverage.mjs" ||
    file === "scripts/ci/detect-scope.mjs"
  );
}

function isZeroSha(value) {
  return /^0+$/.test(normalize(value));
}

function assertSha(value, label) {
  const normalized = normalize(value);
  if (!SHA_PATTERN.test(normalized)) {
    throw new Error(`Invalid ${label}: '${normalized}'`);
  }
  return normalized;
}

function emptySelection(candidateSha, reason) {
  return Object.freeze({
    kind: "empty",
    candidateSha,
    baseSha: null,
    reason,
  });
}

export function resolveCiScopeSelection({
  eventName,
  validationMode = "DEVELOPMENT",
  eventBefore = "",
  eventSha = "",
  prBaseSha = "",
  prHeadSha = "",
} = {}) {
  const event = normalize(eventName);
  const mode = normalize(validationMode).toUpperCase() || "DEVELOPMENT";

  if (event === "workflow_dispatch") {
    const candidateSha = assertSha(eventSha, "workflow_dispatch candidate SHA");
    if (mode === "FULL") {
      return Object.freeze({
        kind: "full",
        candidateSha,
        baseSha: null,
        reason: "workflow_dispatch FULL is independent of the diff",
      });
    }
    if (mode === "MOBILE") {
      return Object.freeze({
        kind: "mobile",
        candidateSha,
        baseSha: null,
        reason: "workflow_dispatch MOBILE selects the mobile validation lane only",
      });
    }
    if (mode === "DEVELOPMENT") {
      return emptySelection(candidateSha, "workflow_dispatch DEVELOPMENT has no base SHA");
    }
    throw new Error(`Unsupported workflow_dispatch validation mode: ${mode}`);
  }

  if (event === "schedule") {
    const candidateSha = assertSha(eventSha, "scheduled candidate SHA");
    return Object.freeze({
      kind: "dependency-audit",
      candidateSha,
      baseSha: null,
      reason: "scheduled dependency advisory audit",
    });
  }

  if (event !== "push" && event !== "pull_request") {
    throw new Error(`Unsupported GitHub event: ${event || "<empty>"}`);
  }

  const candidateSha = assertSha(
    event === "pull_request" ? prHeadSha : eventSha,
    `${event} candidate SHA`,
  );
  const rawBaseSha = event === "pull_request" ? prBaseSha : eventBefore;

  // A branch-creation push and an incomplete/manual event can legitimately
  // have no comparable parent. Do not invent a root commit or pass an empty
  // value to git diff; keep DEVELOPMENT explicitly empty instead.
  if (!normalize(rawBaseSha) || isZeroSha(rawBaseSha)) {
    return emptySelection(candidateSha, `${event} has no base SHA`);
  }

  const baseSha = assertSha(rawBaseSha, `${event} base SHA`);
  return Object.freeze({
    kind: "diff",
    candidateSha,
    baseSha,
    reason: `${event} diff scope`,
  });
}

function gitHasCommit(repositoryRoot, sha, label) {
  try {
    execFileSync(gitExecutable(), ["cat-file", "-e", `${sha}^{commit}`], {
      cwd: repositoryRoot,
      stdio: "ignore",
    });
  } catch {
    throw new Error(`Invalid ${label} commit: '${sha}'`);
  }
}

function getChangedFiles(repositoryRoot, baseSha, candidateSha) {
  return getCandidateDiffFiles({ repositoryRoot, baseRef: baseSha, candidateSha });
}

function deriveChangedScope(repositoryRoot, changedFiles) {
  const files = [...new Set(changedFiles.map((file) => String(file).replaceAll("\\", "/")))];
  let docsOnly = true;
  let governanceRelevant = false;
  let webCodeRelevant = false;
  let mobileCodeRelevant = false;
  let webCoverageRelevant = false;
  let nodeCoverageRelevant = false;
  let pythonCoverageRelevant = false;
  const policyArgs = ["scripts/checks/validation-policy.mjs", "--scope", "changed", "--json"];

  for (const file of files) {
    policyArgs.push("--changed-file", file);
    if (!isDocumentationFile(file)) {
      docsOnly = false;
    }
    if (
      isDocumentationFile(file) ||
      file.startsWith(".github/") ||
      file === "AGENTS.md" ||
      file === "AI_WORKFLOW.md" ||
      file === "GEMINI.md" ||
      file.startsWith(".agents/") ||
      file.startsWith("scripts/checks/")
    ) {
      governanceRelevant = true;
    }
    if (
      (file.startsWith("apps/mobile/") && !/^apps\/mobile\/[^/]+\.md$/.test(file)) ||
      file.startsWith(".github/workflows/") ||
      [".nvmrc", ".node-version", "package.json", "package-lock.json"].includes(file) ||
      file.startsWith("scripts/checks/")
    ) {
      mobileCodeRelevant = true;
    }
    if (
      (file.startsWith("apps/web/") && !isDocumentationFile(file)) ||
      file.startsWith(".github/workflows/") ||
      [".nvmrc", ".node-version", "package.json", "package-lock.json"].includes(file) ||
      file.startsWith("scripts/checks/") ||
      isWebCoverageRelevantFile(file)
    ) {
      webCodeRelevant = true;
    }
    if (isWebRuntimeCoverageRelevantFile(file)) {
      webCoverageRelevant = true;
    }
    if ((file.startsWith("scripts/") || file.startsWith("apps/web/scripts/")) && !file.endsWith(".md") && !file.endsWith(".mdx")) {
      nodeCoverageRelevant = true;
    }
    if (isPythonCoverageRelevantFile(file)) {
      pythonCoverageRelevant = true;
    }
  }

  const policy = JSON.parse(execFileSync(process.execPath, policyArgs, {
    cwd: repositoryRoot,
    encoding: "utf8",
  }));
  return {
    docsOnly,
    governanceRelevant: governanceRelevant || webCodeRelevant,
    githubActionsRelevant: files.some((file) => file.startsWith(".github/workflows/")),
    webCodeRelevant,
    mobileCodeRelevant,
    webOnly: webCodeRelevant && !mobileCodeRelevant,
    mobileOnly: mobileCodeRelevant && !webCodeRelevant,
    buildRelevant: Boolean(policy.buildRelevant),
    dependencyGraphRelevant: Boolean(policy.dependencyGraphRelevant),
    dependencyAuditRelevant: Boolean(policy.dependencyAuditRelevant),
    dependencyAuditControllerRelevant: files.some((file) => [
      "scripts/security/audit-dependencies.mjs",
      "scripts/security/audit-dependencies.test.mjs",
    ].includes(file)),
    securityToolingRelevant: Boolean(policy.securityToolingRelevant),
    webCoverageRelevant,
    nodeCoverageRelevant,
    pythonCoverageRelevant,
  };
}

export function resolveCiScope({
  repositoryRoot = process.cwd(),
  changedFiles = null,
  ...selectionOptions
} = {}) {
  const selection = resolveCiScopeSelection(selectionOptions);
  if (selection.kind === "full") {
    return Object.freeze({ selection, scope: FULL_SCOPE });
  }
  if (selection.kind === "mobile") {
    return Object.freeze({ selection, scope: MOBILE_SCOPE });
  }
  if (selection.kind === "empty") {
    return Object.freeze({ selection, scope: EMPTY_SCOPE });
  }
  if (selection.kind === "dependency-audit") {
    return Object.freeze({ selection, scope: Object.freeze({ ...EMPTY_SCOPE, dependencyAuditRelevant: true }) });
  }

  gitHasCommit(repositoryRoot, selection.baseSha, "base");
  gitHasCommit(repositoryRoot, selection.candidateSha, "candidate");
  const files = changedFiles ?? getChangedFiles(repositoryRoot, selection.baseSha, selection.candidateSha);
  return Object.freeze({
    selection,
    scope: Object.freeze(deriveChangedScope(repositoryRoot, files)),
  });
}

export function serializeCiScopeOutputs(scope) {
  return Object.entries(OUTPUT_KEYS)
    .map(([key, outputKey]) => `${outputKey}=${scope[key] ?? false}`)
    .join("\n") + "\n";
}

function writeOutputs(scope) {
  const output = serializeCiScopeOutputs(scope);
  const outputPath = normalize(process.env.GITHUB_OUTPUT);
  if (outputPath) {
    fs.appendFileSync(outputPath, output, "utf8");
  }
  process.stdout.write(output);
}

if (process.argv[1] && process.argv[1].endsWith("detect-scope.mjs")) {
  try {
    const result = resolveCiScope({
      eventName: process.env.EVENT_NAME,
      validationMode: process.env.VALIDATION_MODE,
      eventBefore: process.env.EVENT_BEFORE,
      eventSha: process.env.EVENT_SHA,
      prBaseSha: process.env.PR_BASE_SHA,
      prHeadSha: process.env.PR_HEAD_SHA,
    });
    gitHasCommit(process.cwd(), result.selection.candidateSha, "candidate");
    process.stdout.write(`Scope selection: ${result.selection.reason}\n`);
    writeOutputs(result.scope);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
