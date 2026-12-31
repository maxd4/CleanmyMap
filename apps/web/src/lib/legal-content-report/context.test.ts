import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildLegalContentReportHref,
  normalizeLegalContentUrl,
  readLegalContentReportContext,
} from "./context";

const actionPopup = readFileSync(new URL("../../components/actions/map/popup/action-popup-content-single.tsx", import.meta.url), "utf8");
const spogomiPage = readFileSync(new URL("../../app/(app)/spogomi/[eventSlug]/page.tsx", import.meta.url), "utf8");

describe("legal content report context", () => {
  it("builds one encoded internal report link from a public content path", () => {
    const href = buildLegalContentReportHref({
      contentPath: "/spogomi/edition-a?tab=overview",
      contentType: "Événement SPOGOMI public",
      contentId: "event / 42",
    });
    const parsed = new URL(href, "https://cleanmymap.test");

    expect(parsed.pathname).toBe("/signaler-contenu-illicite");
    expect(parsed.searchParams.get("contentUrl")).toBe("https://cleanmymap.fr/spogomi/edition-a?tab=overview");
    expect(parsed.searchParams.get("contentType")).toBe("Événement SPOGOMI public");
    expect(parsed.searchParams.get("contentId")).toBe("event / 42");
  });

  it("prefills only absolute HTTP(S) content URLs and trims optional context", () => {
    const params = new URLSearchParams({
      contentUrl: "https://cleanmymap.fr/actions/map?id=action-1",
      contentType: " Action publique ",
      contentId: " action-1 ",
    });
    expect(readLegalContentReportContext(params)).toEqual({
      contentUrl: "https://cleanmymap.fr/actions/map?id=action-1",
      contentType: "Action publique",
      contentId: "action-1",
    });
  });

  it.each(["javascript:alert(1)", "not a URL", "//attacker.test/content"]) (
    "rejects an unsafe or malformed content URL: %s",
    (value) => {
      expect(normalizeLegalContentUrl(value)).toBeNull();
      expect(readLegalContentReportContext(new URLSearchParams({ contentUrl: value })).contentUrl).toBe("");
    },
  );

  it("wires the same encoded reporting helper into public action and SPOGOMI surfaces", () => {
    expect(actionPopup).toContain("buildLegalContentReportHref");
    expect(actionPopup).toContain('contentPath: "/actions/map"');
    expect(actionPopup).toContain("Signaler ce contenu");
    expect(spogomiPage).toContain("buildLegalContentReportHref");
    expect(spogomiPage).toContain("Événement SPOGOMI public");
    expect(spogomiPage).toContain("Signaler ce contenu");
  });
});
