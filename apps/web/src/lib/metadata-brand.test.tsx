import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WebSiteJsonLd } from "@/components/seo/structured-data/navigation-data";
import { buildPageMetadata, metadata } from "./metadata";

describe("CleanMyMap SEO brand identity", () => {
  it("keeps the exact brand in global metadata without adding brand variants as keywords", () => {
    expect(metadata.title).toEqual({
      default: "CleanMyMap | Carte citoyenne de dépollution urbaine",
      template: "%s | CleanMyMap",
    });
    expect(metadata.creator).toBe("CleanMyMap");
    expect(metadata.publisher).toBe("CleanMyMap");
    expect(metadata.openGraph?.siteName).toBe("CleanMyMap");
    expect(metadata.authors).toEqual([
      { name: "CleanMyMap", url: expect.any(String) },
    ]);
    expect(metadata.keywords).toContain("CleanMyMap");
    expect(metadata.keywords).not.toContain("cleanmymap.fr");
    expect(metadata.keywords).not.toContain("CMM");
    expect(metadata.keywords).not.toContain("Clean My Map");
  });

  it("publishes the exact WebSite name and only the requested alternate names", () => {
    const markup = renderToStaticMarkup(<WebSiteJsonLd />);
    const contentStart = markup.indexOf(">") + 1;
    const contentEnd = markup.lastIndexOf("</script>");
    const json = contentStart > 0 && contentEnd > contentStart
      ? markup.slice(contentStart, contentEnd)
      : undefined;

    expect(json).toBeDefined();
    expect(JSON.parse(json!)).toMatchObject({
      "@type": "WebSite",
      name: "CleanMyMap",
      alternateName: ["cleanmymap.fr", "CMM"],
    });
    expect(JSON.parse(json!)).not.toHaveProperty("interactionStatistic");
    expect(JSON.parse(json!)).not.toHaveProperty("potentialAction");
    expect(json).not.toContain("Clean My Map");
  });

  it("keeps the page canonical and Open Graph URL on the same route", () => {
    const pageMetadata = buildPageMetadata("/actions/map", {
      title: "Carte des actions",
      description: "Explorer les actions publiques.",
      robots: { index: true, follow: true },
    });

    expect(pageMetadata.alternates?.canonical).toBe("/actions/map");
    expect(pageMetadata.openGraph).toMatchObject({
      url: "/actions/map",
      title: "Carte des actions",
      description: "Explorer les actions publiques.",
      images: metadata.openGraph && "images" in metadata.openGraph
        ? metadata.openGraph.images
        : undefined,
    });
    expect(pageMetadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Carte des actions",
      description: "Explorer les actions publiques.",
      images: metadata.twitter && "images" in metadata.twitter
        ? metadata.twitter.images
        : undefined,
    });
  });

  it("preserves explicitly supplied social metadata and defaults for omitted text", () => {
    const page = buildPageMetadata("/reports", {
      title: "Rapports",
      description: "Analyse des données.",
      openGraph: { title: "Rapports publics", description: "Données publiques." },
      twitter: { title: "Rapports CleanMyMap" },
    });
    expect(page.openGraph).toMatchObject({
      title: "Rapports publics",
      description: "Données publiques.",
      url: "/reports",
    });
    expect(page.twitter).toMatchObject({
      title: "Rapports CleanMyMap",
      description: "Analyse des données.",
    });
    const fallback = buildPageMetadata("/contact", {});
    expect(fallback.openGraph?.title).toEqual(metadata.openGraph?.title);
    expect(fallback.openGraph?.description).toEqual(metadata.openGraph?.description);
    expect(fallback.twitter?.title).toEqual(metadata.twitter?.title);
    expect(fallback.twitter?.description).toEqual(metadata.twitter?.description);
  });
});
