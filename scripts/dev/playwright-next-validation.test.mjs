import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { createPlaywrightNextValidationConfig, createRunScopedProfile } from "./playwright-next-validation.mjs";

describe("Playwright Next validation config", () => {
  it("keeps generated route types and Next config outside the canonical tsconfig", async () => {
    const canonicalPath = new URL("../../apps/web/tsconfig.json", import.meta.url);
    const canonicalBefore = await readFile(canonicalPath);
    const beforeHash = createHash("sha256").update(canonicalBefore).digest("hex");
    const { configPath, distRoot, env } = await createPlaywrightNextValidationConfig("contract-test");
    const config = JSON.parse(await readFile(configPath, "utf8"));
    const canonicalAfter = await readFile(canonicalPath);

    assert.equal(createHash("sha256").update(canonicalAfter).digest("hex"), beforeHash);
    assert.match(config.extends, /apps\/web\/tsconfig\.json$/);
    assert.ok(config.include.some((entry) => entry.includes("apps/web/**/*.ts")));
    assert.ok(config.include.some((entry) => entry === `${distRoot.replaceAll("\\", "/")}/types/**/*.ts`));
    assert.ok(config.include.some((entry) => entry === `${distRoot.replaceAll("\\", "/")}/dev/types/**/*.ts`));
    assert.match(env.NEXT_TSCONFIG_PATH, /artifacts\/validation\/playwright-contract-test-next\/tsconfig\.json$/);
    assert.match(env.NEXT_DIST_DIR, /artifacts\/validation\/playwright-contract-test-next\/next$/);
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
});
