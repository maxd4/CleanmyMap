#!/usr/bin/env node

import {
  getVitestFiles,
  isDependencyAuditRelevantFile,
  isDependencyGraphRelevantFile,
  isBuildRelevantFile,
  isWebRelevantFile,
} from "../checks/validation-policy.mjs";
import {
  resolveAssociatedMobileTestFiles,
  resolveAssociatedPythonTestFiles,
  resolveAssociatedWebTestFiles,
  resolveAssociatedScriptTestFiles,
  resolveMigrationContracts,
} from "./validation-resolution.mjs";
import fs from "node:fs";

export const VALIDATION_MODE_BUDGETS = Object.freeze({
  FAST: 360,
  DEPLOY: 900,
  FULL: null,
});

const SECURITY_GROUP_FILES = new Set(getVitestFiles({ groups: ["security"] }));
const REGRESSION_GROUP_FILES = new Set(getVitestFiles({ groups: ["regression"] }));

function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function isDocumentationFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("documentation/") || /\.(md|mdx)$/.test(normalized);
}

function isPagesSiteFile(file) {
  return normalizePath(file).startsWith("documentation/pages_site/");
}

function isTypeScriptFile(file) {
  return /\.(ts|tsx)$/.test(normalizePath(file));
}

function isWebSourceFile(file) {
  return normalizePath(file).startsWith("apps/web/src/");
}

function isMobileRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/mobile/") && !isDocumentationFile(normalized);
}

function isMotionRelevantFile(file) {
  const normalized = normalizePath(file);
  return (
    normalized === "apps/web/src/styles/base.css" ||
    normalized.startsWith("apps/web/src/styles/motion") ||
    normalized.startsWith("apps/web/src/styles/display-modes") ||
    normalized.startsWith("apps/web/src/lib/animations/") ||
    normalized.startsWith("apps/web/src/components/accueil/") ||
    normalized.startsWith("apps/web/src/components/dashboard/") ||
    normalized === "apps/web/src/app/(app)/dashboard/page.tsx" ||
    normalized === "e2e/homepage-reveal.spec.ts" ||
    normalized === "playwright.config.ts"
  );
}

function isScriptRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("scripts/") && !isDocumentationFile(normalized);
}

function isPythonRelevantFile(file) {
  return /^maintenance\/python\/(src|scripts|tests)\/.*\.py$/.test(normalizePath(file));
}

function isSupabaseRelevantFile(file) {
  return normalizePath(file).startsWith("apps/web/supabase/");
}

function isMigrationRelevantFile(file) {
  return normalizePath(file).startsWith("apps/web/supabase/migrations/");
}

export function isSecurityRelevantFile(file) {
  const normalized = normalizePath(file);
  return (
    normalized.startsWith("apps/web/src/app/api/") ||
    normalized.startsWith("apps/web/src/lib/auth") ||
    normalized.startsWith("apps/web/src/lib/security/") ||
    normalized.startsWith("apps/web/src/lib/supabase/") ||
    normalized.startsWith("apps/web/src/lib/actions/") ||
    normalized.startsWith("apps/web/src/lib/validation/") ||
    normalized.includes("/permissions") ||
    normalized.startsWith("apps/web/supabase/") ||
    normalized.startsWith("scripts/checks/secret-")
  );
}

function isSemgrepRelevantFile(file) {
  const normalized = normalizePath(file);
  return isSecurityRelevantFile(normalized)
    || (/^apps\/mobile\/.*\.(ts|tsx|js|jsx)$/.test(normalized) && /security|auth|permission|credential|crypto|keychain/i.test(normalized))
    || isSemgrepToolingFile(normalized);
}

function isSemgrepToolingFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("scripts/security/semgrep/")
    || [
      "scripts/security/run-semgrep-fixtures.mjs",
      "scripts/checks/check-semgrep-architecture.mjs",
      "scripts/security/semgrep/run-semgrep.mjs",
      "scripts/security/semgrep/run-semgrep.test.mjs",
    ].includes(normalized);
}

function isArchitectureImportRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/web/src/")
    || normalized.startsWith("apps/mobile/")
    || normalized === "apps/web/eslint.config.mjs"
    || normalized === "scripts/checks/architecture-import-boundary-baseline.json"
    || normalized === "scripts/checks/check-architecture-import-boundary.mjs"
    || normalized === "scripts/checks/architecture-import-boundary.test.mjs"
    || normalized === "scripts/reports/generate-architecture-import-graph.mjs";
}

