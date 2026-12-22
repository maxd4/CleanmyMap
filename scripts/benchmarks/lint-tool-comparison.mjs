import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";

const exec = promisify(execFile);
const extensions = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
const ignored = new Set(["node_modules", "vendor", ".expo", "coverage", ".next", "dist", "build", ".git"]);
export const scopes = { web: "apps/web/src", mobile: "apps/mobile" };

export const webTypedRules = ["typescript/no-floating-promises", "typescript/no-misused-promises", "typescript/await-thenable"];
export const mobileAdditionalRules = [...webTypedRules, "typescript/no-for-in-array", "react/rules-of-hooks", "react/exhaustive-deps", "react/set-state-in-effect"];

export function oxlintTypedArgs(scope) {
  if (!Object.hasOwn(scopes, scope)) throw new Error("Unknown scope");
  return scope === "web"
    ? ["--type-aware", "-A", "all", ...webTypedRules.flatMap(rule => ["-D", rule])]
    : ["--react-plugin", "--nextjs-plugin", "--import-plugin", "--type-aware",
      ...mobileAdditionalRules.flatMap(rule => ["-D", rule])];
}

export async function collectFiles(root, scope) {
  if (!Object.hasOwn(scopes, scope)) throw new Error("Unknown scope");
  const files = [];
  async function visit(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && !ignored.has(entry.name)) await visit(file);
      else if (entry.isFile() && extensions.has(path.extname(file)) && entry.name !== "eslint.config.mjs") {
        files.push(path.relative(root, file).split(path.sep).join("/"));
      }
    }
  }
  await visit(path.join(root, scopes[scope]));
  return files.sort();
}

