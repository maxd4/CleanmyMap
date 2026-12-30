import fs from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { runWorkspaceLint, workspaceLintPath } from "./check-workspace-lint.mjs";
import { selectLintFiles } from "../ci/quality-lint-sarif.mjs";

const SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?)$/i;

function existingSources(root, files) {
  return [...new Set(files.filter((file) => SOURCE_EXTENSION.test(file)
    && fs.existsSync(path.resolve(root, file))))].sort();
}

function lintFinding(result, message, family, workspace = null) {
  return {
    family,
    file: path.relative(result.cwd ?? process.cwd(), result.filePath ?? "").replaceAll("\\", "/"),
    line: message.line ?? null,
    column: message.column ?? null,
    value: message.message,
    threshold: message.ruleId ?? "ESLINT_PARSER",
    reason: workspace ? `${workspace}: ${message.message}` : message.message,
  };
}

function makeUnusedVarsConfig(root) {
  const unused = ["error", {
    vars: "all",
    args: "none",
    caughtErrors: "all",
    ignoreRestSiblings: true,
    varsIgnorePattern: "^_",
    caughtErrorsIgnorePattern: "^_",
  }];
  return new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ["**/*.{ts,tsx,mts,cts}"],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } },
        },
        plugins: { "@typescript-eslint": tseslint.plugin },
        rules: { "no-unused-vars": "off", "@typescript-eslint/no-unused-vars": unused },
      },
      {
        files: ["**/*.{js,jsx,mjs,cjs}"],
        languageOptions: { parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } } },
        rules: { "no-unused-vars": unused },
      },
    ],
  });
}

export async function runUnusedVars({ root = process.cwd(), files = [], eslintFactory = makeUnusedVarsConfig } = {}) {
  const selected = existingSources(root, files);
  if (selected.length === 0) return { status: "NOT_APPLICABLE", findings: [], measuredFiles: [] };
  const eslint = eslintFactory(root);
  const results = await eslint.lintFiles(selected);
  const findings = results.flatMap((result) => result.messages.map((message) =>
    lintFinding({ ...result, cwd: root }, message, "unused-vars")));
  return { status: findings.length ? "FAIL" : "PASS", findings,
    measuredFiles: results.map((result) => path.relative(root, result.filePath).replaceAll("\\", "/")) };
}

export async function runScriptLint({
  root = process.cwd(),
  files = [],
  eslintFactory = (directory) => new ESLint({
    cwd: directory,
    overrideConfigFile: path.join(directory, "scripts/eslint.scripts.config.mjs"),
    globInputPaths: false,
  }),
} = {}) {
  const selected = selectLintFiles(files.map((file) => file.replaceAll("\\", "/"))).eslint
    .filter((file) => fs.existsSync(path.resolve(root, file)));
  if (selected.length === 0) return { status: "NOT_APPLICABLE", findings: [], measuredFiles: [] };

  const eslint = eslintFactory(root);
  const results = await eslint.lintFiles(selected);
  const findings = results.flatMap((result) => result.messages.map((message) =>
    lintFinding({ ...result, cwd: root }, message, "lint")));
  return {
    status: findings.length ? "FAIL" : "PASS",
    findings,
    measuredFiles: results.map((result) => path.relative(root, result.filePath).replaceAll("\\", "/")),
  };
}

export async function runLotLint({
  root = process.cwd(),
  files = [],
  workspaceLintRunner = runWorkspaceLint,
  scriptLintRunner = runScriptLint,
} = {}) {
  const selected = existingSources(root, files.filter((file) => workspaceLintPath(file) !== null));
  const [scriptLint, result] = await Promise.all([
    scriptLintRunner({ root, files }),
    selected.length > 0
      ? workspaceLintRunner({ root, scope: "all", files: selected })
      : Promise.resolve({ findings: [], measuredFiles: [], excludedFiles: [] }),
  ]);
  if (selected.length === 0 && scriptLint.status === "NOT_APPLICABLE") {
    return { status: "NOT_APPLICABLE", findings: [], measuredFiles: [] };
  }
  const workspaceFindings = (result.findings ?? []).map((finding) => ({
    family: "lint",
    file: finding.file,
    line: finding.line,
    column: finding.column,
    value: finding.message,
    threshold: finding.ruleId,
    reason: `${finding.workspace}: ${finding.message}`,
  }));
  const findings = [...scriptLint.findings, ...workspaceFindings];
  return {
    status: findings.length ? "FAIL" : "PASS",
    findings,
    measuredFiles: [...new Set([...(scriptLint.measuredFiles ?? []), ...(result.measuredFiles ?? [])])],
    excludedFiles: result.excludedFiles ?? [],
  };
}
