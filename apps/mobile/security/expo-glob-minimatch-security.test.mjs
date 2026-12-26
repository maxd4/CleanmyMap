import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(mobileRoot, "../..");
const rootRequire = createRequire(path.join(repositoryRoot, "package.json"));

function assertGlobVersions(lockfile) {
  for (const [packagePath, packageInfo] of Object.entries(lockfile.packages)) {
    if (packagePath === "node_modules/glob" || packagePath.endsWith("/node_modules/glob")) {
      assert.match(packageInfo.version, /^14\.0\.[6-9]\d*$/, packagePath);
    }
    if (packagePath === "node_modules/minimatch" || packagePath.endsWith("/node_modules/minimatch")) {
      const isLegacyEslintConsumer = packagePath === "node_modules/minimatch"
        || /^node_modules\/(eslint-plugin-(import|jsx-a11y|react)|eslint|@eslint\/(config-array|eslintrc))\/node_modules\/minimatch$/.test(packagePath);
      const isExpoFingerprint = packagePath === "node_modules/@expo/fingerprint/node_modules/minimatch";
      if (isExpoFingerprint) {
        assert.equal(packageInfo.version, "11.0.10", packagePath);
      } else if (isLegacyEslintConsumer) {
        assert.equal(packageInfo.version, "3.1.5", packagePath);
      } else {
        assert.equal(packageInfo.version, "11.0.10", packagePath);
      }
    }
  }
}

function assertWebSocketVersions(lockfile) {
  assert.equal(lockfile.packages["node_modules/ws"].version, "8.23.0");
  assert.equal(lockfile.packages["node_modules/react-native/node_modules/ws"].version, "7.5.14");
  for (const [packagePath, packageInfo] of Object.entries(lockfile.packages)) {
    if (packagePath === "node_modules/ws" || packagePath.endsWith("/node_modules/ws")) {
      assert.ok(["7.5.14", "8.23.0"].includes(packageInfo.version), `${packagePath} resolved ${packageInfo.version}`);
    }
  }
}

