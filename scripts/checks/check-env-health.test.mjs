import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { redactReportValues, runEnvHealth } from "./check-env-health.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const scriptPath = path.join(repositoryRoot, "scripts", "checks", "check-env-health.mjs");
const fixtureRoots = [];

function fixture(contents, filename = ".env.test") {
  const root = mkdtempSync(path.join(os.tmpdir(), "cleanmymap-env-health-"));
  fixtureRoots.push(root);
  const envFile = path.join(root, filename);
  const outputDir = path.join(root, "reports");
  writeFileSync(envFile, contents, "utf8");
  return { envFile, outputDir };
}

test.afterEach(() => {
  while (fixtureRoots.length) rmSync(fixtureRoots.pop(), { recursive: true, force: true });
});

test("a compliant fixture writes JSON and Markdown without findings", async () => {
  const files = fixture("NEXT_PUBLIC_APP_URL=https://app.example.test\n");
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {} });
  const json = JSON.parse(readFileSync(result.jsonPath, "utf8"));
  const markdown = readFileSync(result.markdownPath, "utf8");

  assert.equal(result.report.strictFailed, false);
  assert.equal(result.report.contractValid, true);
  assert.ok(json.keys.some((entry) => entry.key === "NEXT_PUBLIC_APP_URL" && entry.status === "PRESENT"));
  assert.match(markdown, /Audit local de santé/);
});

test("duplicate keys report only line numbers and never their values", async () => {
  const files = fixture("NEXT_PUBLIC_APP_URL=https://first.example.test\nNEXT_PUBLIC_APP_URL=https://second.example.test\n");
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {} });
  const jsonText = readFileSync(result.jsonPath, "utf8");
  const duplicate = result.report.issues.find((issue) => issue.code === "DUPLICATE_IN_FILE");

  assert.deepEqual(duplicate.lineNumbers, [1, 2]);
  assert.equal(result.report.strictFailed, false);
  assert.doesNotMatch(jsonText, /first\.example|second\.example/);
});

test("detects a public secret name, a short secret, and a Clerk mode mismatch", async () => {
  const testClerkPublishable = ["pk_", "test_", "fixture"].join("");
  const liveClerkSecret = ["sk_", "live_", "fixture_key"].join("");
  const files = fixture([
    "NODE_ENV=production",
    "NEXT_PUBLIC_APP_URL=http://app.example.test",
    "NEXT_PUBLIC_FOO_SECRET=not-a-real-secret-value",
    `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${testClerkPublishable}`,
    `CLERK_SECRET_KEY=${liveClerkSecret}`,
    "NEWSLETTER_UNSUBSCRIBE_SECRET=short-value",
    "CUSTOM_LOCAL_OPTION=present",
  ].join("\n"));
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {} });
  const codes = new Set(result.report.issues.map(({ code }) => code));

  assert.ok(codes.has("SECRET_IN_PUBLIC_VAR"));
  assert.ok(codes.has("SECRET_TOO_SHORT"));
  assert.ok(codes.has("MODE_MISMATCH"));
  assert.equal(result.report.strictFailed, false);
  assert.equal(result.report.environment, "production");
  assert.ok(result.report.keys.some((entry) => entry.key === "CUSTOM_LOCAL_OPTION" && entry.status === "ORPHAN"));

  const strict = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, strict: true,
    now: new Date("2027-01-01T00:00:01.000Z") });
  assert.equal(strict.report.strictFailed, true);
});

test("detects redundant and conflicting aliases without showing addresses", async () => {
  const files = fixture("CONTACT_EMAIL=contact@example.test\nCREATOR_INBOX_EMAIL=other@example.test\nEMAIL_FROM=CleanMyMap <sender@example.test>\nRESEND_FROM_EMAIL=CleanMyMap <sender@example.test>\n");
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {} });
  const codes = new Set(result.report.aliases.map(({ code }) => code));
  const serialized = readFileSync(result.jsonPath, "utf8");

  assert.ok(codes.has("ALIAS_CONFLICT"));
  assert.ok(codes.has("ALIAS_REDUNDANT"));
  assert.doesNotMatch(serialized, /contact@example\.test|sender@example\.test/);
});

