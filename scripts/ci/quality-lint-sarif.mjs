import { writeFileSync, appendFileSync, mkdirSync, lstatSync } from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.join(root, "artifacts/ci/quality-static");

export function selectLintFiles(files) {
  return {
    eslint: files.filter((file) => /^(scripts\/.*|documentation\/pages_site\/screen\/.*)\.mjs$/.test(file)),
    ruff: files.filter((file) => /^maintenance\/python\/.*\.py$/.test(file)),
  };
}

export function filterInformationalSarif(sarif) {
  return {
    ...sarif,
    runs: sarif.runs.map((run) => ({
      ...run,
      results: (run.results ?? []).filter((result) => {
        const security = result.properties?.securitySeverity
          ?? result.properties?.["security-severity"];
        return !(
          ["note", "none"].includes(result.level)
          && result.properties?.actionable === false
          && security == null
          && !(result.fixes?.length)
        );
      }),
    })),
  };
}

function location(file, line = 1, column = 1, directory = root) {
  const relative = path.relative(directory, path.resolve(directory, file)).replaceAll("\\", "/");
  if (relative.startsWith("../") || path.isAbsolute(relative)) throw new Error("External lint path");
  return [{ physicalLocation: {
    artifactLocation: { uri: relative.split("/").map(encodeURIComponent).join("/") },
    region: { startLine: Math.max(1, line), startColumn: Math.max(1, column) },
  } }];
}

export function sarif(tool, results) {
  const ids = [...new Set(results.map((result) => result.ruleId))];
  return filterInformationalSarif({
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [{
      tool: { driver: { name: tool, rules: ids.map((id) => ({ id })) } },
      results,
    }],
  });
}

function changedFiles(base, head, directory) {
  if (!/^[0-9a-f]{40}$/i.test(base) || !/^[0-9a-f]{40}$/i.test(head)) {
    throw new Error("A valid base and head commit are required");
  }
  const actual = execFileSync("git", ["rev-parse", "HEAD"], { cwd: directory, encoding: "utf8" }).trim();
  if (actual !== head) throw new Error("Lint checkout does not match the candidate");
  return execFileSync("git", ["diff", "--no-renames", "--name-only", "--diff-filter=ACM", "-z", base, head, "--"], {
    cwd: directory, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
  }).split("\0").filter((file) => file && lstatSync(path.join(directory, file), { throwIfNoEntry: false })?.isFile());
}

function runPython(args, directory, python) {
  const result = spawnSync(python, args, {
    cwd: directory, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, shell: false,
  });
  if (result.error) throw result.error;
  return result;
}

export function collectRuffResults(files, { directory = root, python = process.env.QUALITY_PYTHON ?? "python" } = {}) {
  if (!files.length) return { results: [], noqaFailed: false };
  // An explicit Ruff config resolves its patterns against the working directory.
  const result = runPython(["-m", "ruff", "check", "--config", "maintenance/python/ruff.toml", "--select", "E,F,B,S", "--extend-select", "PGH004", "--per-file-ignores", "maintenance/python/tests/**:S101", "--output-format", "json", "--", ...files], directory, python);
  if (result.status !== 0 && result.status !== 1) throw new Error(result.stderr || "Ruff failed to execute");
  const results = JSON.parse(result.stdout).map((item) => ({
    ruleId: item.code ?? "ruff/parser",
    level: "error",
    message: { text: item.message },
    locations: location(item.filename, item.location.row, item.location.column, directory),
  }));
  const noqa = runPython(["maintenance/python/scripts/check_noqa.py", ...files], directory, python);
  if (noqa.status !== 0) process.stderr.write(noqa.stderr || "Noqa validation failed\n");
  return { results, noqaFailed: noqa.status !== 0 };
}

export async function runQualityLint(base, head, { ruffOnly = false, directory = root, environment = process.env } = {}) {
  const selected = selectLintFiles(changedFiles(base, head, directory));
  if (ruffOnly) selected.eslint = [];
  const jsResults = [];
  if (selected.eslint.length) {
    const eslint = new ESLint({ cwd: directory, overrideConfigFile: path.join(root, "scripts/eslint.scripts.config.mjs"), globInputPaths: false });
    for (const result of await eslint.lintFiles(selected.eslint)) {
      for (const message of result.messages) {
        jsResults.push({
          ruleId: message.ruleId ?? "eslint/parser",
          level: message.severity === 2 ? "error" : "warning",
          message: { text: message.message },
          locations: location(result.filePath, message.line, message.column, directory),
        });
      }
    }
  }
  const { results: pyResults, noqaFailed } = collectRuffResults(selected.ruff, { directory, python: environment.QUALITY_PYTHON ?? "python" });
  const outputDirectory = path.join(directory, path.relative(root, output));
  mkdirSync(outputDirectory, { recursive: true });
  for (const [tool, results] of [["eslint", jsResults], ["ruff", pyResults]]) {
    writeFileSync(path.join(outputDirectory, tool + ".sarif"), JSON.stringify(sarif(tool, results)));
  }
  const files = [...new Set([...jsResults, ...pyResults].flatMap((result) =>
    result.locations.map((entry) => entry.physicalLocation.artifactLocation.uri)))];
  const summary = [
    "## Qualité statique du diff",
    "",
    "| Outil | Fichiers | Alertes |",
    "|---|---:|---:|",
    `| ESLint | ${selected.eslint.length} | ${jsResults.length} |`,
    `| Ruff | ${selected.ruff.length} | ${pyResults.length} |`,
    "",
    ...files.slice(0, 100).map((file) => "- " + file),
    ...(noqaFailed ? ["- Validation des suppressions noqa en échec."] : []),
  ].join("\n") + "\n";
  if (environment.GITHUB_STEP_SUMMARY) appendFileSync(environment.GITHUB_STEP_SUMMARY, summary);
  else process.stdout.write(summary);
  if (environment.GITHUB_OUTPUT) appendFileSync(environment.GITHUB_OUTPUT, "produced=true\n");
  return jsResults.length + pyResults.length === 0 && !noqaFailed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ok = await runQualityLint(process.argv[2] ?? "", process.argv[3] ?? "", { ruffOnly: process.argv[4] === "--ruff-only" });
  if (!ok) process.exitCode = 1;
}
