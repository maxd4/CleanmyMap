import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardHomePanel } from "./dashboard-home-panel";

const mocks = vi.hoisted(() => ({
  getDashboardRoleActions: vi.fn((profile: string) => profile === "member" ? [] : [{ href: "/actions/new" }]),
}));
vi.mock("@/lib/dashboard/role-actions", () => ({ getDashboardRoleActions: mocks.getDashboardRoleActions }));
vi.mock("@/components/navigation/role-primary-actions", () => ({ RolePrimaryActions: () => null }));
vi.mock("@/lib/profiles", () => ({ getProfileLabel: (profile: string) => profile }));
vi.mock("@/lib/accueil-pilotage-routes", () => ({ buildProfileRoute: () => "/profil" }));
vi.mock("@/lib/dashboard/tabs", () => ({ dashboardTabHref: () => "/dashboard?tab=notifications" }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children }: { children: React.ReactNode }) => <section>{children}</section> }));
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

describe("DashboardHomePanel", () => {
  it("renders both canonical CTAs in French and English and preserves role-specific action", () => {
    const french = renderToStaticMarkup(<DashboardHomePanel profile={"member" as never} locale="fr" />);
    expect(french).toContain('href="/reports?tab=empreinte-ia"');
    expect(french).toContain('href="/reports?tab=quotas"');
    expect(french).toContain('href="/learn/comprendre"');
    expect(french).toContain('href="/methodologie"');
    expect(french).toContain('href="/actions/new"');
    const english = renderToStaticMarkup(<DashboardHomePanel profile={"admin" as never} locale="en" />);
    expect(english).toContain("My AI footprint");
    expect(english).toContain("Service quotas");
    expect(english).toContain("Your priority links");
    expect(english).not.toContain('href="/actions/new"');
  });
});