function isRegressionRelevantFile(file) {
  const normalized = normalizePath(file);
  return (
    normalized.startsWith("apps/web/src/proxy") ||
    normalized.includes("navigation") ||
    normalized.includes("sections-registry") ||
    normalized.includes("vercel") ||
    normalized.includes("actions/contracts/")
  );
}

function isLockfileRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized === "package-lock.json" || normalized.endsWith("/package-lock.json");
}

function isDeploySmokeRelevantFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/web/src/app/api/")
    || normalized === "apps/web/vercel.json"
    || normalized === "apps/web/scripts/smoke-tests.mjs";
}

function isE2eRelevantFile(file) {
  return normalizePath(file).startsWith("e2e/");
}

function isWebRuntimeRelevantFile(file) {
  const normalized = normalizePath(file);
  return isWebRelevantFile(normalized) && !normalized.startsWith("apps/web/supabase/");
}

function npmCommand(script, args = []) {
  return {
    executable: "npm",
    args: ["run", script, ...args],
  };
}

const CHECK_POLICIES = Object.freeze({
  "test:coverage": { category: "Web", resources: ["web-coverage"], parallelizable: false },
  "quality:coverage": { category: "Quality", dependencies: ["test:coverage"], resources: ["web-coverage"], parallelizable: false },
  typecheck: { category: "Web", resources: ["web-runtime"], parallelizable: false },
  lint: { category: "Web", resources: ["web-lint"], parallelizable: true },
  build: { category: "Build", resources: ["web-runtime"], parallelizable: false },
  "test:e2e": { category: "E2E", resources: ["web-runtime"], parallelizable: false },
  "quality:mutation": { category: "Quality", resources: ["web-runtime", "web-coverage"], parallelizable: false },
  "quality:top-heavy": { category: "Quality", resources: ["quality-ratchets"], parallelizable: false },
  "quality:complexity": { category: "Quality", resources: ["quality-ratchets"], parallelizable: false },
  "quality:dead-code": { category: "Quality", resources: ["quality-ratchets"], parallelizable: false },
  "quality:duplication": { category: "Quality", resources: ["quality-ratchets"], parallelizable: false },
  "quality:cycles": { category: "Quality", resources: ["gitnexus"], parallelizable: false },
  "mobile:typecheck": { category: "Mobile", resources: ["mobile-runtime"], parallelizable: false },
  "mobile:test": { category: "Mobile", resources: ["mobile-runtime"], parallelizable: false },
  "mobile:security": { category: "Security", resources: ["mobile-runtime"], parallelizable: false },
  "mobile:lint": { category: "Mobile", resources: ["mobile-runtime"], parallelizable: false },
  "quality:mobile-coverage": { category: "Quality", dependencies: ["mobile:test"], resources: ["mobile-runtime"], parallelizable: false },
  "audit:vercel-ci": { category: "External", resources: ["external-vercel"], parallelizable: false },
  "vercel-deploy-preflight": { category: "External", resources: ["external-vercel"], parallelizable: false },
  "github-security-full": { category: "External", resources: ["external-github"], parallelizable: false },
  "supabase-full": { category: "External", resources: ["external-supabase"], parallelizable: false },
  "deploy-candidate": { category: "Governance", resources: ["deploy-candidate"], parallelizable: false },
  "deploy-web-security": { category: "Security", resources: ["web-runtime"], parallelizable: false },
  "deploy-regression": { category: "Security", resources: ["web-runtime"], parallelizable: false },
  "deploy-smoke": { category: "External", resources: ["external-web"], parallelizable: false },
  "python-tests": { category: "Python", resources: ["python-runtime"], parallelizable: false },
  "test:scripts": { category: "Governance", resources: ["script-tests"], parallelizable: false },
  "scripts-tests-targeted": { category: "Governance", resources: ["script-tests"], parallelizable: false },
  "semgrep-architecture": { category: "Security", resources: ["semgrep"], parallelizable: false },
});

function inferCheckCategory(id) {
  if (id.startsWith("mobile:")) return "Mobile";
  if (id.startsWith("quality:") || id.includes("coverage")) return "Quality";
  if (id.startsWith("test:") || id.includes("security")) return "Security";
  if (id.includes("e2e")) return "E2E";
  if (id.includes("vercel") || id.includes("github") || id.includes("supabase")) return "External";
  if (id === "typecheck" || id === "lint" || id === "vitest-full") return "Web";
  if (id === "build") return "Build";
  if (id.includes("python")) return "Python";
  return "Governance";
}

