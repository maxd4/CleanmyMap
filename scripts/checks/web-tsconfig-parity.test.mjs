import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createRequire } from "node:module";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const webRoot = path.join(repositoryRoot, "apps/web");
const requireWeb = createRequire(path.join(webRoot, "package.json"));
const ts = requireWeb("typescript");
const splitConfigs = [
  "tsconfig.runtime.json",
  "tsconfig.tests-app.json",
  "tsconfig.tests-components.json",
  "tsconfig.tests-lib.json",
  "tsconfig.tests-other.json",
];
const testConfigs = splitConfigs.filter((config) => config.startsWith("tsconfig.tests-"));

function parseConfig(root, configName) {
  const configPath = path.join(root, configName);
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(read.error, undefined, `${configName}: config should be readable`);
  let config = read.config;
  let inheritedOptions;
  if (configName !== "tsconfig.json") {
    const basePath = path.join(root, "tsconfig.json");
    const baseRead = ts.readConfigFile(basePath, ts.sys.readFile);
    assert.equal(baseRead.error, undefined, "base config should be readable");
    inheritedOptions = ts.parseJsonConfigFileContent(baseRead.config, ts.sys, root, undefined, basePath).options;
    config = {
      ...baseRead.config,
      ...read.config,
      compilerOptions: { ...baseRead.config.compilerOptions, ...read.config.compilerOptions },
      exclude: read.config.exclude ?? baseRead.config.exclude,
    };
  }
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root, inheritedOptions, configPath);
  assert.deepEqual(parsed.errors, [], `${configName}: config should parse without errors`);
  return {
    config: read.config,
    files: new Set(parsed.fileNames.map((file) => path.relative(root, file).replaceAll("\\", "/"))),
  };
}

function writeFixtureFile(root, relativePath, content = "export {};\n") {
  const file = path.join(root, relativePath);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

test("split Web tsconfigs cover exactly the base program and keep test groups disjoint", () => {
  const base = parseConfig(webRoot, "tsconfig.json").files;
  const groups = new Map(splitConfigs.map((config) => [config, parseConfig(webRoot, config)]));
  const split = new Set([...groups.values()].flatMap(({ files }) => [...files]));
  const missing = [...base].filter((file) => !split.has(file)).sort();
  const unexpected = [...split].filter((file) => !base.has(file)).sort();
  assert.deepEqual(missing, [], "no base-program file may be omitted by the split");
  assert.deepEqual(unexpected, [], "the split may not typecheck files outside the base program");

  const owners = new Map();
  for (const config of testConfigs) {
    for (const file of groups.get(config).files) {
      if (file.endsWith(".d.ts")) continue;
      const current = owners.get(file) ?? [];
      current.push(config);
      owners.set(file, current);
    }
  }
  const overlaps = [...owners].filter(([, configs]) => configs.length > 1);
  assert.deepEqual(overlaps, [], "non-declaration test files must have one test-program owner");
});

test("all test suffixes outside the specialized source groups belong to tests-other", (t) => {
  const fixture = mkdtempSync(path.join(os.tmpdir(), "cleanmymap-web-tsconfig-"));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  for (const configName of ["tsconfig.json", ...splitConfigs]) {
    writeFileSync(path.join(fixture, configName), readFileSync(path.join(webRoot, configName), "utf8"));
  }
  writeFixtureFile(fixture, "next-env.d.ts", "");

  const probes = new Map([
    ["scripts/foo.spec.ts", "tsconfig.tests-other.json"],
    ["scripts/foo-tsx.spec.tsx", "tsconfig.tests-other.json"],
    ["scripts/nested/foo.test.ts", "tsconfig.tests-other.json"],
    ["scripts/nested/foo-tsx.test.tsx", "tsconfig.tests-other.json"],
    ["supabase/foo.spec.ts", "tsconfig.tests-other.json"],
    ["src/app/foo.spec.ts", "tsconfig.tests-app.json"],
    ["src/components/foo.spec.tsx", "tsconfig.tests-components.json"],
    ["src/lib/foo.test.ts", "tsconfig.tests-lib.json"],
  ]);
  for (const file of probes.keys()) writeFixtureFile(fixture, file);

  const programs = new Map(splitConfigs.map((config) => [config, parseConfig(fixture, config).files]));
  for (const [file, expectedOwner] of probes) {
    const owners = [...programs].filter(([, files]) => files.has(file)).map(([config]) => config);
    assert.deepEqual(owners, [expectedOwner], `${file} should be selected once by ${expectedOwner}`);
    assert.equal(programs.get("tsconfig.runtime.json").has(file), false, `${file} must stay out of runtime`);
  }
});

test("test programs receive generated declarations while runtime owns generated Next TS modules", (t) => {
  const runtime = parseConfig(webRoot, "tsconfig.runtime.json").config;
  assert.ok(runtime.include.includes(".next/types/**/*.ts"));
  assert.ok(runtime.include.includes(".next/dev/types/**/*.ts"));
  const nextEnvPath = path.join(webRoot, "next-env.d.ts");
  if (existsSync(nextEnvPath)) {
    const nextEnv = readFileSync(nextEnvPath, "utf8");
    assert.match(nextEnv, /import\s+["']\.\/\.next\/types\/routes\.d\.ts["']/);
    assert.match(nextEnv, /import\s+["']\.\/\.next\/types\/root-params\.d\.ts["']/);
  }
  for (const configName of testConfigs) {
    const { config } = parseConfig(webRoot, configName);
    assert.ok(config.include.includes("next-env.d.ts"), `${configName} includes Next route declarations`);
    assert.ok(config.include.includes("**/*.d.ts"), `${configName} includes generated declaration files`);
    assert.equal(config.include.some((entry) => entry === ".next/types/**/*.ts" || entry === ".next/dev/types/**/*.ts"), false);
  }

  const fixture = mkdtempSync(path.join(os.tmpdir(), "cleanmymap-web-tsconfig-no-next-env-"));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  for (const configName of ["tsconfig.json", ...splitConfigs]) {
    writeFileSync(path.join(fixture, configName), readFileSync(path.join(webRoot, configName), "utf8"));
  }
  assert.equal(existsSync(path.join(fixture, "next-env.d.ts")), false);
  for (const configName of ["tsconfig.runtime.json", ...testConfigs]) {
    const { config, error } = ts.readConfigFile(path.join(fixture, configName), ts.sys.readFile);
    assert.equal(error, undefined, `${configName} remains readable before Next typegen`);
    assert.ok(config.include.length > 0, `${configName} keeps its include contract before Next typegen`);
  }
});
