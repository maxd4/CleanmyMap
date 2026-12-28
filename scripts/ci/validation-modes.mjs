#!/usr/bin/env node

import process from "node:process";
import { resolveMigrationContracts, resolveAssociatedWebTestFiles } from "./validation-resolution.mjs";
import {
  isLockfileRelevantFile, isRegressionRelevantFile, normalizePath, isSecurityRelevantFile,
} from "./validation-mode-file-policy.mjs";
import {
  addInitialChecks, addFullModeChecks, normalizePlanInput, classifyChangedFiles, createFullDomains,
  VALIDATION_MODE_BUDGETS, addCheck, addTargetedVitest, npmCommand,
} from "./validation-mode-foundation.mjs";
import { addDevelopmentModeChecks } from "./validation-mode-development.mjs";
export { isSecurityRelevantFile };
export { VALIDATION_MODE_BUDGETS };

function addDeployCheck(checks, check) {
  addCheck(checks, {
    critical: true,
    ...check,
  });
}

function addDeployMigrationChecks({ checks, files, domains }) {
  if (domains.supabaseRelevant) {
    addDeployCheck(checks, {
      id: "supabase-migration-tree",
      label: "Arbre des migrations Supabase",
      estimatedSeconds: 5,
      command: npmCommand("audit:supabase-migration-trees"),
    });
  }
  if (!domains.migrationRelevant) return;
  addDeployCheck(checks, {
    id: "supabase-migration-preflight",
    label: "Compatibilité des migrations Supabase",
    estimatedSeconds: 30,
    command: npmCommand("supabase:migration:preflight", ["--", "--dry-run"]),
  });
  if (domains.bootstrapUnverifiedProductionReference) return;
  const contracts = resolveMigrationContracts(files);
  const migrationVitestTests = contracts.flatMap((entry) => entry.vitestTests);
  for (const contract of contracts.flatMap((entry) => entry.scriptTests)) {
    const contractName = contract.split("/").at(-1).replace(/\.test\.mjs$/, "");
    addDeployCheck(checks, {
      id: contractName,
      label: `Contrat migration ${contractName}`,
      estimatedSeconds: 10,
      command: { executable: "node", args: ["--test", contract] },
      contractTest: contract,
    });
  }
  addTargetedVitest(checks, migrationVitestTests, 30, "Vitest Web ciblé");
}

function addDeployModeChecks({ checks, files, domains }) {
  if (!domains.webRelevant) return;
  addDeployCheck(checks, {
    id: "path-integrity",
    label: "Intégrité cross-platform des chemins",
    estimatedSeconds: 2,
    command: npmCommand("check:path-integrity"),
  });
  addDeployCheck(checks, {
    id: "security-secrets",
    label: "Contrôle des secrets",
    estimatedSeconds: 8,
    command: npmCommand("security:secrets"),
  });
  addDeployCheck(checks, {
    id: "build",
    label: "Build Web de production",
    estimatedSeconds: 240,
    command: npmCommand("build", ["-w", "apps/web"]),
  });
  addDeployCheck(checks, {
    id: "vercel-deploy-preflight",
    label: "Compatibilité du projet Vercel",
    estimatedSeconds: 25,
    command: { executable: process.execPath, args: ["scripts/ci/vercel-deploy-preflight.mjs"] },
  });
  if (domains.dependencyGraphChanged) {
    addDeployCheck(checks, {
      id: "dependency-audit",
      label: "Audit des dépendances npm",
      estimatedSeconds: 30,
      command: npmCommand("security:dependencies"),
    });
    addDeployCheck(checks, {
      id: "lockfile-policy",
      label: "Compatibilité du lockfile",
      estimatedSeconds: 10,
      command: npmCommand("check:lockfile-policy"),
    });
  }
  if (!domains.validateWebInventory && !domains.bootstrapUnverifiedProductionReference) {
    const behaviorTests = resolveAssociatedWebTestFiles(files);
    addTargetedVitest(checks, behaviorTests, 30, "Vitest Web ciblé");
  }
  if (files.some(isSecurityRelevantFile)) {
    addDeployCheck(checks, {
      id: "deploy-web-security",
      label: "Tests de sécurité Web",
      estimatedSeconds: 90,
      command: npmCommand("test:security", ["-w", "apps/web"]),
    });
  }
  if (files.some(isRegressionRelevantFile)) {
    addDeployCheck(checks, {
      id: "deploy-regression",
      label: "Garde-fous comportementaux Web",
      estimatedSeconds: 90,
      command: npmCommand("test:regression-gates", ["-w", "apps/web"]),
    });
  }
  addDeployMigrationChecks({ checks, files, domains });
}

function finalizeModeValidationPlan({ normalizedMode, normalizedScope, files, domains, checks, deduplicated }) {
  const budgetSeconds = VALIDATION_MODE_BUDGETS[normalizedMode];
  const plannedSeconds = checks.reduce((total, check) => total + check.estimatedSeconds, 0);
  const publicDomains = Object.fromEntries(
    Object.entries(domains).filter(([key]) => ![
      "architectureImportRelevant",
      "dependencyGraphChanged",
      "publicationReferenceSha",
      "publicationProofPath",
      "e2eRelevant",
      "candidateTreeSha",
      "allowDirtyCandidate",
      "bootstrapUnverifiedProductionReference",
      "validateWebInventory",
    ].includes(key)),
  );
  return Object.freeze({
    mode: normalizedMode,
    candidateScope: normalizedScope,
    changedFiles: files,
    domains: Object.freeze(publicDomains),
    budgetSeconds,
    plannedSeconds,
    checks: Object.freeze(checks),
    deduplicated: Object.freeze(deduplicated),
  });
}

