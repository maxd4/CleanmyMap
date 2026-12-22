import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BadgeModal } from "./badge-modal";
import { projectEconomyVisualGrades } from "@/lib/gamification/progression/economy-badge-grades";

vi.mock("@/components/ui/modal-frame", () => ({
  ModalFrame: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/ui/site-preferences-provider", () => ({ useSitePreferences: () => ({ locale: "fr-FR" }) }));
vi.mock("@/lib/i18n/use-translation", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("badge modal", () => {
  it("shows the V3 grade and next qualified threshold", () => {
    const grades = projectEconomyVisualGrades("organisation", "organisation", 4);
    const html = renderToStaticMarkup(<BadgeModal isOpen onClose={() => {}} title="Organisation"
      description="Actions validées" total={4} step={100} family="organisation" unitLabel="actions" />);
    expect(html).toContain(grades.current!.label);
    expect(html).toContain(String(grades.next.threshold));
  });

  it("renders an unstarted family without a unit label", () => {
    const html = renderToStaticMarkup(<BadgeModal isOpen onClose={() => {}} title="Exploration"
      description="Lieux" total={0} step={5} family="explorer" />);
    expect(html).toContain("Exploration");
    expect(html).toContain("1");
  });
});
