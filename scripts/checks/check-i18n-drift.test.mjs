import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { analyzeI18nDrift } from "./check-i18n-drift.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("./check-i18n-drift.mjs", import.meta.url));

function makeFixture(t, { fr, en, components = "", testSource = "" }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "i18n drift "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const localeDirectory = path.join(root, "apps/web/src/locales");
  const componentDirectory = path.join(root, "apps/web/src/components");
  fs.mkdirSync(localeDirectory, { recursive: true });
  fs.writeFileSync(path.join(localeDirectory, "fr.json"), JSON.stringify(fr), "utf8");
  fs.writeFileSync(path.join(localeDirectory, "en.json"), JSON.stringify(en), "utf8");
  if (components || testSource) fs.mkdirSync(componentDirectory, { recursive: true });
  if (components) fs.writeFileSync(path.join(componentDirectory, "copy.tsx"), components, "utf8");
  if (testSource) fs.writeFileSync(path.join(componentDirectory, "copy.test.tsx"), testSource, "utf8");
  return root;
}

test("reports only one-sided structured translation keys", (t) => {
  const root = makeFixture(t, {
    fr: { common: { save: "Enregistrer", cancel: "Annuler" }, frOnly: "Présent" },
    en: { common: { save: "Save", remove: "Remove" }, enOnly: "Present" },
  });
  const report = analyzeI18nDrift(root);
  assert.deepEqual(report.parity.findings.map((finding) => [finding.rule, finding.key]), [
    ["MISSING_IN_EN", "common.cancel"],
    ["MISSING_IN_FR", "common.remove"],
    ["MISSING_IN_FR", "enOnly"],
    ["MISSING_IN_EN", "frOnly"],
  ]);
});

test("does not report structurally paired keys or corrected French UI copy, and skips tests", (t) => {
  const root = makeFixture(t, {
    fr: { common: { region: "de sa région", same: "d’une même région" } },
    en: { common: { region: "from its region", same: "from the same region" } },
    components: `export const copy = ["de sa région", "d’une même région"];\n`,
    testSource: `expect("de son région").toBe("de son région");\n`,
  });
  const report = analyzeI18nDrift(root);
  assert.equal(report.parity.findingCount, 0);
  assert.equal(report.frenchGrammar.findingCount, 0);
});

test("detects recurring French grammar errors in UI code and locale values, but not in tests", (t) => {
  const root = makeFixture(t, {
    fr: { region: "de son région", same: "d'un même région" },
    en: { region: "from its region", same: "from the same region" },
    components: `export const copy = ["de son région", "d’un même région"];\n`,
    testSource: `expect("de son région").toBe("de son région");\n`,
  });
  const report = analyzeI18nDrift(root);
  assert.equal(report.parity.findingCount, 0);
  assert.equal(report.frenchGrammar.findingCount, 4);
  assert.ok(report.frenchGrammar.findings.every((finding) => !finding.file.endsWith(".test.tsx")));
  assert.deepEqual(new Set(report.frenchGrammar.findings.map((finding) => finding.expected)), new Set(["de sa région", "d’une même région"]));
});

test("runs the JSON CLI from the repository path containing spaces", () => {
  const stdout = execFileSync(process.execPath, [SCRIPT_PATH, "--json"], {
    cwd: path.dirname(SCRIPT_PATH),
    encoding: "utf8",
    timeout: 10000,
  });
  const report = JSON.parse(stdout);
  assert.equal(report.schemaVersion, 1);
  assert.equal(typeof report.parity.findingCount, "number");
});