export function createModeValidationPlan({
  mode = "DEVELOPMENT",
  candidateScope = "WORKTREE",
  changedFiles = [],
  candidateSha = "",
  baseRef = "origin/main",
  publicationReference = null,
  dependencyGraphChanged,
  publicationProofPath = "",
  candidateTreeSha = "",
  allowDirtyCandidate = false,
  bootstrapUnverifiedProduction = false,
  validateWebInventory = false,
  deploymentUrl = "",
  deploymentId = "",
} = {}) {
  const input = normalizePlanInput({ mode, candidateScope, changedFiles });
  const domains = {
    ...classifyChangedFiles(input.files),
    dependencyGraphChanged: dependencyGraphChanged ?? input.files.some(isLockfileRelevantFile),
    publicationReferenceSha: publicationReference?.sha ?? "",
    publicationProofPath,
    candidateTreeSha,
    allowDirtyCandidate,
    bootstrapUnverifiedProductionReference: bootstrapUnverifiedProduction,
    validateWebInventory,
  };
  if (input.normalizedMode === "DEPLOY" && (bootstrapUnverifiedProduction || validateWebInventory)) {
    Object.assign(domains, {
      webRelevant: true,
      webRuntimeRelevant: true,
      webSourceRelevant: true,
      buildRelevant: true,
      securityRelevant: true,
      regressionRelevant: true,
      supabaseRelevant: true,
      migrationRelevant: true,
      mobileRelevant: false,
      pythonRelevant: false,
      e2eRelevant: false,
      deploySmokeRelevant: false,
      scriptsRelevant: false,
      architectureImportRelevant: false,
    });
  }
  const checks = [];
  const deduplicated = [];
  if (input.normalizedMode !== "DEPLOY") {
    addInitialChecks({ checks, normalizedScope: input.normalizedScope });
  }

  if (input.normalizedMode === "FULL") {
    addFullModeChecks({ checks, deduplicated, normalizedScope: input.normalizedScope, baseRef, candidateSha });
    return finalizeModeValidationPlan({
      ...input,
      domains: createFullDomains(domains),
      checks,
      deduplicated,
    });
  }

  if (input.normalizedMode === "DEPLOY") {
    addDeployModeChecks({
      checks,
      files: input.files,
      domains,
    });
    if (deploymentUrl) {
      if (deploymentId) addDeployCheck(checks, {
        id: "vercel-deployment-provenance",
        label: "Provenance du deployment candidat Vercel",
        estimatedSeconds: 10,
        command: {
          executable: process.execPath,
          args: ["scripts/ci/check-vercel-candidate-deployment.mjs", `--sha=${candidateSha}`, `--deployment-id=${deploymentId}`, "--target=production"],
        },
      });
      addDeployCheck(checks, {
        id: "deploy-smoke",
        label: "Smoke du déploiement candidat",
        estimatedSeconds: 45,
        command: { executable: process.execPath, args: ["scripts/ci/run-deploy-smoke.mjs", `--url=${deploymentUrl}`] },
      });
    }
    return finalizeModeValidationPlan({
      ...input,
      domains,
      checks,
      deduplicated,
    });
  }

  addDevelopmentModeChecks({
    checks,
    deduplicated,
    files: input.files,
    normalizedScope: input.normalizedScope,
    migrationContracts: resolveMigrationContracts(input.files),
    ...domains,
  });
  return finalizeModeValidationPlan({
    ...input,
    domains,
    checks,
    deduplicated,
  });
}

export function getBudgetDecision({
  elapsedSeconds,
  estimatedSeconds,
  budgetSeconds,
} = {}) {
  if (budgetSeconds === null) {
    return Object.freeze({ decision: "execute", status: "READY", remainingSeconds: Infinity });
  }
  const remainingSeconds = Number(budgetSeconds) - Number(elapsedSeconds);
  if (remainingSeconds <= 0 || Number(estimatedSeconds) > remainingSeconds) {
    return Object.freeze({ decision: "skip", status: "NOT_RUN_TIME_BUDGET", remainingSeconds });
  }
  return Object.freeze({ decision: "execute", status: "READY", remainingSeconds });
}

export function classifyValidationFailure({
  candidateChangedFiles = [],
  failureFiles = [],
  preexistingProof,
} = {}) {
  const candidate = new Set(candidateChangedFiles.map(normalizePath));
  const foreignOnly = failureFiles.length > 0 && failureFiles.every((file) => !candidate.has(normalizePath(file)));
  const proofPresent = preexistingProof?.verified === true
    && ["baseline", "reproduction", "canonical"].includes(preexistingProof.kind)
    && typeof preexistingProof.source === "string"
    && preexistingProof.candidateLinked !== true;
  return foreignOnly && proofPresent ? "PREEXISTING_PARALLEL_FAILURE" : "FAIL";
}
