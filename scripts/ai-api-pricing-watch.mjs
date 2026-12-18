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

function isTagNameStart(char) {
  return (char >= "a" && char <= "z") || (char >= "A" && char <= "Z");
}

function isTagBoundary(char) {
  return char === undefined || char === ">" || char === "/" || char === " "
    || char === "\t" || char === "\n" || char === "\r" || char === "\f";
}

function tagEnd(body, start) {
  let quote = null;
  for (let index = start; index < body.length; index += 1) {
    const char = body[index];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      return index + 1;
    }
  }
  return -1;
}

function visiblePricingText(body) {
  const parts = [];
  let cursor = 0;
  while (cursor < body.length) {
    const start = body.indexOf("<", cursor);
    if (start < 0) {
      parts.push(body.slice(cursor));
      break;
    }
    parts.push(body.slice(cursor, start));
    if (body.startsWith("<!--", start)) {
      const end = body.indexOf("-->", start + 4);
      parts.push(" ");
      if (end < 0) break;
      cursor = end + 3;
      continue;
    }
    const closing = body[start + 1] === "/";
    const nameStart = start + (closing ? 2 : 1);
    if (!isTagNameStart(body[nameStart])) {
      if (body[nameStart] !== "!" && body[nameStart] !== "?") {
        parts.push("<");
        cursor = start + 1;
        continue;
      }
    }
    let nameEnd = nameStart;
    while (nameEnd < body.length && !isTagBoundary(body[nameEnd])) nameEnd += 1;
    const name = body.slice(nameStart, nameEnd).toLowerCase();
    const end = tagEnd(body, nameEnd);
    if (end < 0) break;
    parts.push(" ");
    cursor = end;
    if (closing || (name !== "script" && name !== "style")) continue;

    // Raw-text elements end at the first matching closing tag, including
    // closing tags with whitespace or attributes. An unclosed block is discarded.
    while (cursor < body.length) {
      const candidate = body.indexOf("</", cursor);
      if (candidate < 0) return parts.join("");
      const candidateName = candidate + 2;
      const candidateEnd = candidateName + name.length;
      if (body.slice(candidateName, candidateEnd).toLowerCase() === name && isTagBoundary(body[candidateEnd])) {
        const closeEnd = tagEnd(body, candidateEnd);
        if (closeEnd < 0) return parts.join("");
        cursor = closeEnd;
        break;
      }
      cursor = candidate + 2;
    }
  }
  return parts.join("");
}

export function pricingFingerprint(body) {
  // Ignore markup and whitespace. Changes are review signals, never automatic price updates.
  const text = visiblePricingText(body).replace(/\s+/g, " ").trim();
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