test("redacts file and process sentinels from stdout, stderr, JSON, and Markdown", () => {
  const files = fixture("TRIAGE_AGENT_READ_TOKEN=SENTINEL_SECRET_VALUE_987654321\n");
  const sentinel = "SENTINEL_SECRET_VALUE_987654321";
  const childEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    TRIAGE_AGENT_READ_TOKEN: sentinel,
  };
  const helper = runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir,
    processEnv: { TRIAGE_AGENT_READ_TOKEN: sentinel } });
  return helper.then((helperResult) => {
    assert.equal(Object.hasOwn(helperResult, "redactionValues"), false);
    assert.equal(helperResult.report.environment, "development");
    assert.doesNotMatch(JSON.stringify(helperResult), new RegExp(sentinel));
    const helperArtifacts = [helperResult.jsonPath, helperResult.markdownPath].map((file) => readFileSync(file, "utf8")).join("\n");
    assert.match(helperArtifacts, /development/);
    assert.doesNotMatch(helperArtifacts, new RegExp(sentinel));

  const result = spawnSync(process.execPath, [scriptPath, `--env-file=${files.envFile}`, `--output-dir=${files.outputDir}`], {
    cwd: repositoryRoot, encoding: "utf8", env: childEnv, timeout: 30000, windowsHide: true,
  });
  const writtenFiles = result.status === 0 ? JSON.parse(result.stdout) : {};
  const generated = [writtenFiles.jsonPath, writtenFiles.markdownPath].filter(Boolean).map((file) => readFileSync(file, "utf8")).join("\n");

  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, new RegExp(sentinel));
  assert.doesNotMatch(result.stderr, new RegExp(sentinel));
  assert.doesNotMatch(generated, new RegExp(sentinel));
  });
});

test("keeps safe environment, contract counts, aliases, and disabled probes", async () => {
  const files = fixture("");
  const sentinel = "SYNTHETIC_CLERK_SECRET_9384712056";
  const result = await runEnvHealth({ repositoryRoot, envFile: "apps/web/.env.local.example", outputDir: files.outputDir,
    processEnv: { CLERK_SECRET_KEY: sentinel } });
  const report = JSON.parse(readFileSync(result.jsonPath, "utf8"));
  const markdown = readFileSync(result.markdownPath, "utf8");
  const present = report.keys.filter(({ status }) => status === "PRESENT").length;
  const empty = report.keys.filter(({ status }) => status === "EMPTY").length;

  assert.equal(result.report.environment, "development");
  assert.equal(report.environment, "development");
  assert.match(markdown, /Mode : development/);
  assert.equal(report.contractValid, true);
  assert.equal(report.keys.length, 77);
  assert.equal(present, 31);
  assert.equal(empty, 46);
  assert.ok(report.aliases.some(({ code, keys }) => code === "ALIAS_REDUNDANT"
    && keys.includes("CONTACT_EMAIL") && keys.includes("CREATOR_INBOX_EMAIL")));
  assert.deepEqual(report.probes, []);
  assert.doesNotMatch(`${JSON.stringify(result)}\n${JSON.stringify(report)}\n${markdown}`, new RegExp(sentinel));
});

test("redacts free report fields while preserving the environment indicator", async () => {
  const files = fixture("NEXT_PUBLIC_SENTRY_ENVIRONMENT=development\nCLERK_SECRET_KEY=development\n", "development");
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {} });
  const json = readFileSync(result.jsonPath, "utf8");
  const markdown = readFileSync(result.markdownPath, "utf8");

  assert.equal(result.report.environment, "development");
  assert.equal(JSON.parse(json).environment, "development");
  assert.equal(JSON.parse(json).selectedFile, "[REDACTED]");
  assert.match(markdown, /Mode : development/);
  assert.doesNotMatch(json, /"selectedFile": "development"/);
});

test("structured redaction preserves JSON strings with quotes and backslashes", () => {
  const secret = 'fixture"quoted\\secret-value';
  const report = { environment: "development", freeText: secret, nested: { note: `before ${secret} after` } };
  const safe = redactReportValues(report, [secret]);
  const serialized = JSON.stringify(safe);

  assert.deepEqual(JSON.parse(serialized), {
    environment: "development",
    freeText: "[REDACTED]",
    nested: { note: "before [REDACTED] after" },
  });
  assert.doesNotMatch(serialized, /fixture/);
});

test("quoted values ignore quoted comments and malformed assignments report exact lines", async () => {
  const files = fixture([
    'CONTACT_EMAIL="shared@example.test" # note "quoted"',
    "CREATOR_INBOX_EMAIL=shared@example.test",
    "this is not an assignment",
  ].join("\n"));
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {} });

  assert.ok(result.report.aliases.some(({ code, keys }) => code === "ALIAS_REDUNDANT"
    && keys.includes("CONTACT_EMAIL") && keys.includes("CREATOR_INBOX_EMAIL")));
  assert.ok(result.report.issues.some(({ code, lineNumbers }) => code === "INVALID_ENV_LINE" && lineNumbers.includes(3)));
});