function decorateCheck(check) {
  const policy = CHECK_POLICIES[check.id] ?? {};
  return {
    ...check,
    category: check.category ?? policy.category ?? inferCheckCategory(check.id),
    dependencies: Object.freeze([...(check.dependencies ?? policy.dependencies ?? [])]),
    resources: Object.freeze([...(check.resources ?? policy.resources ?? [])]),
    parallelizable: check.parallelizable ?? policy.parallelizable ?? true,
  };
}

function addCheck(checks, check) {
  if (checks.some((entry) => entry.id === check.id)) return;
  checks.push(Object.freeze(decorateCheck(check)));
}

function addTargetedVitest(checks, files, estimatedSeconds = 30) {
  const uniqueFiles = [...new Set(files.map(normalizePath))];
  if (uniqueFiles.length === 0) return;
  addCheck(checks, {
    id: "vitest-targeted",
    label: "Vitest ciblé",
    estimatedSeconds,
    critical: true,
    command: npmCommand("test", ["-w", "apps/web", "--", ...uniqueFiles]),
    testFiles: uniqueFiles,
  });
}

function addFullCheck(checks, check) {
  addCheck(checks, {
    estimatedSeconds: 30,
    critical: true,
    ...check,
  });
}

function addFullPlanChecks(checks, { baseRef = "origin/main", candidateSha = "" } = {}) {
  const commands = [
    ["root-file-hygiene", "Hygiène des fichiers racine", npmCommand("check:root-files"), 5],
    ["file-naming", "Convention de nommage des fichiers", npmCommand("check:file-naming"), 2],
    ["environment-contract", "Contrat d'environnement", npmCommand("check:env-contract"), 5],
    ["documentation-governance", "Gouvernance documentaire", npmCommand("check:doc-governance"), 10],
    ["stack-documentation-drift", "Dérive stack/documentation", npmCommand("check:stack-doc-drift"), 5],
    ["github-actions-security", "Sécurité GitHub Actions", npmCommand("check:github-actions"), 5],
    ["lockfile-policy", "Politique lockfile", npmCommand("check:lockfile-policy"), 5],
    ["semgrep-architecture", "Garde-fou architectural Semgrep", npmCommand("check:semgrep"), 45],
    ["security-deception", "Contrat de déception sécurité", npmCommand("check:security-deception"), 5],
    ["typecheck", "Typecheck web", npmCommand("typecheck"), 35],
    ["lint", "ESLint web", npmCommand("lint"), 45],
    ["test:coverage", "Vitest Web complet + couverture globale", npmCommand("test:coverage", ["--", `--base-ref=${baseRef}`]), 240],
    ["quality:coverage", "Ratchet couverture Web", npmCommand("quality:coverage", ["--", `--base-ref=${baseRef}`, ...(candidateSha ? [`--current-ref=${candidateSha}`] : [])]), 45],
    ["test:scripts", "Tests déterministes des scripts", npmCommand("test:scripts"), 60],
    ["python-tests", "Tests Python complets", { executable: process.execPath, args: ["scripts/ci/run-python-tests.mjs"] }, 60],
    ["quality:top-heavy", "Qualité des fichiers lourds", npmCommand("quality:top-heavy"), 10],
    ["quality:complexity", "Ratchet complexité/longueur complet", npmCommand("quality:complexity"), 120],
    ["quality:dead-code", "Ratchet dead-code Knip", npmCommand("quality:dead-code"), 60],
    ["quality:duplication", "Ratchet duplication jscpd", npmCommand("quality:duplication"), 60],
    ["quality:cycles", "Ratchet cycles GitNexus", npmCommand("quality:cycles"), 60],
    ["architecture-import-boundary", "Graphe et frontières d'import", npmCommand("check:architecture-import-boundary"), 15],
    ["quality:mutation", "Mutation testing", npmCommand("quality:mutation"), 180],
    ["mobile:typecheck", "Typecheck mobile", npmCommand("mobile:typecheck"), 30],
    ["mobile:test", "Vitest mobile complet + couverture", npmCommand("mobile:coverage"), 60],
    ["mobile:security", "Tests de sécurité mobile", npmCommand("mobile:security"), 30],
    ["mobile:lint", "ESLint mobile", npmCommand("mobile:lint"), 30],
    [
      "quality:mobile-coverage",
      "Ratchet couverture mobile (preuve réutilisée)",
      { executable: process.execPath, args: ["scripts/checks/check-coverage.mjs", "--scope=mobile", "--from-existing-summary"] },
      5,
    ],
    ["audit:vercel-ci", "Audit Vercel CI", npmCommand("audit:vercel:ci"), 15],
    ["vercel-deploy-preflight", "Préflight Vercel", npmCommand("vercel:deploy:preflight"), 15],
    ["build", "Build production", npmCommand("build"), 180],
    ["test:e2e", "Campagne E2E locale", npmCommand("test:e2e"), 240],
    ["github-security-full", "Alertes et état GitHub", { executable: "node", args: ["scripts/ci/audit-github-release.mjs"] }, 30],
    ["supabase-full", "Audit Supabase distant", { executable: "node", args: ["scripts/ci/audit-supabase-release.mjs"] }, 60],
  ];

  for (const [id, label, command, estimatedSeconds] of commands) {
    addFullCheck(checks, { id, label, command, estimatedSeconds });
  }
}

