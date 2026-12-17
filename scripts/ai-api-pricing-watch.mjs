import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const baselinePath = fileURLToPath(new URL("./ai-api-pricing-watch-baseline.json", import.meta.url));
export const PRICING_SOURCES = {
  openai: "https://developers.openai.com/api/docs/pricing.md",
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing.md",
  google: "https://ai.google.dev/gemini-api/docs/pricing",
  mistral: "https://docs.mistral.ai/inference/pricing.md",
  deepseek: "https://api-docs.deepseek.com/quick_start/pricing/",
  alibaba: "https://help.aliyun.com/en/model-studio/qwen3-30b-a3b",
};

export function pricingFingerprint(body) {
  // Ignore markup and whitespace. Changes are review signals, never automatic price updates.
  const text = body.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (text.length < 200) throw new Error("Pricing source response is too short");
  return createHash("sha256").update(text).digest("hex");
}
export async function inspectPricingSources(fetchImpl = fetch) {
  const result = {};
  for (const [operator, url] of Object.entries(PRICING_SOURCES)) {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(45_000), headers: { "user-agent": "CleanMyMap-pricing-review/1.0" } });
    if (!response.ok) throw new Error(`${operator}: HTTP ${response.status}`);
    result[operator] = { url, sha256: pricingFingerprint(await response.text()) };
  }
  return result;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const current = await inspectPricingSources();
    if (process.argv.includes("--record")) {
      await writeFile(baselinePath, JSON.stringify(current, null, 2) + "\n");
      process.stdout.write("Recorded source fingerprints. Review tariff changes manually.\n");
    } else {
      const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
      const changed = Object.keys(current).filter(key => current[key].sha256 !== baseline[key]?.sha256 || current[key].url !== baseline[key]?.url);
      if (changed.length) throw new Error(`Pricing sources require review: ${changed.join(", ")}`);
      process.stdout.write("Pricing source fingerprints unchanged.\n");
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`); process.exitCode = 1;
  }
}
