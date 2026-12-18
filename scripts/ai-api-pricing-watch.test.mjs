import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// This same static module supplies the CLI subprocess fixture before the
// production entry point is imported. No generated source is evaluated.
if (process.env.CMM_PRICING_TEST_PRELOAD === "changed") {
  globalThis.fetch = async () => ({ ok: true, text: async () => "Changed pricing information. ".repeat(12) });
} else {
const { inspectPricingSources, PRICING_SOURCES, pricingFingerprint } = await import("./ai-api-pricing-watch.mjs");

test("excludes scripts and styles with whitespace in closing tags", () => {
  const pricing = "Published pricing information and model rates. ".repeat(8);
  const expected = pricingFingerprint(`<p>${pricing}</p>`);
  assert.equal(pricingFingerprint(`<script>alert(1)</script >${pricing}<style>secret</style >`), expected);
  assert.equal(pricingFingerprint(`<SCRIPT type="text/javascript">alert(1)</SCRIPT\n>${pricing}`), expected);
  assert.equal(pricingFingerprint(`<script>ignored</script><style>ignored</style>${pricing}`), expected);
  assert.throws(() => pricingFingerprint("<script>alert(1)</script >short"), /too short/);
});

test("ignores raw text through mixed-case closing tags with arbitrary attributes", () => {
  const pricing = "Published pricing information and model rates. ".repeat(8);
  const expected = pricingFingerprint(`<p>${pricing}</p>`);
  assert.equal(pricingFingerprint(`<SCRIPT>hidden</SCRIPT\t\n foo>${pricing}<style>hidden</style data-x="1">`), expected);
  assert.equal(pricingFingerprint(`<script>hidden</script\t\n bar><STYLE>hidden</StYlE data-x=">"> ${pricing}`), expected);
  assert.equal(pricingFingerprint(`<script>hidden </scripture><style>nested</style></script>${pricing}`), expected);
  assert.equal(pricingFingerprint(`${pricing}<script>unclosed secret <p>still hidden</p>`), expected);
  assert.equal(pricingFingerprint(`${pricing}<style>unclosed secret`), expected);
  assert.throws(() => pricingFingerprint("<SCRIPT>hidden</script extra>short"), /too short/);
  assert.throws(() => pricingFingerprint("<style>unclosed"), /too short/);
  assert.equal(pricingFingerprint(`<!-- hidden -->${pricing}`), expected);
});

test("source inspection fingerprints every response and rejects HTTP failures", async () => {
  const pricing = "Published pricing information and model rates. ".repeat(8);
  const requested = [];
  const result = await inspectPricingSources(async (url, options) => {
    requested.push(url);
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(`<script>ignored</script >${pricing}`);
  });
  assert.deepEqual(requested, Object.values(PRICING_SOURCES));
  for (const [operator, url] of Object.entries(PRICING_SOURCES)) {
    assert.deepEqual(result[operator], { url, sha256: pricingFingerprint(pricing) });
  }
  await assert.rejects(inspectPricingSources(async () => new Response(null, { status: 503 })), /openai: HTTP 503/);
});

test("CLI requires review when a fetched fingerprint differs from the baseline", () => {
  const preload = import.meta.url;
  const script = fileURLToPath(new URL("./ai-api-pricing-watch.mjs", import.meta.url));
  const result = spawnSync(process.execPath, ["--import", preload, script], {
    encoding: "utf8", env: { ...process.env, CMM_PRICING_TEST_PRELOAD: "changed" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Pricing sources require review: openai/);
});
}
