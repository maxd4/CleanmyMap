import assert from "node:assert/strict";
import test from "node:test";
import { pricingFingerprint } from "./ai-api-pricing-watch.mjs";

test("excludes scripts and styles with whitespace in closing tags", () => {
  const pricing = "Published pricing information and model rates. ".repeat(8);
  const expected = pricingFingerprint(`<p>${pricing}</p>`);
  assert.equal(pricingFingerprint(`<script>alert(1)</script >${pricing}<style>secret</style >`), expected);
  assert.equal(pricingFingerprint(`<SCRIPT type="text/javascript">alert(1)</SCRIPT\n>${pricing}`), expected);
  assert.equal(pricingFingerprint(`<script>ignored</script><style>ignored</style>${pricing}`), expected);
  assert.throws(() => pricingFingerprint("<script>alert(1)</script >short"), /too short/);
});
