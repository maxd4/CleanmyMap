import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sitemap from "./sitemap";
import { isPrivateAppPath, isPublicNoindexPath } from "@/lib/seo/indexability";

const content = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");

describe("public LLM discovery index", () => {
  it("contains a concise title and description followed by curated links", () => {
    expect(content).toMatch(/^# CleanMyMap\n\n> /);
    const links = [...content.matchAll(/^- \[[^\]\n]+\]\(([^)\s]+)\)(?:: .+)?$/gm)];
    expect(links.length).toBeGreaterThan(0);
    expect(links.length).toBe(content.split("\n").filter((line) => line.startsWith("- ")).length);
    const urls = links.map((match) => match[1]);
    expect(new Set(urls).size).toBe(urls.length);
    const sitemapPaths = new Set(sitemap().map((entry) => new URL(entry.url).pathname));

    for (const rawUrl of urls) {
      const url = new URL(rawUrl);
      expect(url.origin).toBe("https://cleanmymap.fr");
      expect(url.username).toBe("");
      expect(url.password).toBe("");
      expect(url.search).toBe("");
      expect(url.hash).toBe("");
      expect(sitemapPaths.has(url.pathname), url.pathname).toBe(true);
      expect(isPrivateAppPath(url.pathname)).toBe(false);
      expect(isPublicNoindexPath(url.pathname)).toBe(false);
    }
    for (const path of ["/", "/actions/map", "/methodologie", "/sections/open-data"]) {
      expect(urls).toContain(`https://cleanmymap.fr${path}`);
    }
  });
});
