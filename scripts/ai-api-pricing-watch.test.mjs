import assert from "node:assert/strict";
import test from "node:test";
import { inspectPricingSources, PRICING_SOURCES, pricingFingerprint } from "./ai-api-pricing-watch.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("excludes scripts and styles with whitespace in closing tags", () => {
  const pricing = "Published pricing information and model rates. ".repeat(8);
  const expected = pricingFingerprint(`<p>${pricing}</p>`);
  assert.equal(pricingFingerprint(`<script>alert(1)</script >${pricing}<style>secret</style >`), expected);
  assert.equal(pricingFingerprint(`<SCRIPT type="text/javascript">alert(1)</SCRIPT\n>${pricing}`), expected);
  assert.equal(pricingFingerprint(`<script>ignored</script><style>ignored</style>${pricing}`), expected);
  assert.throws(() => pricingFingerprint("<script>alert(1)</script >short"), /too short/);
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
  const mockFetch = `globalThis.fetch = async () => ({ ok: true, text: async () => ${JSON.stringify("Changed pricing information. ".repeat(12))} });`;
  const preload = `data:text/javascript,${encodeURIComponent(mockFetch)}`;
  const script = fileURLToPath(new URL("./ai-api-pricing-watch.mjs", import.meta.url));
  const result = spawnSync(process.execPath, ["--import", preload, script], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Pricing sources require review: openai/);
});
