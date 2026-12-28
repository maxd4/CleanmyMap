import fs from "node:fs";
import process from "node:process";
import {
  isTypeScriptFile, isWebSourceFile, normalizePath, isSemgrepRelevantFile, isSemgrepToolingFile,
} from "./validation-mode-file-policy.mjs";
import {
  resolveAssociatedMobileTestFiles, resolveAssociatedPythonTestFiles, resolveAssociatedWebTestFiles,
  resolveAssociatedScriptTestFiles,
} from "./validation-resolution.mjs";
import { addCheck, addStagedDiffCheck, addTargetedVitest, npmCommand } from "./validation-mode-foundation.mjs";

function addDevelopmentFoundationalChecks({ checks, normalizedScope, semgrepRelevant, files }) {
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
  addStagedDiffCheck(checks, normalizedScope);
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

function addDevelopmentRepositoryChecks({ checks, domains }) {
  addGitHubActionsCheck({ checks, relevant: domains.githubRelevant });
  addLockfileCheck({ checks, relevant: domains.lockfileRelevant });
  addDependencyAuditCheck({ checks, relevant: domains.dependencyGraphRelevant });
}

function addDevelopmentScriptChecks({ checks, files, scriptsRelevant, pythonRelevant }) {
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

function addDevelopmentMobileChecks({ checks, files, mobileRelevant }) {
  if (!mobileRelevant) return;
  const sourceFiles = files.filter((file) => /^apps\/mobile\/.*\.(ts|tsx|js|jsx)$/.test(normalizePath(file)) && !/\.(test|spec)\./.test(file));
  const testFiles = resolveAssociatedMobileTestFiles(files);
  if (sourceFiles.some((file) => /\.tsx?$/.test(file))) {
    addCheck(checks, {
      id: "mobile-typecheck-incremental",
      label: "Typecheck Mobile incrémental",
      estimatedSeconds: 20,
      critical: true,
      command: npmCommand("mobile:typecheck", ["--", "--incremental", "--tsBuildInfoFile", "../../artifacts/validation/mobile-development.tsbuildinfo"]),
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

function addDevelopmentDatabaseChecks({ checks, migrationRelevant }) {
  if (!migrationRelevant) return;
  addCheck(checks, {
    id: "supabase-migration-tree",
    label: "Arbre des migrations Supabase",
    estimatedSeconds: 5,
    critical: true,
    command: npmCommand("audit:supabase-migration-trees"),
  });
}

function addDevelopmentMigrationChecks({ checks, migrationRelevant, migrationContracts }) {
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

function addDevelopmentWebTypecheck({ checks, files }) {
  if (!files.some((file) => isTypeScriptFile(file) && !/\.(test|spec)\.(ts|tsx)$/.test(normalizePath(file)))) return;
  addCheck(checks, {
    id: "typecheck",
    label: "Typecheck web",
    estimatedSeconds: 35,
    critical: true,
    command: npmCommand("typecheck"),
  });
}

function addDevelopmentWebLint({ checks, files, relevant }) {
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

function addDevelopmentWebTests({ checks, files }) {
  const changedTests = resolveAssociatedWebTestFiles(files);
  addTargetedVitest(checks, changedTests);
}

function addDevelopmentWebChecks({ checks, files, domains }) {
  if (!domains.webRuntimeRelevant) return;
  addDevelopmentWebTypecheck({ checks, files });
  addDevelopmentWebLint({ checks, files, relevant: domains.webSourceRelevant });
  addDevelopmentWebTests({ checks, files });
}

export function addDevelopmentModeChecks(context) {
  addDevelopmentFoundationalChecks({ ...context, files: context.files });
  addDevelopmentRepositoryChecks({ checks: context.checks, domains: context });
  addDevelopmentScriptChecks(context);
  addDevelopmentMobileChecks(context);
  addDevelopmentDatabaseChecks(context);
  addDevelopmentMigrationChecks(context);
  addDevelopmentWebChecks({ checks: context.checks, files: context.files, domains: context });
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
