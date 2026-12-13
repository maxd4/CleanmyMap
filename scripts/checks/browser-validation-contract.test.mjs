import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { createRejectedCookieConsentStorageState } from "../../e2e/browser-validation-consent.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(relativePath) {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("browser validation contract", () => {
  it("seeds the complete rejected-consent contract only for loopback origins", () => {
    const timestamp = 1_800_000_000_123;
    const state = createRejectedCookieConsentStorageState("http://localhost:3000", timestamp);

    assert.deepEqual(state.origins, [{
      origin: "http://localhost:3000",
      localStorage: [{
        name: "cleanmymap_cookie_consent",
        value: JSON.stringify({ choice: "rejected", timestamp, analytics: false, ageBand: "unknown" }),
      }],
    }]);
    assert.deepEqual(state.cookies.map(({ name, value, domain, path, sameSite }) => ({ name, value, domain, path, sameSite })), [
      { name: "cleanmymap_analytics_consent", value: "0", domain: "localhost", path: "/", sameSite: "Lax" },
      { name: "cleanmymap_age_band", value: "unknown", domain: "localhost", path: "/", sameSite: "Lax" },
    ]);
    assert.equal(createRejectedCookieConsentStorageState("http://127.0.0.1:3001", timestamp).origins[0].origin, "http://127.0.0.1:3001");
    assert.equal(createRejectedCookieConsentStorageState("https://cleanmymap.fr", timestamp), undefined);
    assert.equal(createRejectedCookieConsentStorageState("http://localhost.evil.example", timestamp), undefined);
  });

  it("keeps the official Clerk Playwright lane strict and bypass-free", () => {
    const config = read("playwright.config.ts");

    assert.match(config, /PLAYWRIGHT_BASE_URL\?\.trim\(\) \|\| \(qaPreviewIsolation \? "http:\/\/127\.0\.0\.1:3000" : "http:\/\/localhost:3000"\)/);
    assert.match(config, /CMM_PLAYWRIGHT_QA_PREVIEW === "1"/);
    assert.match(config, /name: "qa preview isolation"/);
    assert.match(config, /qaPreviewIsolation\s*\? "npm run qa:preview --workspace=apps\/web"/);
    assert.doesNotMatch(read("e2e/public-interactions-campaign-3a.spec.ts"), /PAGES-SITE-3C QA preview isolates/);
    assert.match(config, /PLAYWRIGHT_BASE_URL\?\.trim\(\) \|\| \(qaPreviewIsolation \? "http:\/\/127\.0\.0\.1:3000" : "http:\/\/localhost:3000"\)/);
    assert.match(config, /DEV_STRICT_PORT: process\.env\.DEV_STRICT_PORT \?\? "1"/);
    assert.match(config, /CMM_DISABLE_DEV_AUTH_BYPASS: "1"/);
    assert.match(config, /outputDir: playwrightRunRoot/);
    assert.match(config, /outputFile: `\$\{playwrightRunRoot\}\/results\.json`/);
    assert.match(config, /CMM_PLAYWRIGHT_OUTPUT_ROOTS: JSON\.stringify\(\[/);
    assert.match(config, /storageState: createRejectedCookieConsentStorageState\(baseURL\)/);
    assert.match(read("e2e/playwright.visual-pilot.config.ts"), /storageState: createRejectedCookieConsentStorageState\(baseURL\)/);
    assert.match(read("e2e/playwright.navigation.local.config.ts"), /createRejectedCookieConsentStorageState\("http:\/\/localhost:3001"\)/);
    assert.match(read("e2e/smoke-public.spec.ts"), /startWithoutCookieConsent\(page\)/);
    const globalSetup = read("e2e/global.setup.ts");
    assert.match(globalSetup, /clerkSetup/);
    assert.match(globalSetup, /storageState/);
  });

  it("requires the auth-surface announcement and separates Clerk client auth from bypass auth", () => {
    const skill = read(".agents/skills/cleanmymap-ui-testing/SKILL.md");
    const securityPlaybook = read("documentation/security/CODEX_SECURITY_PLAYBOOK.md");
    const testingGuide = read("documentation/development/testing-platforms.md");
    const requiredFields = [
      "AUTH_SURFACE",
      "BROWSER_HARNESS",
      "AUTH_MODE",
      "HOST_URL",
      "ROLE",
      "PERSISTENCE",
    ];

    for (const content of [skill, securityPlaybook, testingGuide]) {
      for (const field of requiredFields) {
        assert.match(content, new RegExp(`${field}:`));
      }
      assert.match(content, /PROTECTED_CLERK_CLIENT/);
      assert.match(content, /CMM_DISABLE_DEV_AUTH_BYPASS=.?1/);
      assert.match(content, /localhost:3000/);
      assert.match(content, /(?:bypass\s+serveur[\s\S]{0,20}(?:insuffisant|suffit pas)|server\s+bypass[\s\S]{0,30}not sufficient)/i);
      assert.doesNotMatch(content, /aucune vraie connexion Clerk n'est nécessaire/i);
    }
  });
});
