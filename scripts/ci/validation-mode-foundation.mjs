import process from "node:process";
import {
  isDependencyGraphRelevantFile, isBuildRelevantFile, isWebRelevantFile,
} from "../checks/validation-policy.mjs";
import {
  isDocumentationFile, isPagesSiteFile, isWebSourceFile,
  isMobileRelevantFile, isMotionRelevantFile, isScriptRelevantFile, isPythonRelevantFile,
  isSupabaseRelevantFile, isMigrationRelevantFile, isSecurityRelevantFile, isSemgrepRelevantFile,
  isArchitectureImportRelevantFile, isRegressionRelevantFile,
  isLockfileRelevantFile, isDeploySmokeRelevantFile, isE2eRelevantFile, isWebRuntimeRelevantFile,
  normalizePath,
} from "./validation-mode-file-policy.mjs";

export const VALIDATION_MODE_BUDGETS = Object.freeze({ DEVELOPMENT: 360, DEPLOY: 900, FULL: null });

export function npmCommand(script, args = []) {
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
  "quality:cycles": { category: "Quality", resources: ["quality-ratchets"], parallelizable: false },
  "mobile:typecheck": { category: "Mobile", resources: ["mobile-runtime"], parallelizable: false },
  "mobile:test": { category: "Mobile", resources: ["mobile-runtime"], parallelizable: false },
  "mobile:security": { category: "Security", resources: ["mobile-runtime"], parallelizable: false },
  "mobile:lint": { category: "Mobile", resources: ["mobile-runtime"], parallelizable: false },
  "quality:mobile-coverage": { category: "Quality", dependencies: ["mobile:test"], resources: ["mobile-runtime"], parallelizable: false },
  "audit:vercel-ci": { category: "External", resources: ["external-vercel"], parallelizable: false },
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

export function addCheck(checks, check) {
  if (checks.some((entry) => entry.id === check.id)) return;
  checks.push(Object.freeze(decorateCheck(check)));
}

export function addTargetedVitest(checks, files, estimatedSeconds = 30, label = "Vitest ciblé") {
  const uniqueFiles = [...new Set(files.map(normalizePath))];
  if (uniqueFiles.length === 0) return;
  addCheck(checks, {
    id: "vitest-targeted",
    label,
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
    ["quality:cycles", "Ratchet cycles d'imports (graphe architectural)", npmCommand("quality:cycles"), 60],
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
    ["audit:vercel-ci", "Audit Vercel CI", npmCommand("audit:vercel", ["--", "ci"]), 15],
    ["build", "Build production", npmCommand("build"), 180],
    ["test:e2e", "Campagne E2E locale", npmCommand("test:e2e"), 240],
    ["github-security-full", "Alertes et état GitHub", { executable: "node", args: ["scripts/ci/audit-github-release.mjs"] }, 30],
    ["supabase-full", "Audit Supabase distant", { executable: "node", args: ["scripts/ci/audit-supabase-release.mjs"] }, 60],
  ];

  for (const [id, label, command, estimatedSeconds] of commands) {
    addFullCheck(checks, { id, label, command, estimatedSeconds });
  }
}

export function normalizePlanInput({ mode, candidateScope, changedFiles }) {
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

export function classifyChangedFiles(files) {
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

export function createFullDomains(domains) {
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

export function addInitialChecks({ checks, normalizedScope }) {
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

export function addStagedDiffCheck(checks, normalizedScope) {
  if (normalizedScope !== "WORKTREE") return;
  addCheck(checks, {
    id: "diff-check-staged",
    label: "Git diff --cached --check",
    estimatedSeconds: 1,
    critical: true,
    command: { executable: "git", args: ["diff", "--cached", "--check"] },
    candidateScope: "STAGED",
  });
}

export function addFullModeChecks({ checks, deduplicated, normalizedScope, baseRef, candidateSha }) {
  addStagedDiffCheck(checks, normalizedScope);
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
