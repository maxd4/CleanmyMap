import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { InfiniteBadgeView } from "./infinite-badge-view";
import { buildInfiniteBadgeModel } from "./infinite-badge.model";

vi.mock("@/components/ui/site-preferences-provider", () => ({ useSitePreferences: () => ({ locale: "fr-FR" }) }));
vi.mock("@/components/gamification/badge-emblem", () => ({
  BadgeEmblem: ({ missionId }: { missionId: string }) => <span>{missionId}</span>,
}));
vi.mock("@/components/gamification/badge-surface", () => ({ BadgeSurface: () => <span>surface</span> }));
vi.mock("@/components/gamification/badge-ui", () => ({
  getGamificationBadgeState: () => "actif", GamificationStatePill: () => null,
}));
vi.mock("./badge-modal", () => ({ BadgeModal: () => null }));

describe("badge view", () => {
  it("renders the canonical mission identity and qualified progress", () => {
    const model = buildInfiniteBadgeModel({ icon: "star", title: "Retour", total: 3, step: 1, family: "product-feedback" });
    const html = renderToStaticMarkup(<InfiniteBadgeView description="Retours validés" total={3}
      step={1} unitLabel="retours" family="product-feedback" model={model}
      isOpen={false} onOpen={() => {}} onClose={() => {}} />);
    expect(html).toContain("product_feedback");
    expect(html).toContain("Retours validés");
  });

  it("renders a generic badge without a mission identity", () => {
    const model = buildInfiniteBadgeModel({ icon: "star", title: "Impact", total: 1, step: 2 });
    const html = renderToStaticMarkup(<InfiniteBadgeView description="Impact" total={1} step={2}
      model={model} isOpen={false} onOpen={() => {}} onClose={() => {}} />);
    expect(html).toContain("surface");
  });
});
