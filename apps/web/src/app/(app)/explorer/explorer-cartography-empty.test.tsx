import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExplorerCartographyEmpty } from "./explorer-cartography-empty";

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
});
