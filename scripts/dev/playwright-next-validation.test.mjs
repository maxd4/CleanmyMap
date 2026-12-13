import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { createPlaywrightNextValidationConfig, createRunScopedProfile, runPlaywrightNextValidation } from "./playwright-next-validation.mjs";

describe("Playwright Next validation config", () => {
  it("keeps generated route types and Next config outside the canonical tsconfig", async () => {
    const canonicalPath = new URL("../../apps/web/tsconfig.json", import.meta.url);
    const canonicalBefore = await readFile(canonicalPath);
    const beforeHash = createHash("sha256").update(canonicalBefore).digest("hex");
    const runId = "12345678-1234-4abc-8def-1234567890ab";
    const { configPath, distRoot, env, lifecycle } = await createPlaywrightNextValidationConfig("contract-test", runId);
    const config = JSON.parse(await readFile(configPath, "utf8"));
    const canonicalAfter = await readFile(canonicalPath);

    assert.equal(createHash("sha256").update(canonicalAfter).digest("hex"), beforeHash);
    assert.match(config.extends, /apps\/web\/tsconfig\.json$/);
    assert.ok(config.include.some((entry) => entry.includes("apps/web/**/*.ts")));
    assert.ok(config.include.some((entry) => entry === `${distRoot.replaceAll("\\", "/")}/types/**/*.ts`));
    assert.ok(config.include.some((entry) => entry === `${distRoot.replaceAll("\\", "/")}/dev/types/**/*.ts`));
    assert.match(env.NEXT_TSCONFIG_PATH, /artifacts\/validation\/playwright-next\/12345678-1234-4abc-8def-1234567890ab\/.run-[^/]+\/tsconfig\.json$/);
    assert.match(env.NEXT_DIST_DIR, /artifacts\/validation\/playwright-next\/12345678-1234-4abc-8def-1234567890ab\/.run-[^/]+\/next$/);
    lifecycle.cleanup();
    assert.equal(existsSync(lifecycle.materializedRoot), false);
  });

  it("rejects profile names that could escape the validation artifacts directory", async () => {
    await assert.rejects(createPlaywrightNextValidationConfig("../outside"), /profile must contain/);
  });

  it("gives each Playwright server run an isolated Next output directory", () => {
    const runId = "12345678-1234-4abc-8def-1234567890ab";
    const profile = createRunScopedProfile("compatibility", runId);

    assert.equal(profile, `compatibility-${runId}`);
    assert.notEqual(profile, createRunScopedProfile("compatibility", "22345678-1234-4abc-8def-1234567890ab"));
    assert.throws(() => createRunScopedProfile("../compatibility", runId), /safe path segments/);
  });

  it("cleans its owned Next output after server success and failure", async () => {
    for (const code of [0, 9]) {
      const runId = randomUUID();
      let child;
      const result = await runPlaywrightNextValidation({
        profile: "cleanup-test",
        runId,
        prepareBudget: () => {},
        pruneRetention: () => {},
        spawnProcess: () => {
          child = new EventEmitter();
          child.kill = () => true;
          setImmediate(() => child.emit("close", code, null));
          return child;
        },
      });
      assert.equal(result, code);
      assert.equal(existsSync(new URL(`../../artifacts/validation/playwright-next/${runId}`, import.meta.url)), false);
    }
  });

  it("waits for the server to close and cleans its owned output after SIGTERM", async () => {
    const runId = randomUUID();
    let child;
    let notifySpawned;
    const spawned = new Promise((resolve) => { notifySpawned = resolve; });
    const resultPromise = runPlaywrightNextValidation({
      profile: "interrupt-cleanup-test",
      runId,
      prepareBudget: () => {},
      pruneRetention: () => {},
      spawnProcess: () => {
        child = new EventEmitter();
        child.pid = process.pid;
        child.kill = (signal) => {
          setImmediate(() => child.emit("close", null, signal));
          return true;
        };
        setImmediate(() => { child.emit("spawn"); notifySpawned(); });
        return child;
      },
    });

    await spawned;
    process.emit("SIGTERM");

    assert.equal(await resultPromise, 1);
    assert.equal(existsSync(new URL(`../../artifacts/validation/playwright-next/${runId}`, import.meta.url)), false);
  });

  it("stops the server when aggregate monitored outputs exceed the run budget", async () => {
    const runId = randomUUID();
    const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
    const outputRoot = path.join(repositoryRoot, "artifacts", "playwright", `budget-monitor-test-${runId}`);
    let child;
    let killSignal = null;
    try {
      const resultPromise = runPlaywrightNextValidation({
        profile: "budget-monitor-test",
        runId,
        outputRoots: [outputRoot],
        prepareBudget: () => {},
        pruneRetention: () => {},
        monitorOptions: { intervalMs: 250, minimumFreeBytes: 0, maximumRunBytes: 4096 },
        spawnProcess: () => {
          child = new EventEmitter();
          child.pid = process.pid;
          child.kill = (signal) => {
            killSignal = signal;
            setImmediate(() => child.emit("close", null, signal));
            return true;
          };
          setImmediate(() => {
            child.emit("spawn");
            fs.writeFileSync(path.join(outputRoot, "large-report.html"), "x".repeat(8192));
          });
          return child;
        },
      });

      assert.equal(await resultPromise, 1);
      assert.equal(killSignal, "SIGINT");
      assert.equal(existsSync(new URL(`../../artifacts/validation/playwright-next/${runId}`, import.meta.url)), false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it("isolates and monitors the QA preview Next server through the shared runner", async () => {
    const runId = randomUUID();
    const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
    const outputRoot = path.join(repositoryRoot, "artifacts", "playwright", `qa-preview-budget-test-${runId}`);
    let child;
    let spawnOptions;
    let monitoredRoots;
    try {
      const result = await runPlaywrightNextValidation({
        profile: "qa-preview",
        runId,
        nextMode: "dev",
        port: "3000",
        outputRoots: [outputRoot],
        prepareBudget: () => {},
        pruneRetention: () => {},
        startMonitor: (options) => {
          monitoredRoots = options.runRoots;
          return { check() {}, stop() {} };
        },
        spawnProcess: (_executable, _args, options) => {
          spawnOptions = options;
          child = new EventEmitter();
          child.pid = process.pid;
          child.kill = () => true;
          setImmediate(() => {
            child.emit("spawn");
            setImmediate(() => child.emit("close", 0, null));
          });
          return child;
        },
      });
      assert.equal(result, 0);
      assert.equal(spawnOptions.cwd, path.join(repositoryRoot, "apps", "web"));
      assert.equal(spawnOptions.env.CMM_QA_PREVIEWS, "1");
      assert.equal(spawnOptions.env.CMM_QA_BIND_HOST, "127.0.0.1");
      assert.match(spawnOptions.env.NEXT_DIST_DIR, /artifacts\/validation\/playwright-next\/.+\/next$/);
      assert.equal(monitoredRoots.length, 2);
      assert.equal(monitoredRoots.some((root) => root.includes("qa-preview-budget-test-")), true);
      assert.equal(monitoredRoots.some((root) => root.includes(".run-")), true);
      assert.equal(existsSync(new URL(`../../artifacts/validation/playwright-next/${runId}`, import.meta.url)), false);
    } finally { fs.rmSync(outputRoot, { recursive: true, force: true }); }
  });
});