test("attributes short secrets to each source with source-specific line numbers", async () => {
  const files = fixture("TRIAGE_AGENT_READ_TOKEN=selected-short\n");
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir,
    processEnv: { TRIAGE_AGENT_READ_TOKEN: "runtime-short" } });
  const findings = result.report.issues.filter(({ code }) => code === "SECRET_TOO_SHORT");

  assert.deepEqual(findings.map(({ source, lineNumbers }) => ({ source, lineNumbers })), [
    { source: "selected", lineNumbers: [1] },
    { source: "processEnv", lineNumbers: [] },
  ]);
});

test("production rejects invalid URLs and Stripe test keys", async () => {
  const files = fixture("NODE_ENV=production\nNEXT_PUBLIC_APP_URL=%%%\nSTRIPE_SECRET_KEY=sk_test_fixture_value\n");
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {} });

  assert.ok(result.report.issues.some(({ code, key }) => code === "INVALID_URL" && key === "NEXT_PUBLIC_APP_URL"));
  assert.ok(result.report.issues.some(({ code, key }) => code === "MODE_MISMATCH" && key === "STRIPE_SECRET_KEY"));
});

test("CLI help is available and invalid arguments keep their safe error code", () => {
  const help = spawnSync(process.execPath, ["--", scriptPath, "--help"], { cwd: repositoryRoot, encoding: "utf8", timeout: 10000, windowsHide: true });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: check-env-health/);
  for (const argument of ["--env-file=", "--output-dir=", "--unknown-option"]) {
    const result = spawnSync(process.execPath, ["--", scriptPath, argument], {
      cwd: repositoryRoot, encoding: "utf8", timeout: 10000, windowsHide: true,
    });
    assert.equal(result.status, 1, argument);
    assert.equal(result.stderr.trim(), "ENV_HEALTH_ARGUMENT_INVALID");
    assert.equal(result.stdout, "");
  }
});

test("CLI rejects output directories that are not ignored", () => {
  const files = fixture("NEXT_PUBLIC_APP_URL=https://app.example.test\n");
  const result = spawnSync(process.execPath, [scriptPath, `--env-file=${files.envFile}`, "--output-dir=scripts/checks"], {
    cwd: repositoryRoot, encoding: "utf8", timeout: 10000, windowsHide: true,
  });

  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), "ENV_HEALTH_OUTPUT_DIR_NOT_IGNORED");
  assert.equal(result.stdout, "");
});

test("Markdown includes contract, alias, and strict status sections without values", async () => {
  const files = fixture([
    "NODE_ENV=production",
    "NEXT_PUBLIC_APP_URL=http://app.example.test",
    "CONTACT_EMAIL=one@example.test",
    "CREATOR_INBOX_EMAIL=two@example.test",
  ].join("\n"));
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir,
    processEnv: {}, strict: true });
  const markdown = readFileSync(result.markdownPath, "utf8");

  assert.match(markdown, /Échec strict : oui/);
  assert.match(markdown, /## Violations du contrat/);
  assert.match(markdown, /## Alias/);
  assert.match(markdown, /ALIAS_CONFLICT/);
  assert.doesNotMatch(markdown, /one@example\.test|two@example\.test/);
});

