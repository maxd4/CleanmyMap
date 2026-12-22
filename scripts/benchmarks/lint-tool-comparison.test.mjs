import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { assertReadOnlyArgs, chunkFiles, collectFiles, diagnosticOverlap, median, oxRuleName, parityMatrix, parseDiagnostics } from "./lint-tool-comparison.mjs";
import { oxlintTypedArgs, webTypedRules } from "./lint-tool-comparison.mjs";
import { parseTypedOptions, selectTypedDiagnostics, typedExitCode, typedSarif } from "./lint-typed-oxlint.mjs";

test("le profil typé limite Web aux trois règles et conserve le profil Mobile", () => {
  assert.equal(parseTypedOptions([]).scope, "all");
  for (const scope of ["web", "mobile", "all"]) assert.equal(parseTypedOptions([`--scope=${scope}`]).scope, scope);
  assert.throws(() => parseTypedOptions(["--scope=both"]), /Scope/);
  assert.throws(() => parseTypedOptions(["--fix"]), /Unknown/);
  assert.throws(() => parseTypedOptions(["--sarif=source.ts"]), /extension/);
  assert.throws(() => parseTypedOptions(["--tools-dir=relative"]), /absolute/);
  assert.deepEqual(parseTypedOptions(["--scope=web", "--strict", "--json", "--sarif=out.sarif"]),
    { scope: "web", strict: true, json: true, sarif: "out.sarif" });
  assert.throws(() => oxlintTypedArgs("all"), /Unknown/);
  const webArgs = oxlintTypedArgs("web");
  assert.ok(webArgs.includes("--type-aware"));
  assert.ok(webArgs.includes("all"));
  assert.deepEqual(webArgs.filter((_, i) => webArgs[i - 1] === "-D"), webTypedRules);
  const mobileArgs = oxlintTypedArgs("mobile");
  assert.ok(mobileArgs.includes("--type-aware") && mobileArgs.includes("--react-plugin"));
  assert.ok(mobileArgs.includes("typescript/no-for-in-array"));
  assertReadOnlyArgs("oxlint", webArgs);
  assertReadOnlyArgs("oxlint", mobileArgs);
  const diagnostics = [{ rule: webTypedRules[0] }, { rule: "eslint/no-eval" }];
  assert.deepEqual(selectTypedDiagnostics("web", diagnostics), diagnostics.slice(0, 1));
  assert.deepEqual(selectTypedDiagnostics("mobile", diagnostics), diagnostics);
  assert.throws(() => selectTypedDiagnostics("all", diagnostics), /Unknown/);
});

test("le mode strict et le SARIF reflètent les findings sélectionnés", () => {
  const findings = [{ rule: webTypedRules[0], file: "apps/web/src/a b.ts", line: 4, column: 2, severity: "warning", message: "Promise ignored" }];
  assert.equal(typedExitCode(findings, false), 0);
  assert.equal(typedExitCode(findings, true), 1);
  assert.equal(typedExitCode([], true), 0);
  const sarif = typedSarif(findings);
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0].results[0].ruleId, webTypedRules[0]);
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, "apps/web/src/a%20b.ts");
  assert.deepEqual(typedSarif([]).runs[0].results, []);
});