export function chunkFiles(files, limit = 18000) {
  const chunks = [];
  let chunk = [], size = 0;
  for (const file of files) {
    if (file.length + 3 > limit) throw new Error("Path exceeds command length limit");
    if (size + file.length + 3 > limit && chunk.length) {
      chunks.push(chunk);
      chunk = [];
      size = 0;
    }
    chunk.push(file);
    size += file.length + 3;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

export function parseDiagnostics(tool, stdout, root, cwd = root) {
  const normalize = file => path.relative(root, path.resolve(cwd, file)).split(path.sep).join("/");
  if (tool === "eslint") {
    const rows = JSON.parse(stdout);
    if (!Array.isArray(rows)) throw new Error("Invalid ESLint output");
    const scanned = rows.filter(row => !row.messages.some(m => !m.ruleId && /^File ignored/.test(m.message)));
    return { files: scanned.map(row => normalize(row.filePath)), diagnostics: scanned.flatMap(row =>
      row.messages.map(m => ({ file: normalize(row.filePath), line: m.line ?? 0, rule: m.ruleId ?? "parse", severity: m.severity === 2 ? "error" : "warning" }))) };
  }
  if (tool === "oxlint") {
    const data = JSON.parse(stdout);
    if (!Array.isArray(data.diagnostics) || !Number.isInteger(data.number_of_files)) throw new Error("Invalid Oxlint output");
    return { count: data.number_of_files, diagnostics: data.diagnostics.map(d => ({
      file: normalize(d.filename), line: d.labels?.[0]?.span?.line ?? 0,
      rule: d.code ?? d.ruleId ?? "parse", severity: d.severity === "error" ? "error" : "warning"
    })) };
  }
  if (tool === "biome") {
    const data = JSON.parse(stdout);
    if (!Array.isArray(data.diagnostics) || !data.summary) throw new Error("Invalid Biome output");
    return { count: data.summary.unchanged + data.summary.changed, skipped: data.summary.skipped,
      diagnostics: data.diagnostics.map(d => ({ file: normalize(d.location?.path ?? "."),
        line: d.location?.start?.line ?? 0, rule: d.category ?? "parse",
        severity: d.severity === "error" ? "error" : "warning" })) };
  }
  throw new Error("Unknown diagnostic format");
}

// Availability is checked against the installed Oxlint rule list. Matching names
// alone cannot establish semantic equivalence, especially for type-aware rules.
export function parityMatrix(rules, available, aliases) {
  return rules.map(rule => {
    const target = aliases[rule] ?? null;
    const simple = new Set(["no-eval", "no-new-func", "no-debugger", "no-unreachable"]);
    return { rule, target, status: target && available.has(target)
      ? simple.has(rule) ? "COUVERTE" : "PARTIELLE" : "ABSENTE" };
  });
}

const biomeAliases = {
  "no-eval": "noGlobalEval",
  eqeqeq: "noDoubleEquals", "@typescript-eslint/no-explicit-any": "noExplicitAny",
  "no-implied-eval": "noImpliedEval", "no-var": "noVar", "prefer-const": "useConst",
  "max-lines": "noExcessiveLinesPerFile", "max-lines-per-function": "noExcessiveLinesPerFunction",
  complexity: "noExcessiveCognitiveComplexity",
  "@typescript-eslint/no-duplicate-enum-values": "noDuplicateEnumValues",
  "@typescript-eslint/no-namespace": "noNamespace",
  "@typescript-eslint/no-wrapper-object-types": "noBannedTypes",
  "@typescript-eslint/no-misused-promises": "noMisusedPromises",
  "@typescript-eslint/no-non-null-asserted-optional-chain": "noNonNullAssertedOptionalChain",
  "react-hooks/rules-of-hooks": "useHookAtTopLevel",
  "react-hooks/exhaustive-deps": "useExhaustiveDependencies",
  "no-restricted-imports": "noRestrictedImports",
  "@typescript-eslint/no-floating-promises": "noFloatingPromises",
  "react/jsx-key": "useJsxKeyInIterable", "react/jsx-no-duplicate-props": "noDuplicateJsxProps",
  "react/no-children-prop": "noChildrenProp", "react/no-danger-with-children": "noDangerouslySetInnerHtmlWithChildren",
  "react/no-render-return-value": "noRenderReturnValue", "react/no-unknown-property": "noUnknownProperty",
  "jsx-a11y/alt-text": "useAltText", "jsx-a11y/aria-props": "useValidAriaProps",
  "jsx-a11y/aria-proptypes": "useValidAriaValues",
};

export function oxRuleName(rule) {
  if (rule.startsWith("@typescript-eslint/")) return "typescript/" + rule.slice(19);
  if (rule.startsWith("react-hooks/")) return "react/" + rule.slice(12);
  if (rule.startsWith("react/")) return rule;
  if (rule.startsWith("@next/next/")) return "nextjs/" + rule.slice(11);
  if (rule.includes("/")) return null;
  return "eslint/" + rule;
}

async function inventory(root, binary, env) {
  const { stdout } = await exec(process.execPath, [binary, "--rules"], { env, maxBuffer: 8e6 });
  const available = new Set(stdout.split(/\r?\n/).flatMap(line => {
    const match = line.trim().match(/^(?:✅\s*)?([\w-]+) ([\w-]+)$/);
    return match ? [match[1] + "/" + match[2]] : [];
  }));
  const instances = Object.fromEntries(["web", "mobile"].map(scope => {
    const cwd = path.join(root, "apps", scope);
    return [scope, new ESLint({ cwd, overrideConfigFile: path.join(cwd, "eslint.config.mjs") })];
  }));
  const samples = [
    "apps/web/src/app/page.tsx", "apps/web/src/components/example.tsx",
    "apps/web/src/lib/learning/example.ts", "apps/web/src/lib/actions/example.ts",
    "apps/web/src/lib/example.ts", "apps/mobile/mobile-app.tsx", "apps/mobile/example.test.ts"
  ];
  const matrix = {};
  for (const sample of samples) {
    const config = await instances[sample.startsWith("apps/web/") ? "web" : "mobile"].calculateConfigForFile(path.join(root, sample));
    if (!config) { matrix[sample] = []; continue; }
    matrix[sample] = Object.entries(config.rules ?? {}).filter(([, value]) => {
      const severity = Array.isArray(value) ? value[0] : value;
      return severity !== 0 && severity !== "off";
    }).map(([rule, setting]) => {
      const target = oxRuleName(rule);
      const biome = biomeAliases[rule] ?? null;
      return { rule, setting,
        oxlint: parityMatrix([rule], available, { [rule]: target })[0],
        biome: { target: biome, status: biome ? "PARTIELLE" : "ABSENTE" },
        oxfmt: { status: "NON_APPLICABLE" } };
    });
  }
  return matrix;
}

export function diagnosticOverlap(reference, candidate) {
  const key = d => d.file + ":" + d.line;
  const ref = new Set(reference.map(key));
  const other = new Set(candidate.map(key));
  return { sharedLocations: [...ref].filter(k => other.has(k)).length,
    eslintOnlyLocations: [...ref].filter(k => !other.has(k)).length,
    candidateOnlyLocations: [...other].filter(k => !ref.has(k)).length };
}

function ruleOverlap(reference, candidate, tool) {
  const normalize = rule => {
    if (tool === "biome") {
      const name = rule.split("/").at(-1);
      return Object.entries(biomeAliases).find(([, target]) => target === name)?.[0] ?? null;
    }
    const match = rule.match(/^(eslint|typescript|react|next)\((.+)\)$/);
    if (!match) return null;
    const [, plugin, name] = match;
    if (plugin === "eslint") return name;
    if (plugin === "typescript") return "@typescript-eslint/" + name;
    if (plugin === "react") return "react-hooks/" + name;
    return "@next/next/" + name;
  };
  const key = d => d.file + ":" + d.line + ":" + d.rule;
  const ref = new Set(reference.map(key));
  const mapped = new Set(candidate.flatMap(d => {
    const rule = normalize(d.rule);
    return rule ? [key({ ...d, rule })] : [];
  }));
  return { sharedRuleLocations: [...ref].filter(k => mapped.has(k)).length,
    eslintOnlyRuleLocations: [...ref].filter(k => !mapped.has(k)).length,
    unmappedCandidateDiagnostics: candidate.filter(d => !normalize(d.rule)).length };
}

export function assertReadOnlyArgs(tool, args) {
  if (args.some(arg => /^(--fix(?:[-=]|$)|--write(?:=|$)|--apply(?:[-=]|$)|-w$)/.test(arg))) {
    throw new Error("Write options are forbidden");
  }
  if (tool === "oxfmt" && !args.includes("--check")) throw new Error("Oxfmt requires --check");
}

async function rssTree(pid) {
  try {
    let rows;
    if (process.platform === "win32") {
      const command = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize | ConvertTo-Json -Compress";
      const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { timeout: 8000, maxBuffer: 8e6, windowsHide: true });
      rows = JSON.parse(stdout).map(p => [p.ProcessId, p.ParentProcessId, p.WorkingSetSize]);
    } else {
      const { stdout } = await exec("ps", ["-eo", "pid=,ppid=,rss="], { timeout: 8000 });
      rows = stdout.trim().split("\n").map(line => { const [p, parent, rss] = line.trim().split(/\s+/).map(Number); return [p, parent, rss * 1024]; });
    }
    const ids = new Set([pid]);
    for (let changed = true; changed;) {
      changed = false;
      for (const [id, parent] of rows) if (ids.has(parent) && !ids.has(id)) { ids.add(id); changed = true; }
    }
    const found = rows.filter(([id]) => ids.has(id));
    return found.length ? found.reduce((sum, row) => sum + row[2], 0) : null;
  } catch { return null; }
}

async function windowsSampler() {
  const script = `
[Console]::WriteLine("READY")
$root = [int][Console]::ReadLine()
while ($true) {
  $p = Get-Process -Id $root -ErrorAction SilentlyContinue
  if (!$p) { break }
  [Console]::WriteLine($p.PeakWorkingSet64)
  $rows = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Select-Object ProcessId,ParentProcessId,PeakWorkingSetSize
  $ids = [System.Collections.Generic.HashSet[int]]::new()
  [void]$ids.Add($root)
  $changed = $true
  while ($changed) {
    $changed = $false
    foreach ($r in $rows) {
      if ($ids.Contains([int]$r.ParentProcessId) -and $ids.Add([int]$r.ProcessId)) { $changed = $true }
    }
  }
  $sum = 0L
  foreach ($r in $rows) { if ($ids.Contains([int]$r.ProcessId)) { $sum += [long]$r.PeakWorkingSetSize * 1024 } }
  if ($sum -gt 0) { [Console]::WriteLine($sum) }
  Start-Sleep -Milliseconds 150
}
`;
  const sampler = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  let peak = null, pending = "";
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { sampler.kill(); reject(new Error("RSS sampler startup timeout")); }, 10000);
    sampler.once("error", error => { clearTimeout(timer); reject(error); });
    sampler.once("exit", () => { clearTimeout(timer); reject(new Error("RSS sampler exited before readiness")); });
    sampler.stdout.on("data", data => {
      pending += data.toString();
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        if (line === "READY") { clearTimeout(timer); resolve(); }
        else if (/^\d+$/.test(line)) peak = Math.max(peak ?? 0, Number(line));
      }
    });
  });
  return { attach: pid => sampler.stdin.end(String(pid) + "\n"), stop: () => { sampler.kill(); return peak; } };
}