test("strict mode exits nonzero for critical findings while keeping the report redacted", () => {
  const files = fixture("NEXT_PUBLIC_FOO_SECRET=SENTINEL_PUBLIC_SECRET_123456\n");
  const result = spawnSync(process.execPath, [scriptPath, `--env-file=${files.envFile}`, `--output-dir=${files.outputDir}`, "--strict"], {
    cwd: repositoryRoot, encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    timeout: 10000, windowsHide: true,
  });
  const output = JSON.parse(result.stdout);
  const report = JSON.parse(readFileSync(output.jsonPath, "utf8"));

  assert.equal(result.status, 1);
  assert.equal(output.status, "FAIL");
  assert.ok(report.issues.some(({ code }) => code === "SECRET_IN_PUBLIC_VAR"));
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}\n${JSON.stringify(report)}`, /SENTINEL_PUBLIC_SECRET_123456/);
});

test("does not probe by default; the opted-in request uses the checked public address", async () => {
  const files = fixture("NEXT_PUBLIC_APP_URL=https://app.example.test\n");
  let fetchCalls = 0;
  let lookupCalls = 0;
  const offline = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {},
    requestImpl: async () => { fetchCalls += 1; throw new Error("offline sentinel value"); },
    lookupHost: async () => { lookupCalls += 1; return []; } });
  assert.equal(fetchCalls, 0);
  assert.equal(lookupCalls, 0);
  assert.deepEqual(offline.report.probes, []);

  const probed = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, probe: true,
    requestImpl: async (url, options) => {
      fetchCalls += 1;
      assert.equal(url.hostname, "app.example.test");
      options.lookup(url.hostname, {}, (error, address, family) => {
        assert.equal(error, null);
        assert.equal(address, "93.184.216.34");
        assert.equal(family, 4);
      });
      throw new Error("offline sentinel value");
    },
    lookupHost: async () => { lookupCalls += 1; return [{ address: "93.184.216.34", family: 4 }]; } });
  assert.equal(fetchCalls, 1);
  assert.equal(lookupCalls, 1);
  assert.equal(probed.report.probes.find(({ key }) => key === "NEXT_PUBLIC_APP_URL").status, "PROBE_FAILED");
  assert.doesNotMatch(JSON.stringify(probed.report), /offline sentinel value/);

  const blocked = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, probe: true,
    requestImpl: async () => { fetchCalls += 1; throw new Error("unexpected request"); },
    lookupHost: async () => [{ address: "10.0.0.8", family: 4 }] });
  assert.equal(fetchCalls, 1);
  assert.equal(blocked.report.probes.find(({ key }) => key === "NEXT_PUBLIC_APP_URL").status, "PROBE_FAILED");
});

test("rejects private IPv4-mapped IPv6 DNS answers before request", async () => {
  const files = fixture("NEXT_PUBLIC_APP_URL=https://app.example.test\n");
  for (const address of ["::ffff:10.0.0.8", "::ffff:a00:8", "0:0:0:0:0:ffff:0a00:0008", "::ffff:192.168.1.9", "0:0:0:0:0:0:0:1"]) {
    let requests = 0;
    const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, probe: true,
      requestImpl: async () => { requests += 1; return { ok: true }; },
      lookupHost: async () => [{ address, family: 6 }] });
    assert.equal(requests, 0, address);
    assert.equal(result.report.probes.find(({ key }) => key === "NEXT_PUBLIC_APP_URL").status, "PROBE_FAILED", address);
  }
});

test("a DNS change after validation cannot replace the address pinned to the request", async () => {
  const files = fixture("NEXT_PUBLIC_APP_URL=https://app.example.test\n");
  let lookupCalls = 0;
  let pinnedAddress;
  const result = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, probe: true,
    requestImpl: async (_url, options) => {
      options.lookup("app.example.test", {}, (error, address) => {
        assert.equal(error, null);
        pinnedAddress = address;
      });
      return { ok: true };
    },
    lookupHost: async () => {
      lookupCalls += 1;
      return [{ address: lookupCalls === 1 ? "93.184.216.34" : "10.0.0.8", family: 4 }];
    } });
  assert.equal(lookupCalls, 1);
  assert.equal(pinnedAddress, "93.184.216.34");
  assert.equal(result.report.probes.find(({ key }) => key === "NEXT_PUBLIC_APP_URL").status, "PROBE_OK");
});

test("reports DNS-only endpoint checks separately from HTTP health", async () => {
  const files = fixture("NEXT_PUBLIC_SUPABASE_URL=https://supabase.example.test\n");
  let requests = 0;
  const resolved = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, probe: true,
    requestImpl: async () => { requests += 1; return { ok: true }; },
    lookupHost: async () => [{ address: "93.184.216.34", family: 4 }] });
  const key = "NEXT_PUBLIC_SUPABASE_URL";
  assert.equal(requests, 0);
  assert.equal(resolved.report.probes.find((probe) => probe.key === key).status, "DNS_RESOLVED");
  assert.equal(JSON.parse(readFileSync(resolved.jsonPath, "utf8")).probes.find((probe) => probe.key === key).status, "DNS_RESOLVED");
  assert.match(readFileSync(resolved.markdownPath, "utf8"), /`NEXT_PUBLIC_SUPABASE_URL`: DNS_RESOLVED/);

  const failed = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, probe: true,
    requestImpl: async () => { requests += 1; return { ok: true }; },
    lookupHost: async () => { throw new Error("synthetic DNS failure"); } });
  assert.equal(requests, 0);
  assert.equal(failed.report.probes.find((probe) => probe.key === key).status, "DNS_RESOLUTION_FAILED");
  assert.equal(JSON.parse(readFileSync(failed.jsonPath, "utf8")).probes.find((probe) => probe.key === key).status, "DNS_RESOLUTION_FAILED");
  assert.match(readFileSync(failed.markdownPath, "utf8"), /`NEXT_PUBLIC_SUPABASE_URL`: DNS_RESOLUTION_FAILED/);

  const nonPublic = await runEnvHealth({ repositoryRoot, envFile: files.envFile, outputDir: files.outputDir, processEnv: {}, probe: true,
    requestImpl: async () => { requests += 1; return { ok: true }; },
    lookupHost: async () => [{ address: "0:0:0:0:0:0:0:1", family: 6 }] });
  assert.equal(requests, 0);
  assert.equal(nonPublic.report.probes.find((probe) => probe.key === key).status, "DNS_NON_PUBLIC_ADDRESS");
});