function normalizePlanInput({ mode, candidateScope, changedFiles }) {
  const normalizedMode = String(mode).toUpperCase();
  const normalizedScope = String(candidateScope).toUpperCase();
  if (!(normalizedMode in VALIDATION_MODE_BUDGETS)) {
    throw new Error(`Unsupported validation mode: ${mode}`);
  }
  if (!["WORKTREE", "STAGED", "DYNAMIC_CANDIDATE"].includes(normalizedScope)) {
    throw new Error(`Unsupported candidate scope: ${candidateScope}`);
  }
  return {
    normalizedMode,
    normalizedScope,
    files: [...new Set(changedFiles.map(normalizePath))],
  };
}

function classifyChangedFiles(files) {
  const docsRelevant = files.some(isDocumentationFile);
  const webRuntimeRelevant = files.some(isWebRuntimeRelevantFile);
  const scriptsRelevant = files.some(isScriptRelevantFile);
  const mobileRelevant = files.some(isMobileRelevantFile);
  const lockfileRelevant = files.some(isLockfileRelevantFile);
  return {
    docsRelevant,
    pagesSiteRelevant: files.some(isPagesSiteFile),
    webRelevant: files.some(isWebRelevantFile),
    webRuntimeRelevant,
    webSourceRelevant: files.some(isWebSourceFile),
    motionRelevant: files.some(isMotionRelevantFile),
    buildRelevant: files.some(isBuildRelevantFile),
    scriptsRelevant,
    pythonRelevant: files.some(isPythonRelevantFile),
    supabaseRelevant: files.some(isSupabaseRelevantFile),
    migrationRelevant: files.some(isMigrationRelevantFile),
    securityRelevant: files.some(isSecurityRelevantFile),
    semgrepRelevant: files.some(isSemgrepRelevantFile),
    regressionRelevant: files.some(isRegressionRelevantFile),
    githubRelevant: files.some((file) => file.startsWith(".github/")),
    mobileRelevant,
    lockfileRelevant: files.some(isLockfileRelevantFile),
    dependencyGraphRelevant: files.some(isDependencyGraphRelevantFile),
    architectureImportRelevant: files.some(isArchitectureImportRelevantFile),
    deadCodeRelevant: webRuntimeRelevant
      || scriptsRelevant
      || mobileRelevant
      || lockfileRelevant
      || files.includes("package.json")
      || files.includes("scripts/knip.json"),
    deploySmokeRelevant: files.some(isDeploySmokeRelevantFile),
    e2eRelevant: files.some(isE2eRelevantFile),
  };
}

function createFullDomains(domains) {
  return {
    ...domains,
    webRelevant: true,
    webRuntimeRelevant: true,
    webSourceRelevant: true,
    motionRelevant: true,
    buildRelevant: true,
    scriptsRelevant: true,
    pythonRelevant: true,
    supabaseRelevant: true,
    migrationRelevant: true,
    securityRelevant: true,
    semgrepRelevant: true,
    regressionRelevant: true,
    githubRelevant: true,
    mobileRelevant: true,
    lockfileRelevant: true,
    dependencyGraphRelevant: true,
    deadCodeRelevant: true,
  };
}