test("pins the Expo and Sentry glob/minimatch chains to patched versions", async () => {
  const rootPackage = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "package.json"), "utf8"));
  const lockfile = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "package-lock.json"), "utf8"));

  assert.deepEqual(rootPackage.overrides.glob, {
    ".": "^14.0.6",
    minimatch: "^11.0.8",
  });
  assert.equal(rootPackage.overrides.minimatch, "11.0.10");
  assert.equal(rootPackage.overrides["minimatch@^3.0.0"]["."], "3.1.5");
  assert.equal(rootPackage.overrides["minimatch@^3.0.0"]["brace-expansion"], "1.1.21");
  assert.equal(rootPackage.overrides["@stryker-mutator/core@10.1.1"].minimatch, "11.0.10");
  assert.equal(rootPackage.overrides["test-exclude@8.0.0"].minimatch, "11.0.10");
  assert.equal(rootPackage.overrides["minimatch@^11.0.0"], "11.0.10");
  assert.equal(lockfile.packages["node_modules/glob"].version, "14.0.7");
  assert.equal(lockfile.packages["node_modules/minimatch/node_modules/brace-expansion"].version, "1.1.21");
  const viemPackagePath = rootRequire.resolve("viem/package.json");
  const viemRequire = createRequire(viemPackagePath);
  const viemWsPath = viemRequire.resolve("ws/package.json");
  assert.equal(JSON.parse(fs.readFileSync(viemWsPath, "utf8")).version, "8.23.0");
  const viemWsLockPath = path.relative(repositoryRoot, path.dirname(viemWsPath)).split(path.sep).join("/");
  assert.equal(lockfile.packages[viemWsLockPath].version, "8.23.0");
  const rootMinimatchVersion = lockfile.packages["node_modules/minimatch"].version;
  assert.ok(rootMinimatchVersion === "3.1.5" || Number(rootMinimatchVersion.split(".")[2]) >= 8);
  const legacyMinimatchPath = rootRequire.resolve("minimatch/package.json");
  const legacyMinimatchRequire = createRequire(legacyMinimatchPath);
  assert.equal(JSON.parse(fs.readFileSync(legacyMinimatchRequire.resolve("brace-expansion/package.json"), "utf8")).version, "1.1.21");

  assertGlobVersions(lockfile);

  const consumers = [
    "@expo/cli",
    "@expo/config",
    "@expo/config-plugins",
    "@expo/fingerprint",
    "@expo/metro-config",
    "@sentry/bundler-plugins",
  ];
  const expoRequire = createRequire(rootRequire.resolve("expo/package.json"));
  for (const consumer of consumers) {
    let consumerPkg;
    try {
      consumerPkg = rootRequire.resolve(`${consumer}/package.json`);
    } catch {
      consumerPkg = expoRequire.resolve(`${consumer}/package.json`);
    }
    const consumerRequire = createRequire(consumerPkg);
    const globPkgPath = consumerRequire.resolve("glob/package.json");
    const globPkg = JSON.parse(fs.readFileSync(globPkgPath, "utf8"));
    assert.equal(globPkg.version, "14.0.7", `${consumer} -> glob`);

    const globRequire = createRequire(globPkgPath);
    const minimatchPkg = JSON.parse(fs.readFileSync(globRequire.resolve("minimatch/package.json"), "utf8"));
    assert.ok(Number(minimatchPkg.version.split(".")[2]) >= 8, `${consumer} -> glob -> minimatch`);
  }

  const fingerprintPackage = rootRequire.resolve("@expo/fingerprint/package.json");
  const fingerprintRequire = createRequire(fingerprintPackage);
  const fingerprintMinimatchPath = fingerprintRequire.resolve("minimatch/package.json");
  assert.equal(JSON.parse(fs.readFileSync(fingerprintMinimatchPath, "utf8")).version, "11.0.10");
  const fingerprint = fingerprintRequire(".");
  const { isIgnoredPath, isIgnoredPathWithMatchObjects } = fingerprintRequire("./build/utils/Path.js");
  const strykerPackage = rootRequire.resolve("@stryker-mutator/core/package.json");
  const strykerRequire = createRequire(strykerPackage);
  const minimatch11 = strykerRequire("minimatch");
  assert.equal(JSON.parse(fs.readFileSync(strykerRequire.resolve("minimatch/package.json"), "utf8")).version, "11.0.10");
  const minimatch11IgnoreObjects = fingerprint.DEFAULT_IGNORE_PATHS.map((pattern) => new minimatch11.Minimatch(pattern, { dot: true }));
  assert.equal(isIgnoredPath("apps/mobile/android/build/outputs/app.apk", fingerprint.DEFAULT_IGNORE_PATHS), true);
  assert.equal(isIgnoredPath("apps/mobile/src/index.ts", fingerprint.DEFAULT_IGNORE_PATHS), false);
  const fingerprintResult = await fingerprint.createFingerprintAsync(mobileRoot);
  assert.match(fingerprintResult.hash, /^[a-f0-9]{40}$/);
  assert.ok(fingerprintResult.sources.length > 0);
  const projectFiles = [];
  const collectProjectFiles = (directory, relativeDirectory = "") => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const relativePath = path.posix.join(relativeDirectory, entry.name);
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) collectProjectFiles(absolutePath, relativePath);
      else if (entry.isFile()) projectFiles.push(path.posix.join("apps/mobile", relativePath));
    }
  };
  collectProjectFiles(mobileRoot);
  for (const projectFile of projectFiles) {
    assert.equal(
      isIgnoredPath(projectFile, fingerprint.DEFAULT_IGNORE_PATHS),
      isIgnoredPathWithMatchObjects(projectFile, minimatch11IgnoreObjects),
      `Expo Fingerprint ignore decision changed for ${projectFile}`,
    );
  }
  assertWebSocketVersions(lockfile);
});
