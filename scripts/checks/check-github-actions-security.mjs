#!/usr/bin/env node

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { createRepositoryView, parseRepositoryRef } from "./repository-view.mjs";
import { resolveCandidateSha, resolveCandidateShaFromRef, writeQualityEvidence } from "./quality-evidence.mjs";

const ACTION_SHA_PATTERN = /^[\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@[0-9a-f]{40}$/i;
const FORBIDDEN_SECRET_NAMES = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "CLERK_SECRET_KEY",
  "STRIPE_SECRET_KEY",
  "RESEND_API_KEY",
];

export function auditWorkflowContent(content, filePath = "workflow") {
  const issues = [];

  try {
    yaml.load(content);
  } catch (error) {
    const line = error?.mark?.line === undefined ? "" : `:${error.mark.line + 1}`;
    const reason = error instanceof Error ? error.reason ?? error.message : "invalid YAML";
    issues.push(`${filePath}${line}: invalid YAML: ${reason}`);
  }

  const hasPullRequestTrigger = content.split(/\r?\n/).some((line) => line.trimStart().startsWith("pull_request:"));
  const usesSecrets = /\$\{\{\s*secrets\./.test(content);
  const hasFailClosedForkGuard = /github\.event\.pull_request\.head\.repo\.full_name\s*!=\s*github\.repository/.test(content)
    && /exit\s+1/.test(content);
  if (hasPullRequestTrigger && usesSecrets && !hasFailClosedForkGuard) {
    issues.push(`${filePath}: workflows triggered by pull_request and using secrets must fail closed for external repositories before secret-bearing steps.`);
  }

  if (!content.split(/\r?\n/).some((line) => line.startsWith("permissions:"))) {
    issues.push(`${filePath}: workflow must declare explicit top-level permissions (use permissions: {} and grant only job-scoped rights).`);
  }

  if (content.split(/\r?\n/).some((line) => line.trimStart().startsWith("pull_request_target:"))) {
    issues.push(`${filePath}: pull_request_target is forbidden for repository workflows.`);
  }

  if (content.split(/\r?\n/).some((line) => ["permissions: write-all", "permissions: read-all"].includes(line.trim()))) {
    issues.push(`${filePath}: broad workflow permissions are forbidden.`);
  }

  for (const secretName of FORBIDDEN_SECRET_NAMES) {
    if (content.includes(secretName)) {
      issues.push(`${filePath}: server secret name must not be referenced by a workflow: ${secretName}`);
    }
  }

  if (filePath.endsWith("e2e-supabase.yml") || filePath.endsWith("e2e-supabase.yaml")) {
    if (content.split(/\r?\n/).some((line) => line.includes("path: artifacts/playwright"))) {
      issues.push(`${filePath}: raw Playwright artifacts must never be uploaded publicly.`);
    }
    if (!content.includes("scripts/checks/stage-public-e2e-artifact.mjs")) {
      issues.push(`${filePath}: public E2E evidence must be built by the safe staging script.`);
    }
    if (!content.includes("scripts/checks/check-public-e2e-artifact.mjs")) {
      issues.push(`${filePath}: public E2E evidence must pass its dedicated guard.`);
    }
    if (!content.split(/\r?\n/).some((line) => line.includes("path: artifacts/ci/public-evidence/"))) {
      issues.push(`${filePath}: only a run-scoped artifacts/ci/public-evidence destination may be uploaded.`);
    }
  }

  for (const [index, line] of content.split(/\r?\n/).entries()) {
    const usesIndex = line.indexOf("uses:");
    if (usesIndex < 0) continue;
    const actionReference = line.slice(usesIndex + "uses:".length).split("#", 1)[0].trim();
    if (actionReference.startsWith("./") || actionReference.startsWith("docker://")) continue;
    if (!ACTION_SHA_PATTERN.test(actionReference)) {
      issues.push(`${filePath}:${index + 1}: action must be pinned to a full commit SHA: ${actionReference}`);
    }

    if (actionReference.startsWith("actions/checkout@")) {
      const checkoutBlock = content
        .split(/\r?\n/)
        .slice(index, index + 12)
        .join("\n");
      if (!checkoutBlock.split(/\r?\n/).some((checkoutLine) => checkoutLine.trim() === "persist-credentials: false")) {
        issues.push(`${filePath}:${index + 1}: read-only checkout must set persist-credentials: false`);
      }
    }
  }

  return issues;
}

export function auditWorkflowDirectory(workflowDirectory, { view = null } = {}) {
  const workflowFiles = view
    ? view.listFiles(".github/workflows")
      .filter((filePath) => filePath.endsWith(".yml") || filePath.endsWith(".yaml"))
      .map((filePath) => filePath.slice(".github/workflows/".length))
      .sort((left, right) => left.localeCompare(right, "en"))
    : readdirSync(workflowDirectory)
      .filter((fileName) => fileName.endsWith(".yml") || fileName.endsWith(".yaml"))
      .sort((left, right) => left.localeCompare(right, "en"));

  return workflowFiles.flatMap((fileName) => {
    const relativePath = `.github/workflows/${fileName}`;
    const filePath = view ? relativePath : join(workflowDirectory, fileName);
    const content = view ? view.readText(relativePath) : readFileSync(filePath, "utf8");
    return auditWorkflowContent(content, filePath);
  });
}

function main() {
  const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
  const workflowDirectory = join(repositoryRoot, ".github", "workflows");
  const ref = parseRepositoryRef();
  const view = createRepositoryView({ root: repositoryRoot, ref });
  const issues = auditWorkflowDirectory(workflowDirectory, { view });
  const workflowCount = view.listFiles(".github/workflows").filter((fileName) => fileName.endsWith(".yml") || fileName.endsWith(".yaml")).length;
  const candidateRef = ref ?? process.env.CANDIDATE_SHA ?? "HEAD";
  let evidenceError = null;
  try {
    writeQualityEvidence({
      repositoryRoot,
      evidenceRoot: "artifacts/ci/security-evidence",
      fileKey: "github-actions-security",
      gate: "github-actions-security",
      candidateSha: ref ? resolveCandidateShaFromRef(repositoryRoot, ref) : resolveCandidateSha(repositoryRoot),
      candidateRef,
      status: issues.length > 0 ? "FAIL" : "PASS",
      findings: issues.length,
      metrics: { workflowCount, issueCount: issues.length },
    });
  } catch (error) {
    evidenceError = error;
    console.error(`[github-actions-security] evidence unavailable: ${error instanceof Error ? error.constructor.name : "Error"}`);
  }

  if (issues.length > 0) {
    console.error(`[github-actions-security] ${issues.length} issue(s) found:`);
    for (const issue of issues) console.error(`- ${issue}`);
    process.exitCode = evidenceError ? 2 : 1;
    return;
  }

  if (evidenceError) {
    process.exitCode = 2;
    return;
  }
  console.log(`[github-actions-security] OK: ${workflowCount} workflow file(s) audited${ref ? ` for ref ${ref}` : ""}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