function addInitialChecks({ checks, normalizedScope }) {
  addCheck(checks, {
    id: "diff-check",
    label: "Git diff --check",
    estimatedSeconds: 1,
    critical: true,
    command: {
      executable: "git",
      args: normalizedScope === "STAGED" ? ["diff", "--cached", "--check"] : ["diff", "--check"],
    },
    candidateScope: normalizedScope,
  });
  addCheck(checks, {
    id: "file-naming",
    label: "Convention de nommage des fichiers",
    estimatedSeconds: 2,
    critical: true,
    command: npmCommand("check:file-naming"),
  });
  addCheck(checks, {
    id: "path-integrity",
    label: "Intégrité cross-platform des chemins",
    estimatedSeconds: 1,
    critical: true,
    command: npmCommand("check:path-integrity"),
  });
}

function addFullModeChecks({ checks, deduplicated, normalizedScope, baseRef, candidateSha }) {
  if (normalizedScope === "WORKTREE") {
    addCheck(checks, {
      id: "diff-check-staged",
      label: "Git diff --cached --check",
      estimatedSeconds: 1,
      critical: true,
      command: { executable: "git", args: ["diff", "--cached", "--check"] },
      candidateScope: "STAGED",
    });
  }
  addFullCheck(checks, {
    id: "security-secrets",
    label: "Audit des secrets",
    estimatedSeconds: 5,
    command: npmCommand("security:secrets"),
  });
  addFullPlanChecks(checks, { baseRef, candidateSha });
  deduplicated.push(
    { id: "test:security", status: "ALREADY_PROVEN", reason: "couvert par test:coverage + FULL_SUITE_INCLUDE_GLOBS" },
    { id: "test:regression-gates", status: "ALREADY_PROVEN", reason: "couvert par test:coverage + FULL_SUITE_INCLUDE_GLOBS" },
  );
}

function addFastFoundationalChecks({ checks, normalizedScope, semgrepRelevant, files }) {
  if (semgrepRelevant) {
    const riskFiles = files.filter((file) => isSemgrepRelevantFile(file) && !isSemgrepToolingFile(file));
    const toolingChanged = files.some(isSemgrepToolingFile);
    if (riskFiles.length > 0) {
      addCheck(checks, {
        id: "semgrep-architecture-targeted",
        label: "Semgrep ciblé sur les fichiers à risque",
        estimatedSeconds: 15,
        critical: true,
        command: {
          executable: "node",
          args: ["scripts/checks/check-semgrep-architecture.mjs", ...riskFiles.flatMap((file) => ["--changed-file", file])],
        },
      });
    }
    if (toolingChanged) {
      addCheck(checks, {
        id: "test:semgrep-fixtures",
        label: "Fixtures Semgrep après changement de l'outillage",
        estimatedSeconds: 20,
        critical: true,
        command: npmCommand("test:semgrep"),
      });
    }
  }
  if (normalizedScope === "WORKTREE") {
    addCheck(checks, {
      id: "diff-check-staged",
      label: "Git diff --cached --check",
      estimatedSeconds: 1,
      critical: true,
      command: { executable: "git", args: ["diff", "--cached", "--check"] },
      candidateScope: "STAGED",
    });
  }
}

function addGitHubActionsCheck({ checks, relevant }) {
  if (!relevant) return;
  addCheck(checks, {
    id: "github-actions-security",
    label: "Sécurité GitHub Actions",
    estimatedSeconds: 5,
    critical: true,
    command: npmCommand("check:github-actions"),
  });
}

function addLockfileCheck({ checks, relevant }) {
  if (!relevant) return;
  addCheck(checks, {
    id: "lockfile-policy",
    label: "Politique lockfile",
    estimatedSeconds: 4,
    critical: true,
    command: npmCommand("check:lockfile-policy"),
  });
}

function addDependencyAuditCheck({ checks, relevant }) {
  if (!relevant) return;
  addCheck(checks, {
    id: "dependency-audit",
    label: "Audit des dépendances npm",
    estimatedSeconds: 15,
    critical: true,
    command: npmCommand("security:dependencies"),
  });
}

function addFastRepositoryChecks({ checks, domains }) {
  addGitHubActionsCheck({ checks, relevant: domains.githubRelevant });
  addLockfileCheck({ checks, relevant: domains.lockfileRelevant });
  addDependencyAuditCheck({ checks, relevant: domains.dependencyGraphRelevant });
}

