import { describe, expect, it } from "vitest";
import robots from "./robots";
import sitemap from "./sitemap";
import {
  PRIVATE_APP_ROUTE_PREFIXES,
  PRIVATE_SPOGOMI_ROBOTS_PATHS,
  getPrivateSectionRoutes,
  isPrivateAppPath,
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
    const generalRule = rules.find((candidate) => candidate.userAgent === "*");
    expect(generalRule?.disallow).toEqual(expect.arrayContaining([...PRIVATE_SPOGOMI_ROBOTS_PATHS]));
    expect(isPrivateAppPath("/spogomi/coupe-paris/gestion")).toBe(true);
    expect(isPrivateAppPath("/spogomi/coupe-paris/espace")).toBe(true);
    expect(isPrivateAppPath("/spogomi/nouveau")).toBe(true);
    expect(isPrivateAppPath("/spogomi/mes-evenements")).toBe(true);
    expect(isPrivateAppPath("/spogomi/assistance")).toBe(true);
    expect(isPrivateAppPath("/spogomi/coupe-paris/equipe")).toBe(true);
    expect(isPrivateAppPath("/spogomi/coupe-paris")).toBe(false);
    expect(isPrivateAppPath("/spogomi/demonstration/cachan")).toBe(false);
    expect(generalRule?.disallow).not.toContain("/spogomi/");

    const claudeTraining = rules.find((candidate) => candidate.userAgent === "ClaudeBot");
    expect(claudeTraining?.disallow).toBe("/");
    const gptTraining = rules.find((candidate) => candidate.userAgent === "GPTBot");
    expect(gptTraining?.allow).toEqual(["/explorer", "/methodologie", "/learn"]);
    const origin = new URL(sitemap()[0].url).origin;
    expect(metadata.sitemap).toBe(`${origin}/sitemap.xml`);
  });
});