async function runProcess(tool, executable, args, cwd, env) {
  assertReadOnlyArgs(tool, args);
  const windows = process.platform === "win32" ? await windowsSampler() : null;
  const started = performance.now();
  const child = spawn(process.execPath, [executable, ...args], { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  if (windows && child.pid) windows.attach(child.pid);
  let stdout = "", stderr = "", peak = null, sampling = false, samplePromise = Promise.resolve();
  let stopped = false, failure;
  const sample = () => {
    if (sampling || stopped || !child.pid) return;
    sampling = true;
    samplePromise = rssTree(child.pid).then(n => { if (n !== null) peak = Math.max(peak ?? 0, n); }).finally(() => { sampling = false; });
  };
  if (!windows) sample();
  const interval = windows ? null : setInterval(sample, 1500);
  const timer = setTimeout(() => { failure = "Process timeout after 600 seconds"; child.kill(); }, 600000);
  child.stdout.on("data", data => { stdout += data; if (stdout.length > 128e6) { failure = "Output limit exceeded"; child.kill(); } });
  child.stderr.on("data", data => { stderr += data; if (stderr.length > 8e6) { failure = "Error output limit exceeded"; child.kill(); } });
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  }).finally(() => { stopped = true; clearInterval(interval); clearTimeout(timer); });
  const elapsed = performance.now() - started;
  await samplePromise;
  if (windows) peak = windows.stop();
  if (failure) throw new Error(failure);
  return { stdout, stderr, code, ms: elapsed, peak };
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function summarizeDiagnostics(diagnostics) {
  const byRule = {};
  for (const d of diagnostics) {
    const counts = byRule[d.rule] ??= { errors: 0, warnings: 0 };
    counts[d.severity === "error" ? "errors" : "warnings"]++;
  }
  return { errors: diagnostics.filter(d => d.severity === "error").length,
    warnings: diagnostics.filter(d => d.severity === "warning").length, byRule };
}

async function main() {
  const root = process.cwd();
  const arg = name => process.argv.find(a => a.startsWith("--" + name + "="))?.slice(name.length + 3);
  const tools = arg("tools-dir");
  if (!tools || !path.isAbsolute(tools)) throw new Error("Provide an absolute --tools-dir outside the repository");
  const relativeTools = path.relative(root, tools);
  if (!relativeTools.startsWith(".." + path.sep) && relativeTools !== ".." && !path.isAbsolute(relativeTools)) throw new Error("Tools must be outside repository");
  const selected = arg("scope") ?? "both";
  if (!["web", "mobile", "both"].includes(selected)) throw new Error("Invalid scope");
  const modules = path.join(tools, "node_modules");
  const binaries = {
    eslint: path.join(root, "node_modules/eslint/bin/eslint.js"),
    oxlint: path.join(modules, "oxlint/bin/oxlint"),
    biome: path.join(modules, "@biomejs/biome/bin/biome"),
    oxfmt: path.join(modules, "oxfmt/bin/oxfmt")
  };
  for (const binary of Object.values(binaries)) await fs.access(binary);
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "cleanmymap-lint-bench-"));
  const env = { ...process.env, PATH: path.join(modules, ".bin") + path.delimiter + process.env.PATH };
  const report = { node: process.version, method: "Serial chunks, identical explicit files; RSS sampled process-tree peak working sets, may miss short-lived children", scopes: {} };
  try {
    const biomeConfig = path.join(temp, "biome.json");
    await fs.writeFile(biomeConfig, JSON.stringify({ linter: { enabled: true, rules: { recommended: true } }, formatter: { enabled: false }, assist: { enabled: false }, files: { maxSize: 20971520 } }));
    report.ruleInventory = await inventory(root, binaries.oxlint, env);
    if (process.argv.includes("--inventory-only")) {
      console.log(JSON.stringify(report.ruleInventory, null, 2));
      return;
    }
    const tailwindConfig = path.join(temp, "oxfmt.json");
    const sorted = path.join(temp, "sorted.tsx"), unsorted = path.join(temp, "unsorted.tsx");
    await fs.writeFile(tailwindConfig, JSON.stringify({ sortTailwindcss: {
      stylesheet: path.join(root, "apps/web/src/app/globals.css"), functions: ["cn", "clsx", "cva"]
    } }));
    await fs.writeFile(sorted, 'export const Example = () => <div className="flex p-4 text-sm" />;\n');
    await fs.writeFile(unsorted, 'export const Example = () => <div className="text-sm p-4 flex" />;\n');
    const probe = async file => {
      const run = await runProcess("oxfmt", binaries.oxfmt, ["--check", "--config", tailwindConfig, file], root, env);
      if (run.code !== 0 && run.code !== 1) throw new Error("Tailwind probe failed: " + run.stderr);
      return run.code;
    };
    report.tailwindV4Probe = { sortedExit: await probe(sorted), unsortedExit: await probe(unsorted) };
    for (const scope of selected === "both" ? ["web", "mobile"] : [selected]) {
      const files = await collectFiles(root, scope);
      const cwd = path.join(root, "apps", scope);
      const chunks = chunkFiles(files.map(f => path.relative(cwd, path.join(root, f)).split(path.sep).join("/")));
      const result = { requestedFiles: files.length, chunks: chunks.length, tools: {} };
      report.scopes[scope] = result;
      let baseline = [];
      for (const tool of ["eslint", "oxlint", "biome", "oxfmt"]) {
        const runs = [];
        let firstDiagnostics = [], firstCounts = [], firstFormatted = [];
        for (let iteration = 0; iteration < 3; iteration++) {
          let elapsed = 0;
          let peak = null;
          const diagnostics = [], counts = [], formatted = [];
          for (const chunk of chunks) {
            const args = tool === "eslint" ? ["--config", "eslint.config.mjs", "--no-cache", "--format", "json", ...chunk]
              : tool === "oxlint" ? [...oxlintTypedArgs("mobile"), "-f", "json", ...chunk]
              : tool === "biome" ? ["lint", "--config-path", biomeConfig, "--reporter=json", "--max-diagnostics=none", ...chunk]
              : ["--check", ...chunk];
            const run = await runProcess(tool, binaries[tool], args, cwd, env);
            elapsed += run.ms;
            if (run.code !== 0 && run.code !== 1) throw new Error(tool + " failed: " + run.stderr.slice(0, 1200));
            if (run.peak !== null) peak = Math.max(peak ?? 0, run.peak);
            if (tool === "oxfmt") {
              const match = run.stdout.match(/Finished in .*? on (\d+) files?/);
              if (!match) throw new Error("Invalid Oxfmt output: " + run.stderr.slice(0, 500));
              counts.push(Number(match[1]));
              formatted.push(...run.stdout.split(/\r?\n/).filter(line => / \(\d+ms\)$/.test(line)));
            } else {
              const parsed = parseDiagnostics(tool, run.stdout, root, cwd);
              counts.push(parsed.files?.length ?? parsed.count);
              diagnostics.push(...parsed.diagnostics);
            }
          }
          runs.push({ ms: Math.round(elapsed), peakRssBytes: peak });
          if (iteration === 0) { firstDiagnostics = diagnostics; firstCounts = counts; firstFormatted = formatted; }
          if (iteration === 0 && runs[0].ms > 30000) break;
        }
        if (tool === "eslint") baseline = firstDiagnostics;
        result.tools[tool] = { runs, medianMs: median(runs.map(r => r.ms)),
          singleRunReason: runs.length === 1 ? "First run exceeded 30 seconds" : null,
          filesScanned: firstCounts.reduce((a, b) => a + b, 0),
          ...(tool === "oxfmt" ? { formatDifferences: firstFormatted.length, examples: firstFormatted.slice(0, 12) }
            : { ...summarizeDiagnostics(firstDiagnostics), ...(tool === "eslint" ? {} : {
              overlap: diagnosticOverlap(baseline, firstDiagnostics), ruleOverlap: ruleOverlap(baseline, firstDiagnostics, tool) }),
              examples: firstDiagnostics.slice(0, 12) }) };
        console.error(scope + " " + tool + " completed");
      }
    }
    console.log(JSON.stringify(report, null, 2));
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.stack ?? error.message); process.exitCode = 1; });
}