function addFastScriptChecks({ checks, files, scriptsRelevant, pythonRelevant }) {
  if (scriptsRelevant) {
    const scriptTests = resolveAssociatedScriptTestFiles(files);
    if (scriptTests.length > 0) {
      addCheck(checks, {
        id: "scripts-tests-targeted",
        label: "Tests ciblés des scripts",
        estimatedSeconds: 30,
        critical: true,
        command: { executable: "node", args: ["--test", ...scriptTests] },
        testFiles: scriptTests,
      });
    }
  }
  if (pythonRelevant) {
    const pythonFiles = files.filter((file) => /^maintenance\/python\/(src|scripts)\/.*\.py$/.test(normalizePath(file)));
    const pythonTests = resolveAssociatedPythonTestFiles(files);
    if (pythonFiles.length > 0) {
      addCheck(checks, {
        id: "python-compile-targeted",
        label: "Syntaxe Python modifiée",
        estimatedSeconds: 3,
        critical: true,
        command: { executable: "python", args: ["-m", "py_compile", ...pythonFiles] },
      });
    }
    if (pythonTests.length > 0) {
      addCheck(checks, {
        id: "python-tests-targeted",
        label: "Tests Python associés",
        estimatedSeconds: 15,
        critical: true,
        command: { executable: process.execPath, args: ["scripts/ci/run-python-tests.mjs", ...pythonTests] },
        testFiles: pythonTests,
      });
    }
  }
}

function addFastMobileChecks({ checks, files, mobileRelevant }) {
  if (!mobileRelevant) return;
  const sourceFiles = files.filter((file) => /^apps\/mobile\/.*\.(ts|tsx|js|jsx)$/.test(normalizePath(file)) && !/\.(test|spec)\./.test(file));
  const testFiles = resolveAssociatedMobileTestFiles(files);
  if (sourceFiles.some((file) => /\.tsx?$/.test(file))) {
    addCheck(checks, {
      id: "mobile-typecheck-incremental",
      label: "Typecheck Mobile incrémental",
      estimatedSeconds: 20,
      critical: true,
      command: npmCommand("mobile:typecheck", ["--", "--incremental", "--tsBuildInfoFile", "../../artifacts/validation/mobile-fast.tsbuildinfo"]),
    });
  }
  if (testFiles.length > 0) {
    addCheck(checks, {
      id: "mobile-tests-targeted",
      label: "Tests Mobile associés",
      estimatedSeconds: 20,
      critical: true,
      command: npmCommand("mobile:test", ["--", ...testFiles]),
      testFiles,
    });
  }
  if (sourceFiles.length > 0) {
    addCheck(checks, {
      id: "mobile-lint-targeted",
      label: "ESLint Mobile ciblé",
      estimatedSeconds: 10,
      critical: true,
      command: { executable: "npx", args: ["eslint", "--config", "apps/mobile/eslint.config.mjs", ...sourceFiles] },
    });
  }
  const securityTests = testFiles.filter((file) => normalizePath(file).startsWith("apps/mobile/security/"));
  if (securityTests.length > 0) {
    addCheck(checks, {
      id: "mobile-security-targeted",
      label: "Tests Mobile de sécurité associés",
      estimatedSeconds: 10,
      critical: true,
      command: { executable: process.execPath, args: ["--test", ...securityTests] },
      testFiles: securityTests,
    });
  }
}

function addFastDatabaseChecks({ checks, migrationRelevant }) {
  if (!migrationRelevant) return;
  addCheck(checks, {
    id: "supabase-migration-tree",
    label: "Arbre des migrations Supabase",
    estimatedSeconds: 5,
    critical: true,
    command: npmCommand("audit:supabase-migration-trees"),
  });
}

function addFastMigrationChecks({ checks, migrationRelevant, migrationContracts }) {
  if (!migrationRelevant) return;
  const migrationVitestTests = migrationContracts.flatMap((entry) => entry.vitestTests);
  for (const contract of migrationContracts.flatMap((entry) => entry.scriptTests)) {
    const contractName = contract.split("/").at(-1).replace(/\.test\.mjs$/, "");
    addCheck(checks, {
      id: contractName,
      label: `Contrat migration ${contractName}`,
      estimatedSeconds: 10,
      critical: true,
      command: { executable: "node", args: ["--test", contract] },
      contractTest: contract,
    });
  }
  addTargetedVitest(checks, migrationVitestTests, 25);
}

function addFastWebTypecheck({ checks, files }) {
  if (!files.some((file) => isTypeScriptFile(file) && !/\.(test|spec)\.(ts|tsx)$/.test(normalizePath(file)))) return;
  addCheck(checks, {
    id: "typecheck",
    label: "Typecheck web",
    estimatedSeconds: 35,
    critical: true,
    command: npmCommand("typecheck"),
  });
}

