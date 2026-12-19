import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { filterInformationalSarif } from "../ci/quality-lint-sarif.mjs";
import { assertReadOnlyArgs, chunkFiles, collectFiles, mobileAdditionalRules, oxlintTypedArgs, parseDiagnostics, webTypedRules } from "./lint-tool-comparison.mjs";

const exec = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const scopes = ["web", "mobile"];

export function parseTypedOptions(args) {
  const options = { scope: "all", strict: false, json: false };
  for (const arg of args) {
    if (arg === "--strict") options.strict = true;
    else if (arg === "--json") options.json = true;
    else if (arg.startsWith("--scope=")) options.scope = arg.slice(8);
    else if (arg.startsWith("--sarif=")) options.sarif = arg.slice(8);
    else if (arg.startsWith("--tools-dir=")) options.toolsDir = arg.slice(12);
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (![...scopes, "all"].includes(options.scope)) throw new Error("Scope must be web, mobile or all");
  if (options.sarif !== undefined && !options.sarif.endsWith(".sarif")) throw new Error("SARIF output must have a .sarif extension");
  if (options.toolsDir !== undefined && !path.isAbsolute(options.toolsDir)) throw new Error("Tools directory must be absolute");
  return options;
}

export function selectTypedDiagnostics(scope, diagnostics) {
  if (!scopes.includes(scope)) throw new Error("Unknown scope");
  return diagnostics.filter(d => scope === "mobile" || webTypedRules.includes(d.rule));
}

export function typedExitCode(findings, strict) {
  return strict && findings.length > 0 ? 1 : 0;
}

export function typedSarif(findings) {
  const ids = [...new Set(findings.map(d => d.rule))];
  return filterInformationalSarif({
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [{
      tool: { driver: { name: "Oxlint", rules: ids.map(id => ({ id })) } },
      results: findings.map(d => ({
        ruleId: d.rule, level: d.severity === "error" ? "error" : "warning",
        message: { text: d.message || d.rule },
        locations: [{ physicalLocation: {
          artifactLocation: { uri: d.file.split("/").map(encodeURIComponent).join("/") },
          region: { startLine: Math.max(1, d.line), startColumn: Math.max(1, d.column ?? 1) },
        } }],
      })),
    }],
  });
}

async function installTools(directory) {
  const args = ["install", "--no-save", "--no-package-lock", "--ignore-scripts", "--no-audit", "--no-fund", "oxlint@1.98.0", "oxlint-tsgolint@7.1.2000"];
  const npm = process.env.npm_execpath;
  try {
    if (npm) await exec(process.execPath, [npm, ...args], { cwd: directory, timeout: 180000, maxBuffer: 4e6 });
    else await exec(process.platform === "win32" ? "npm.cmd" : "npm", args, {
      cwd: directory, shell: process.platform === "win32", timeout: 180000, maxBuffer: 4e6,
    });
  } catch (error) {
    throw new Error(`Isolated Oxlint installation blocked: ${error.message}`);
  }
}

async function runChunk(binary, scope, files, cwd, toolsDir) {
  const args = [...oxlintTypedArgs(scope), "-f", "json", ...files];
  assertReadOnlyArgs("oxlint", args);
  const env = { ...process.env, PATH: path.join(toolsDir, "node_modules/.bin") + path.delimiter + process.env.PATH };
  let stdout;
  try {
    ({ stdout } = await exec(process.execPath, [binary, ...args], { cwd, env, timeout: 240000, maxBuffer: 64e6 }));
  } catch (error) {
    if (error.code !== 1 || !error.stdout) throw new Error(`Oxlint execution failed: ${error.message}`);
    stdout = error.stdout;
  }
  const parsed = parseDiagnostics("oxlint", stdout, root, cwd);
  const raw = JSON.parse(stdout).diagnostics;
  const diagnostics = parsed.diagnostics.map((d, index) => {
    const code = d.rule.match(/^([^()]+)\(([^()]+)\)$/);
    const file = d.file;
    if (file.startsWith("../") || path.isAbsolute(file)) throw new Error("External Oxlint diagnostic");
    return { ...d, rule: code ? `${code[1]}/${code[2]}` : d.rule,
      column: raw[index].labels?.[0]?.span?.column ?? 1, message: raw[index].message };
  });
  if (diagnostics.some(d => d.rule === "parse")) throw new Error("Oxlint reported an unclassified parsing error");
  return selectTypedDiagnostics(scope, diagnostics);
}

async function main() {
  const options = parseTypedOptions(process.argv.slice(2));
  let temporary;
  try {
    const toolsDir = options.toolsDir ?? (temporary = await mkdtemp(path.join(os.tmpdir(), "cleanmymap-oxlint-")));
    const relative = path.relative(root, toolsDir);
    if (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative)) throw new Error("Tools must be outside the repository");
    if (temporary) await installTools(temporary);
    const binary = path.join(toolsDir, "node_modules/oxlint/bin/oxlint");
    const report = { scope: options.scope, profiles: {}, findings: [] };
    for (const scope of options.scope === "all" ? scopes : [options.scope]) {
      const cwd = path.join(root, "apps", scope);
      const files = await collectFiles(root, scope);
      const chunks = chunkFiles(files.map(file => path.relative(cwd, path.join(root, file)).split(path.sep).join("/")));
      report.profiles[scope] = { files: files.length, rules: scope === "web" ? webTypedRules : ["Oxlint defaults", ...mobileAdditionalRules] };
      for (const chunk of chunks) report.findings.push(...await runChunk(binary, scope, chunk, cwd, toolsDir));
    }
    report.findingCount = report.findings.length;
    if (options.sarif) await writeFile(options.sarif, JSON.stringify(typedSarif(report.findings), null, 2) + "\n", { flag: "wx" });
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else console.log(`Oxlint typed diagnostic scope=${report.scope} profiles=${JSON.stringify(report.profiles)} findings=${report.findingCount}`);
    process.exitCode = typedExitCode(report.findings, options.strict);
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 2; });
}
