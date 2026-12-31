import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuestAsciiBlock } from "./quest-ascii-block";

describe("QuestAsciiBlock", () => {
  it("renders responsive monospace content as a labeled image in French", () => {
    const html = renderToStaticMarkup(
      <QuestAsciiBlock
        content={"+---+\n| A |\n+---+"}
        ariaLabel="Synthetic text diagram"
        locale="fr"
        displayMode="exhaustif"
      />,
    );
    expect(html).toContain("role=\"img\"");
    expect(html).toContain("aria-label=\"Synthetic text diagram\"");
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("font-mono");
    expect(html).toContain("data-display-mode=\"exhaustif\"");
  });

  it("provides a nonempty English label when the supplied label is blank", () => {
    const html = renderToStaticMarkup(
      <QuestAsciiBlock content="01000001" ariaLabel=" " locale="en" displayMode="sobre" />,
    );
    expect(html).toContain("aria-label=\"Monospaced text block\"");
    expect(html).toContain("data-display-mode=\"sobre\"");
  });

  it("keeps the accessible block present in minimal mode", () => {
    const html = renderToStaticMarkup(
      <QuestAsciiBlock content="synthetic" ariaLabel="Synthetic block" locale="en" displayMode="minimaliste" />,
    );
    expect(html).toContain("role=\"img\"");
    expect(html).toContain("aria-label=\"Synthetic block\"");
    expect(html).toContain("data-display-mode=\"minimaliste\"");
  });
});
