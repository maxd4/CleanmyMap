import { describe, expect, it } from "vitest";
import robots from "./robots";
import sitemap from "./sitemap";
import {
  PRIVATE_APP_ROUTE_PREFIXES,
  getPrivateSectionRoutes,
} from "@/lib/seo/indexability";

// Exercise prefix/wildcard matching for the limited robots rules emitted here.
// robots.txt is a crawl directive, not an authorization control.
function matchesPattern(path: string, pattern: string): boolean {
  const anchored = pattern.endsWith("$");
  const value = anchored ? pattern.slice(0, -1) : pattern;
  const expression = value.split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${expression}${anchored ? "$" : ""}`).test(path);
}

describe("crawler discovery policy", () => {
  const metadata = robots();
  const rules = Array.isArray(metadata.rules) ? metadata.rules : [metadata.rules];
  const findRule = (bot: string) => rules.find((candidate) => [candidate.userAgent].flat().includes(bot));
  const privatePaths = [
    ...PRIVATE_APP_ROUTE_PREFIXES,
    ...getPrivateSectionRoutes(),
    "/api/private",
    "/spogomi/nouveau",
    "/spogomi/mes-evenements",
    "/spogomi/coupe-paris/gestion",
    "/spogomi/coupe-paris/espace",
    "/spogomi/coupe-paris/gestion/detail",
  ];

  it("allows public discovery for each search crawler and preserves private exclusions", () => {
    for (const bot of ["*", "BingBot", "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"]) {
      const rule = findRule(bot);
      expect(rule?.allow).toBe("/");
      const disallows = [rule?.disallow].flat().filter((pattern): pattern is string => typeof pattern === "string");
      for (const path of privatePaths) {
        expect(disallows.some((pattern) => matchesPattern(path, pattern)), `${bot}: ${path}`).toBe(true);
      }
      for (const entry of sitemap()) {
        const path = new URL(entry.url).pathname;
        expect(disallows.some((pattern) => matchesPattern(path, pattern)), `${bot}: ${path}`).toBe(false);
      }
      expect(disallows.some((pattern) => matchesPattern("/spogomi/coupe-paris", pattern))).toBe(false);
    }
  });

  it("keeps the historical training policy and private exclusions", () => {
    expect(findRule("ClaudeBot")?.disallow).toBe("/");
    expect(findRule("GPTBot")?.allow).toEqual(["/explorer", "/methodologie", "/learn"]);
    expect(findRule("ChatGPT-User")?.allow).toEqual(["/explorer", "/methodologie"]);
    expect(findRule("Google-Extended")?.allow).toBe("/");
    for (const bot of ["GPTBot", "ChatGPT-User", "Google-Extended"]) {
      const disallows = [findRule(bot)?.disallow].flat().filter((pattern): pattern is string => typeof pattern === "string");
      for (const path of privatePaths) {
        expect(disallows.some((pattern) => matchesPattern(path, pattern)), `${bot}: ${path}`).toBe(true);
      }
    }
    expect(metadata.sitemap).toBe(`${new URL(sitemap()[0].url).origin}/sitemap.xml`);
  });
});
