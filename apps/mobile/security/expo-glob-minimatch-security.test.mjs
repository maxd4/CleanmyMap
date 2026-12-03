import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(mobileRoot, "../..");
const rootRequire = createRequire(path.join(repositoryRoot, "package.json"));

test("pins the Expo and Sentry glob/minimatch chains to patched versions", () => {
  const rootPackage = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "package.json"), "utf8"));
  const lockfile = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "package-lock.json"), "utf8"));

  assert.deepEqual(rootPackage.overrides.glob, {
    ".": "^14.0.6",
    minimatch: "^11.0.8",
  });
  assert.equal(rootPackage.overrides["@expo/fingerprint"].minimatch, "10.2.6");
  assert.equal(rootPackage.overrides["minimatch@^3.0.0"], "3.1.5");
  assert.equal(rootPackage.overrides["minimatch@^10.0.0"], "10.2.6");
  assert.equal(rootPackage.overrides["minimatch@^11.0.0"], "11.0.10");
  assert.equal(lockfile.packages["node_modules/glob"].version, "14.0.7");
  const rootMinimatchVersion = lockfile.packages["node_modules/minimatch"].version;
  assert.ok(rootMinimatchVersion === "3.1.5" || Number(rootMinimatchVersion.split(".")[2]) >= 8);

  for (const [packagePath, packageInfo] of Object.entries(lockfile.packages)) {
    if (packagePath === "node_modules/glob" || packagePath.endsWith("/node_modules/glob")) {
      assert.match(packageInfo.version, /^14\.0\.[6-9]\d*$/, packagePath);
    }
    if (packagePath === "node_modules/minimatch" || packagePath.endsWith("/node_modules/minimatch")) {
      const isLegacyEslintConsumer = packagePath === "node_modules/minimatch"
        || /^node_modules\/(eslint-plugin-(import|jsx-a11y|react)|eslint|@eslint\/(config-array|eslintrc))\/node_modules\/minimatch$/.test(packagePath);
      const isExpoFingerprint = packagePath === "node_modules/@expo/fingerprint/node_modules/minimatch";
      if (isLegacyEslintConsumer) {
        assert.equal(packageInfo.version, "3.1.5", packagePath);
      } else if (isExpoFingerprint) {
        assert.equal(packageInfo.version, "10.2.6", packagePath);
      } else if (packageInfo.version.startsWith("10.")) {
        assert.equal(packageInfo.version, "10.2.6", packagePath);
      } else {
        assert.ok(Number(packageInfo.version.split(".")[2]) >= 8, packagePath);
      }
    }
  }

  const consumers = [
    "@expo/cli",
    "@expo/config",
    "@expo/config-plugins",
    "@expo/fingerprint",
    "@expo/metro-config",
    "@sentry/bundler-plugins",
  ];
  for (const consumer of consumers) {
    const consumerPkg = rootRequire.resolve(`${consumer}/package.json`);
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
  assert.equal(JSON.parse(fs.readFileSync(fingerprintMinimatchPath, "utf8")).version, "10.2.6");
  assert.equal(lockfile.packages["node_modules/ws"].version, "8.23.0");
  assert.equal(lockfile.packages["node_modules/react-native/node_modules/ws"].version, "7.5.14");
});