function addFastWebLint({ checks, files, relevant }) {
  if (!relevant) return;
  const lintFiles = files
    .filter(
      (file) =>
        isWebSourceFile(file) &&
        /\.(js|jsx|ts|tsx)$/.test(file) &&
        fs.existsSync(file),
    )
    .map((file) => file.slice("apps/web/".length));
  if (lintFiles.length === 0) return;
  addCheck(checks, {
    id: "lint-targeted",
    label: "ESLint web ciblé",
    estimatedSeconds: 15,
    critical: true,
    command: {
      executable: "npx",
      args: [
        "eslint",
        "--max-warnings=0",
        "--config",
        "apps/web/eslint.config.mjs",
        ...lintFiles.map((file) => `apps/web/${file}`),
      ],
    },
  });
}

function addFastWebTests({ checks, files }) {
  const changedTests = resolveAssociatedWebTestFiles(files);
  addTargetedVitest(checks, changedTests);
}

function addFastWebChecks({ checks, files, domains }) {
  if (!domains.webRuntimeRelevant) return;
  addFastWebTypecheck({ checks, files });
  addFastWebLint({ checks, files, relevant: domains.webSourceRelevant });
  addFastWebTests({ checks, files });
}

function addFastModeChecks(context) {
  addFastFoundationalChecks({ ...context, files: context.files });
  addFastRepositoryChecks({ checks: context.checks, domains: context });
  addFastScriptChecks(context);
  addFastMobileChecks(context);
  addFastDatabaseChecks(context);
  addFastMigrationChecks(context);
  addFastWebChecks({ checks: context.checks, files: context.files, domains: context });
  if (context.securityRelevant) {
    addCheck(context.checks, {
      id: "test:security",
      label: "Tests de sécurité ciblés par domaine",
      estimatedSeconds: 30,
      critical: true,
      command: npmCommand("test:security"),
    });
  }
}

function addDeployCheck(checks, check) {
  addCheck(checks, {
    critical: true,
    ...check,
    dependencies: ["deploy-candidate", ...(check.dependencies ?? [])],
  });
}

