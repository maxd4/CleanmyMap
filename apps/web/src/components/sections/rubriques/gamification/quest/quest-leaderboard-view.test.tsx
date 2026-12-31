import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuestLeaderboardView } from "./quest-leaderboard-view";

describe("QuestLeaderboardView", () => {
  it("shows uncapped scores and French labels in all display modes", () => {
    for (const displayMode of ["exhaustif", "minimaliste", "sobre"] as const) {
      const html = renderToStaticMarkup(
        <QuestLeaderboardView
          items={[{ displayHandle: "clean-player", discoveredCount: 12, baseTotal: 10 }]}
          locale="fr"
          displayMode={displayMode}
        />,
      );
      expect(html).toContain("Classement collaboratif");
      expect(html).toContain("Trouvés / base");
      expect(html).toContain("12 / 10");
      expect(html).toContain(`data-quest-mode="${displayMode}"`);
    }
  });

  it("renders an English empty state", () => {
    const html = renderToStaticMarkup(<QuestLeaderboardView items={[]} locale="en" displayMode="sobre" />);
    expect(html).toContain("Collaborative leaderboard");
    expect(html).toContain("No results are available.");
  });
});