test("la commande Mobile conserve les sources et distingue diagnostics, strict et erreurs", async () => {
  const { mkdtemp, mkdir, writeFile, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { fileURLToPath } = await import("node:url");
  const run = promisify(execFile);
  const directory = await mkdtemp(path.join(tmpdir(), "typed-oxlint-test-"));
  const binary = path.join(directory, "node_modules/oxlint/bin/oxlint");
  const script = fileURLToPath(new URL("./lint-typed-oxlint.mjs", import.meta.url));
  const sarif = path.join(directory, "report.sarif");
  const args = [script, "--scope=mobile", `--tools-dir=${directory}`];
  try {
    await mkdir(path.dirname(binary), { recursive: true });
    await writeFile(binary, `
      if (process.env.INVALID_OXLINT) { console.log("{}"); process.exit(0); }
      if (!process.argv.includes("mobile-app.tsx")) { console.log(JSON.stringify({ number_of_files: 0, diagnostics: [] })); process.exit(0); }
      console.log(JSON.stringify({ number_of_files: 1, diagnostics: [{ filename: "mobile-app.tsx", code: "typescript(no-floating-promises)", severity: "error", message: "Promise ignored", labels: [{ span: { line: 2, column: 3 } }] }] }));
      process.exitCode = 1;
    `);
    const report = JSON.parse((await run(process.execPath, [...args, "--json"])).stdout);
    assert.equal(report.scope, "mobile");
    assert.equal(report.findingCount, 1);
    assert.equal(report.findings[0].rule, "typescript/no-floating-promises");
    assert.equal(report.findings[0].file, "apps/mobile/mobile-app.tsx");
    await assert.rejects(run(process.execPath, [...args, "--strict", `--sarif=${sarif}`]), error => error.code === 1);
    assert.equal(JSON.parse(await readFile(sarif, "utf8")).runs[0].results[0].ruleId, "typescript/no-floating-promises");
    await assert.rejects(run(process.execPath, [...args, `--sarif=${sarif}`]), error => error.code === 2);
    await assert.rejects(run(process.execPath, args, { env: { ...process.env, INVALID_OXLINT: "1" } }), error => error.code === 2);
    const npm = path.join(directory, "npm-stub.cjs");
    const installed = path.join(directory, "install-location.txt");
    await writeFile(npm, `
      const fs = require("node:fs"), path = require("node:path");
      if (process.env.FAIL_INSTALL) process.exit(1);
      fs.writeFileSync(process.env.INSTALL_LOCATION, process.cwd());
      const target = path.join(process.cwd(), "node_modules/oxlint/bin/oxlint");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(process.env.STUB_BINARY, target);
    `);
    const env = { ...process.env, npm_execpath: npm, INSTALL_LOCATION: installed, STUB_BINARY: binary };
    const automatic = JSON.parse((await run(process.execPath, [script, "--scope=mobile", "--json"], { env })).stdout);
    assert.equal(automatic.findingCount, 1);
    const temporaryTools = await readFile(installed, "utf8");
    assert.notEqual(temporaryTools, directory);
    const { access } = await import("node:fs/promises");
    await assert.rejects(access(temporaryTools));
    await assert.rejects(run(process.execPath, [script, "--scope=mobile"], { env: { ...env, FAIL_INSTALL: "1" } }),
      error => error.code === 2 && /installation blocked/.test(error.stderr));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("refuse les modes d’écriture et exige le contrôle Oxfmt", () => {
  for (const arg of ["--fix", "--fix-suggestions", "--write", "--apply", "-w"]) {
    assert.throws(() => assertReadOnlyArgs("eslint", [arg]), /Write/);
  }
  assert.throws(() => assertReadOnlyArgs("oxfmt", ["src"]), /check/);
  assert.doesNotThrow(() => assertReadOnlyArgs("oxfmt", ["--check", "src"]));
});

test("découpe sans perte et borne les arguments", () => {
  assert.deepEqual(chunkFiles(["abc", "def", "ghi"], 12), [["abc", "def"], ["ghi"]]);
  assert.throws(() => chunkFiles(["abcdef"], 5), /Path/);
  assert.equal(median([9, 1, 3]), 3);
  assert.equal(median([]), null);
});

test("normalise les diagnostics et rejette une sortie invalide", () => {
  const root = path.resolve("example");
  const eslint = parseDiagnostics("eslint", JSON.stringify([{ filePath: path.join(root, "a.ts"),
    messages: [{ ruleId: "eqeqeq", severity: 2, line: 4 }] }]), root);
  const ox = parseDiagnostics("oxlint", JSON.stringify({ number_of_files: 1,
    diagnostics: [{ filename: "a.ts", code: "eslint(eqeqeq)", severity: "error", labels: [{ span: { line: 4 } }] }] }), root);
  assert.equal(ox.diagnostics[0].file, "a.ts");
  assert.deepEqual(diagnosticOverlap(eslint.diagnostics, ox.diagnostics),
    { sharedLocations: 1, eslintOnlyLocations: 0, candidateOnlyLocations: 0 });
  assert.throws(() => parseDiagnostics("oxlint", "{}"), /Invalid/);
  const biome = parseDiagnostics("biome", JSON.stringify({ summary: { unchanged: 1, changed: 0 },
    diagnostics: [{ category: "lint/suspicious/noDoubleEquals", severity: "warning",
      location: { path: "a.ts", start: { line: 2 } } }] }), root);
  assert.equal(biome.diagnostics[0].line, 2);
});

test("une règle de nom voisin ne prouve pas une équivalence", () => {
  assert.equal(oxRuleName("@typescript-eslint/no-floating-promises"), "typescript/no-floating-promises");
  assert.equal(oxRuleName("react-hooks/set-state-in-effect"), "react/set-state-in-effect");
  assert.equal(oxRuleName("sonarjs/no-ignored-return"), null);
  const matrix = parityMatrix(["no-eval", "eqeqeq", "missing"], new Set(["eslint/no-eval", "eslint/eqeqeq"]),
    { "no-eval": "eslint/no-eval", eqeqeq: "eslint/eqeqeq", missing: "eslint/missing" });
  assert.deepEqual(matrix.map(row => row.status), ["COUVERTE", "PARTIELLE", "ABSENTE"]);
  assert.equal(oxRuleName("@next/next/no-img-element"), "nextjs/no-img-element");
  assert.equal(oxRuleName("react/jsx-key"), "react/jsx-key");
  assert.equal(oxRuleName("eqeqeq"), "eslint/eqeqeq");
});

test("les fichiers ignorés et diagnostics incomplets restent distincts", () => {
  const root = path.resolve("example");
  const parsed = parseDiagnostics("eslint", JSON.stringify([
    { filePath: path.join(root, "ignored.ts"), messages: [{ message: "File ignored by default", severity: 1 }] },
    { filePath: path.join(root, "bad.ts"), messages: [{ message: "Parse error", severity: 2 }] }
  ]), root);
  assert.deepEqual(parsed.files, ["bad.ts"]);
  assert.equal(parsed.diagnostics[0].rule, "parse");
  assert.equal(parsed.diagnostics[0].line, 0);
  assert.throws(() => parseDiagnostics("eslint", "{}", root), /Invalid/);
  assert.throws(() => parseDiagnostics("biome", "{}", root), /Invalid/);
  assert.throws(() => parseDiagnostics("other", "{}", root), /Unknown/);
});

test("la collecte borne le périmètre et exclut les dépendances", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const root = await mkdtemp(path.join(tmpdir(), "lint-collect-test-"));
  try {
    for (const dir of ["apps/mobile/node_modules", "apps/mobile/features"]) await mkdir(path.join(root, dir), { recursive: true });
    for (const file of ["apps/mobile/mobile-app.tsx", "apps/mobile/features/service.ts", "apps/mobile/node_modules/dependency.js",
      "apps/mobile/eslint.config.mjs", "apps/mobile/notes.md"]) await writeFile(path.join(root, file), "");
    assert.deepEqual(await collectFiles(root, "mobile"), ["apps/mobile/features/service.ts", "apps/mobile/mobile-app.tsx"]);
    await assert.rejects(collectFiles(root, "unknown"), /Unknown/);
    assert.deepEqual(chunkFiles([]), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("le banc isolé conserve les sources et distingue diagnostics et formatage", async () => {
  const { mkdtemp, mkdir, writeFile, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { fileURLToPath } = await import("node:url");
  const directory = await mkdtemp(path.join(tmpdir(), "lint-comparison-test-"));
  const root = path.join(directory, "repo"), tools = path.join(directory, "tools");
  const script = fileURLToPath(new URL("./lint-tool-comparison.mjs", import.meta.url));
  try {
    for (const dir of ["apps/web/src/app", "apps/mobile"]) await mkdir(path.join(root, dir), { recursive: true });
    for (const dir of ["oxlint/bin", "@biomejs/biome/bin", "oxfmt/bin"]) await mkdir(path.join(tools, "node_modules", dir), { recursive: true });
    await mkdir(path.join(root, "node_modules/eslint/bin"), { recursive: true });
    for (const scope of ["web", "mobile"]) await writeFile(path.join(root, "apps", scope, "eslint.config.mjs"), 'export default [{ files: ["**/*.tsx"], rules: {} }];');
    const source = path.join(root, "apps/mobile/mobile-app.tsx");
    await writeFile(source, "export const value = 1;\n");
    const stub = `
const args = process.argv.slice(2);
const files = args.filter(a => /\\.(tsx|ts|jsx|js|mjs|cjs)$/.test(a));
if (process.argv[1].includes("eslint")) {
  const paths = args.slice(args.indexOf("json") + 1);
  console.log(JSON.stringify(paths.map(file => ({ filePath: require("node:path").resolve(file), messages: [{ ruleId: "no-eval", severity: 2, line: 1 }] }))));
} else if (process.argv[1].includes("oxlint")) {
  if (args.includes("--rules")) console.log("✅ eslint no-eval");
  else console.log(JSON.stringify({ number_of_files: files.length, diagnostics: files.map(filename => ({ filename, code: "eslint(no-eval)", severity: "error", labels: [{ span: { line: 1 } }] })) }));
} else if (process.argv[1].includes("biome")) {
  console.log(JSON.stringify({ summary: { unchanged: files.length, changed: 0 }, diagnostics: files.map(file => ({ severity: "error", category: "lint/security/noGlobalEval", location: { path: file, start: { line: 1 } } })) }));
} else {
  console.log("Finished in 1ms on " + files.length + " files.");
  if (args.some(arg => arg.endsWith("unsorted.tsx"))) process.exitCode = 1;
}
`;
    for (const bin of ["oxlint/bin/oxlint", "@biomejs/biome/bin/biome", "oxfmt/bin/oxfmt"]) {
      await writeFile(path.join(tools, "node_modules", bin), stub);
    }
    await writeFile(path.join(root, "node_modules/eslint/bin/eslint.js"), stub);
    const { stdout } = await promisify(execFile)(process.execPath, [script, "--tools-dir=" + tools, "--scope=mobile"],
      { cwd: root, timeout: 120000, maxBuffer: 8e6 });
    const report = JSON.parse(stdout);
    assert.equal(report.scopes.mobile.requestedFiles, 1);
    assert.equal(report.scopes.mobile.tools.oxlint.errors, 1);
    assert.equal(report.scopes.mobile.tools.eslint.errors, 1);
    assert.equal(report.scopes.mobile.tools.oxlint.ruleOverlap.sharedRuleLocations, 1);
    assert.equal(report.scopes.mobile.tools.biome.ruleOverlap.sharedRuleLocations, 1);
    assert.equal(report.scopes.mobile.tools.oxfmt.formatDifferences, 0);
    assert.deepEqual(report.tailwindV4Probe, { sortedExit: 0, unsortedExit: 1 });
    assert.equal(await readFile(source, "utf8"), "export const value = 1;\n");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