function addDeployTargetedVitest(checks, files) {
  const uniqueFiles = [...new Set(files.map(normalizePath))];
  if (uniqueFiles.length === 0) return;
  addDeployCheck(checks, {
    id: "vitest-targeted",
    label: "Vitest Web ciblé",
    estimatedSeconds: 30,
    command: npmCommand("test", ["-w", "apps/web", "--", ...uniqueFiles]),
    testFiles: uniqueFiles,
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
  addDeployTargetedVitest(checks, migrationVitestTests);
}

function addDeployModeChecks({ checks, files, domains, candidateSha, baseRef }) {
  addCheck(checks, {
    id: "deploy-candidate",
    label: "Provenance et intégrité du candidat DEPLOY",
    estimatedSeconds: 5,
    critical: true,
    command: {
      executable: process.execPath,
      args: [
        "scripts/ci/check-deploy-candidate.mjs",
        `--sha=${candidateSha || "HEAD"}`,
        `--base-ref=${baseRef}`,
        ...(domains.bootstrapUnverifiedProductionReference ? ["--bootstrap-unverified-production"] : []),
        ...(domains.validateWebInventory ? ["--validate-web-inventory"] : []),
        ...(domains.publicationReferenceSha ? [`--deployment-ref=${domains.publicationReferenceSha}`] : []),
        ...(domains.publicationProofPath ? [`--deployment-proof=${domains.publicationProofPath}`] : []),
        ...(domains.candidateTreeSha ? [`--candidate-tree=${domains.candidateTreeSha}`] : []),
        ...(domains.allowDirtyCandidate ? ["--allow-dirty-candidate"] : []),
      ],
    },
  });

  if (domains.mobileRelevant) {
    for (const [id, label, script, estimatedSeconds] of [
      ["mobile:typecheck", "Typecheck mobile", "mobile:typecheck", 30],
      ["mobile:test", "Tests mobile", "mobile:test", 60],
      ["mobile:security", "Sécurité mobile", "mobile:security", 30],
      ["mobile:lint", "ESLint mobile", "mobile:lint", 30],
    ]) {
      addDeployCheck(checks, { id, label, estimatedSeconds, command: npmCommand(script) });
    }
  }
  if (domains.e2eRelevant) {
    addDeployCheck(checks, {
      id: "e2e-artifact-security",
      label: "Sécurité des artefacts E2E",
      estimatedSeconds: 10,
      command: npmCommand("check:public-e2e-artifact"),
    });
    addDeployCheck(checks, {
      id: "test:e2e",
      label: "Campagne E2E",
      estimatedSeconds: 240,
      command: npmCommand("test:e2e"),
    });
  }
  if (!domains.webRelevant) return;

  addDeployCheck(checks, {
    id: "security-secrets",
    label: "Audit des secrets",
    estimatedSeconds: 5,
    command: npmCommand("security:secrets"),
  });
  addDeployCheck(checks, {
    id: "deploy-web-security",
    label: "Sécurité Web ciblée",
    estimatedSeconds: 45,
    command: npmCommand("test:security"),
  });
  addDeployCheck(checks, {
    id: "deploy-regression",
    label: "Régressions Web ciblées",
    estimatedSeconds: 45,
    command: npmCommand("test:regression-gates"),
  });
  if (!domains.bootstrapUnverifiedProductionReference && !domains.validateWebInventory) {
    addDeployTargetedVitest(checks, resolveAssociatedWebTestFiles(files));
  }
  addDeployCheck(checks, {
    id: "typecheck",
    label: "Typecheck Web",
    estimatedSeconds: 35,
    command: npmCommand("typecheck"),
  });
  addDeployCheck(checks, {
    id: "lint",
    label: "ESLint Web",
    estimatedSeconds: 45,
    command: npmCommand("lint"),
  });
  addDeployCheck(checks, {
    id: "build",
    label: "Build production Web",
    estimatedSeconds: 180,
    command: npmCommand("build"),
  });
  addDeployCheck(checks, {
    id: "audit:vercel-ci",
    label: "Audit Vercel CI",
    estimatedSeconds: 15,
    command: npmCommand("audit:vercel:ci"),
  });
  addDeployCheck(checks, {
    id: "vercel-deploy-preflight",
    label: "Préflight Vercel",
    estimatedSeconds: 15,
    command: npmCommand("vercel:deploy:preflight"),
  });
  if (domains.dependencyGraphChanged) {
    addDeployCheck(checks, {
      id: "lockfile-policy",
      label: "Politique lockfile et cohérence du graphe npm",
      estimatedSeconds: 5,
      command: {
        executable: process.execPath,
        args: [
          "scripts/checks/check-lockfile-policy.mjs",
          `--base-ref=${domains.publicationReferenceSha || baseRef}`,
          `--candidate-ref=${candidateSha}`,
        ],
      },
    });
  }
  if (domains.dependencyGraphChanged || files.some(isDependencyAuditRelevantFile)) {
    addDeployCheck(checks, {
      id: "dependency-audit",
      label: "Audit des dépendances npm",
      estimatedSeconds: 15,
      command: npmCommand("security:dependencies"),
    });
  }
  addDeployMigrationChecks({ checks, files, domains });
  if (domains.bootstrapUnverifiedProductionReference || domains.validateWebInventory) {
    addDeployCheck(checks, {
      id: "supabase-migration-preflight",
      label: "Compatibilité de la file Supabase liée (lecture seule)",
      estimatedSeconds: 60,
      command: npmCommand("supabase:migration:preflight", ["--", "--dry-run"]),
    });
  }
  if (domains.deploySmokeRelevant && !domains.bootstrapUnverifiedProductionReference) {
    addDeployCheck(checks, {
      id: "deploy-smoke",
      label: "Smoke Web ciblé",
      estimatedSeconds: 30,
      command: { executable: process.execPath, args: ["scripts/ci/run-deploy-smoke.mjs"] },
    });
  }
  if (domains.scriptsRelevant) {
    const scriptTests = resolveAssociatedScriptTestFiles(files);
    if (scriptTests.length > 0) {
      addDeployCheck(checks, {
        id: "scripts-tests-targeted",
        label: "Tests ciblés des scripts",
        estimatedSeconds: 30,
        command: { executable: "node", args: ["--test", ...scriptTests] },
        testFiles: scriptTests,
      });
    }
  }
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
  mode = "FAST",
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
      migrationRelevant: false,
      mobileRelevant: false,
      pythonRelevant: false,
      e2eRelevant: false,
      deploySmokeRelevant: false,
      scriptsRelevant: false,
      architectureImportRelevant: false,
      deploySmokeRelevant: false,
    });
  }
  const checks = [];
  const deduplicated = [];
  addInitialChecks({ checks, normalizedScope: input.normalizedScope });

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
      candidateSha,
      baseRef,
    });
    return finalizeModeValidationPlan({
      ...input,
      domains,
      checks,
      deduplicated,
    });
  }

  addFastModeChecks({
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
