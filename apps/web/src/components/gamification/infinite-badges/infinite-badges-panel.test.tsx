import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { InfiniteBadgesPanel } from "./infinite-badges-panel";

vi.mock("./infinite-badge", () => ({
  InfiniteBadge: ({ family, total, onMilestoneReached }: {
    family: string; total: number;
    onMilestoneReached?: (payload: { level: number; title: string; icon: string }) => void;
  }) => <button onClick={() => onMilestoneReached?.({ level: 1, title: family, icon: "star" })}>{family}:{total}</button>,
}));
vi.mock("@/lib/i18n/use-translation", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../sensitive-zone-badge", () => ({ SensitiveZoneBadge: () => null }));

describe("profile badge panel", () => {
  it("renders the qualified V3 family counts", () => {
    const html = renderToStaticMarkup(<InfiniteBadgesPanel totals={{
      newPlaces: 8, organisationCount: 3, regularityCount: 2, versatilityCount: 1,
    }} />);
    expect(html).toContain("explorer:8");
    expect(html).toContain("organisation:3");
    expect(html).toContain("regularity:2");
    expect(html).toContain("versatility:1");
    expect(html).not.toContain("moderation:");
  });

  it("renders authorized moderation and empty qualified counts", () => {
    const html = renderToStaticMarkup(<InfiniteBadgesPanel totals={{
      newPlaces: 0, moderationProgression: { currentValue: 4 } as never,
    }} />);
    expect(html).toContain("moderation:4");
    expect(html).toContain("regularity:0");
    expect(html).toContain("versatility:0");
  });
});
