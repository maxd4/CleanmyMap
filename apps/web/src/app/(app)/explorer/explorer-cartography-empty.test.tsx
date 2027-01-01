import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExplorerCartographyEmpty, ExplorerCartographyView } from "./explorer-cartography-empty";

describe("ExplorerCartographyEmpty", () => {
  it.each([
    ["fr", "Cartographie du site", "La cartographie sera affichée lorsque des pages auront été approuvées pour publication."],
    ["en", "Site map", "The map will appear when pages have been approved for publication."],
  ] as const)("renders the %s empty state accessibly", (locale, title, description) => {
    const markup = renderToStaticMarkup(<ExplorerCartographyEmpty locale={locale} />);
    expect(markup).toContain(`<h2 id="explorer-cartography-title"`);
    expect(markup).toContain(`aria-labelledby="explorer-cartography-title"`);
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain(title);
    expect(markup).toContain(description);
    expect(markup).not.toMatch(/page_id|Google Sheets|private|internal|admin|direction/i);
  });

  it("renders safe entries as keyboard-focusable links and omits unsafe routes", () => {
    const markup = renderToStaticMarkup(
      <ExplorerCartographyView
        locale="fr"
        entries={[
          { pageId: "safe", title: "Page sûre", route: "/ok?x=1", relations: [] },
          { pageId: "unsafe", title: "Page distante", route: "//evil.example", relations: [] },
          { pageId: "spaced", title: "Page avec espace", route: "/ok path", relations: [] },
        ]}
      />,
    );

    expect(markup).toContain("Page sûre");
    expect(markup).toContain('href="/ok?x=1"');
    expect(markup).toContain("focus-visible:outline-2");
    expect(markup).not.toContain("Page distante");
    expect(markup).not.toContain('href="//evil.example"');
    expect(markup).not.toContain("Page avec espace");
    expect(markup).not.toContain('href="/ok path"');
  });
});
