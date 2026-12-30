import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const reportContractAssertion = require(resolve(root, "assertions/report-contract.js"));

async function readJsonCompatibleYaml(relativePath, hasSchemaComment = false) {
  const raw = await readFile(resolve(root, relativePath), "utf8");
  const json = hasSchemaComment ? raw.slice(raw.indexOf("\n") + 1) : raw;
  return JSON.parse(json);
}

function renderEchoPrompt(template, vars) {
  return template.replace(/\{\{\s*(brief|candidate)\s*\}\}/g, (_match, key) => vars[key]);
}

function validateConfig(config) {
  assert.deepEqual(config.providers, ["echo"], "only the offline echo provider is allowed");
  assert.deepEqual(config.prompts, ["file://prompts/brief-and-candidate.txt"]);
  assert.equal(config.tests, "file://tests/report-cases.yaml");
  assert.equal(
    config.defaultTest.assert[0].value,
    "file://assertions/report-contract.js",
  );
  assert.equal(config.defaultTest.assert[0].type, "javascript");
}

function validateMetadataSchema(schema) {
  assert.equal(schema.title, "REP-016 evaluation run metadata");
  for (const requiredField of ["provider", "model", "promptVersion", "durationMs", "tokens", "costUsd", "ecoLogits"]) {
    assert.ok(schema.required.includes(requiredField), `metadata schema requires ${requiredField}`);
  }
  assert.deepEqual(schema.properties.model.type, ["string", "null"]);
  assert.deepEqual(schema.properties.costUsd.type, ["number", "null"]);
  assert.deepEqual(schema.properties.ecoLogits.type, ["object", "null"]);
}

async function main() {
  if (process.argv.includes("--negative")) {
    const [corruptedCases, template] = await Promise.all([
      readJsonCompatibleYaml("tests/corrupted-cases.yaml"),
      readFile(resolve(root, "prompts/brief-and-candidate.txt"), "utf8"),
    ]);
    const testCase = corruptedCases[0];
    const result = reportContractAssertion(renderEchoPrompt(template, testCase.vars), { vars: testCase.vars });
    if (result.pass) throw new Error(`corrupted candidate unexpectedly passed: ${testCase.description}`);
    process.stderr.write(`ASSERTION_REJECTED: ${result.reason}\n`);
    process.exitCode = 1;
    return;
  }

  const [config, validCases, corruptedCases, metadataSchema, template] = await Promise.all([
    readJsonCompatibleYaml("promptfooconfig.yaml", true),
    readJsonCompatibleYaml("tests/report-cases.yaml"),
    readJsonCompatibleYaml("tests/corrupted-cases.yaml"),
    JSON.parse(await readFile(resolve(root, "run-metadata.schema.json"), "utf8")),
    readFile(resolve(root, "prompts/brief-and-candidate.txt"), "utf8"),
  ]);
  validateConfig(config);
  validateMetadataSchema(metadataSchema);
  assert.ok(validCases.length > 0, "at least one positive case is required");
  assert.ok(corruptedCases.length > 0, "at least one negative calibration case is required");

  for (const testCase of validCases) {
    const output = renderEchoPrompt(template, testCase.vars);
    const result = reportContractAssertion(output, { vars: testCase.vars });
    assert.equal(result.pass, true, `${testCase.description}: ${result.reason}`);
  }

  const negativeRun = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--negative"], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  assert.equal(negativeRun.status, 1, "the corrupted calibration candidate must exit nonzero");
  assert.match(negativeRun.stderr, /ASSERTION_REJECTED:/);

  process.stdout.write(
    `PASS local echo equivalent: config + metadata schema, ${validCases.length} positive case(s); corrupted case rejected with exit code 1; no network.\n`,
  );
}

await main();
