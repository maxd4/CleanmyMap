import { describe, expect, it } from "vitest";
import robots from "./robots";
import sitemap from "./sitemap";
import {
  PRIVATE_APP_ROUTE_PREFIXES,
  getPrivateSectionRoutes,
} from "@/lib/seo/indexability";

describe("crawler discovery policy", () => {
  it("explicitly allows search crawlers without removing private crawl exclusions", () => {
    const metadata = robots();
    const rules = Array.isArray(metadata.rules) ? metadata.rules : [metadata.rules];
    for (const bot of ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"]) {
      const rule = rules.find((candidate) => [candidate.userAgent].flat().includes(bot));
      expect(rule?.allow).toBe("/");
      expect(rule?.disallow).toEqual(expect.arrayContaining([
        ...PRIVATE_APP_ROUTE_PREFIXES,
        ...getPrivateSectionRoutes(),
        "/api/",
      ]));
    }
    const claudeTraining = rules.find((candidate) => candidate.userAgent === "ClaudeBot");
    expect(claudeTraining?.disallow).toBe("/");
    const origin = new URL(sitemap()[0].url).origin;
    expect(metadata.sitemap).toBe(`${origin}/sitemap.xml`);
  });
});
