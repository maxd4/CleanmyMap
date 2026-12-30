import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import yaml from "js-yaml";

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const webPackageJson = JSON.parse(readFileSync("apps/web/package.json", "utf8"));
const mobilePackageJson = JSON.parse(readFileSync("apps/mobile/package.json", "utf8"));
const lockfile = JSON.parse(readFileSync("package-lock.json", "utf8"));
const dependabot = yaml.load(readFileSync(".github/dependabot.yml", "utf8"));
const rootLockPackage = lockfile.packages[""];

test("keeps the Linux Rolldown binding optional and platform-restricted", () => {
  const packageName = "@rolldown/binding-linux-x64-gnu";
  const packageEntry = lockfile.packages[`node_modules/${packageName}`];

  assert.equal(packageJson.optionalDependencies[packageName], "1.2.14");
  assert.equal(rootLockPackage.optionalDependencies[packageName], "1.2.14");
  assert.equal(rootLockPackage.dependencies?.[packageName], undefined);
  assert.equal(packageEntry.version, "1.2.14");
  assert.equal(packageEntry.optional, true);
  assert.deepEqual(packageEntry.os, ["linux"]);
  assert.deepEqual(packageEntry.cpu, ["x64"]);
});

test("keeps the three dependency surfaces on their selected compatible versions", () => {
  assert.equal(webPackageJson.dependencies["@clerk/nextjs"], "7.10.9");
  assert.equal(webPackageJson.dependencies["@sentry/nextjs"], "11.13.0");
  assert.equal(webPackageJson.dependencies.next, "16.5.3");
  assert.equal(webPackageJson.devDependencies["eslint-config-next"], "16.5.3");
  assert.equal(webPackageJson.dependencies.resend, "^6.38.1");
  assert.equal(packageJson.devDependencies["@clerk/testing"], "2.3.0");
  assert.equal(packageJson.devDependencies.playwright, "^1.65.1");
  assert.equal(packageJson.devDependencies.knip, "6.45.1");
  assert.equal(mobilePackageJson.devDependencies["typescript-eslint"], "8.73.0");

  assert.equal(rootLockPackage.devDependencies["@clerk/testing"], packageJson.devDependencies["@clerk/testing"]);
  assert.equal(rootLockPackage.devDependencies.playwright, packageJson.devDependencies.playwright);
  assert.equal(rootLockPackage.devDependencies.knip, packageJson.devDependencies.knip);
  assert.equal(rootLockPackage.devDependencies["@playwright/test"], packageJson.devDependencies["@playwright/test"]);
  assert.equal(lockfile.packages["node_modules/@clerk/testing"].version, "2.3.0");
  assert.equal(lockfile.packages["node_modules/@clerk/nextjs"].version, "7.10.9");
  assert.equal(lockfile.packages["node_modules/@playwright/test"].version, "1.65.2");
  assert.equal(lockfile.packages["node_modules/playwright"].version, "1.65.2");
  assert.equal(lockfile.packages["node_modules/knip"].version, "6.45.1");
  assert.equal(lockfile.packages["node_modules/typescript-eslint"].version, "8.73.0");
  assert.equal(lockfile.packages["node_modules/@sentry/nextjs"].version, "11.13.0");
  assert.equal(lockfile.packages["node_modules/next"].version, "16.5.3");
  assert.equal(lockfile.packages["node_modules/eslint-config-next"].version, "16.5.3");
  assert.equal(lockfile.packages["node_modules/@next/eslint-plugin-next"].version, "16.5.3");
  assert.equal(lockfile.packages["node_modules/resend"].version, "6.41.0");
});

test("groups Next.js runtime and ESLint updates together without broad tooling capture", () => {
  const npmGroups = dependabot.updates.find((update) => update["package-ecosystem"] === "npm").groups;
  const groupNames = Object.keys(npmGroups);
  const nextGroup = npmGroups["npm-web-nextjs"];

  assert.ok(groupNames.indexOf("npm-web-nextjs") < groupNames.indexOf("npm-web-runtime"));
  assert.ok(groupNames.indexOf("npm-web-nextjs") < groupNames.indexOf("npm-tooling"));
  assert.equal(nextGroup["applies-to"], "version-updates");
  assert.deepEqual(nextGroup["update-types"], ["patch", "minor"]);
  assert.deepEqual(nextGroup.patterns, ["next", "eslint-config-next", "@next/*"]);
  assert.equal(npmGroups["npm-web-runtime"].patterns.includes("next"), false);
  assert.deepEqual(npmGroups["npm-tooling"]["exclude-patterns"], ["eslint-config-next"]);
  assert.deepEqual(npmGroups["npm-security-updates"].patterns, ["*"]);
});
