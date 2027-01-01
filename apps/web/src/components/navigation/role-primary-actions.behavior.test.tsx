// @vitest-environment jsdom

import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  locale: "fr" as "fr" | "en",
  displayMode: "exhaustif" as "exhaustif" | "minimaliste" | "sobre",
  trackRoleCtaClick: vi.fn(),
}));

const ADMIN_MAX_CTA_CASES = (["admin", "max"] as const).flatMap((profile) =>
  (["fr", "en"] as const).flatMap((locale) =>
    (["exhaustif", "sobre", "minimaliste"] as const).map((displayMode) => ({
      profile,
      locale,
      displayMode,
    })),
  ),
);

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    onClick,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  }) => (
    <a
      href={href}
      {...props}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
    >
      {children}
    </a>
  ),
}));

vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => ({
    locale: mocks.locale,
    displayMode: mocks.displayMode,
  }),
}));

vi.mock("@/lib/analytics/navigation-client", () => ({
  trackRoleCtaClick: mocks.trackRoleCtaClick,
}));

import { RolePrimaryActions } from "./role-primary-actions";
import { getProfileActions } from "@/lib/profiles";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("RolePrimaryActions behavior", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    mocks.locale = "fr";
    mocks.displayMode = "exhaustif";
    mocks.trackRoleCtaClick.mockReset();
  });

  function render(profile: React.ComponentProps<typeof RolePrimaryActions>["profile"], props = {}) {
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(<RolePrimaryActions profile={profile} {...props} />);
    });
  }

  it("renders every allowed volunteer action and tracks its semantic slot", () => {
    render("benevole");

    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>("a"));
    expect(links).toHaveLength(4);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/actions/new",
      "/sections/rejoindre-une-action",
      "/actions/map",
      "/learn/comprendre",
    ]);
    expect(host.textContent).toContain("Faire maintenant");
    expect(host.textContent).toContain("Prioritaire");
    expect(host.textContent).toContain("Vérifier la carte");
    expect(host.textContent).toContain("Vulgarisation");
    expect(host.textContent).toContain("Rapide");

    act(() => {
      links.forEach((link) => link.click());
    });

    expect(mocks.trackRoleCtaClick.mock.calls.map(([payload]) => payload.ctaType)).toEqual([
      "primary",
      "secondary",
      "additional",
      "additional",
    ]);
    expect(mocks.trackRoleCtaClick).toHaveBeenCalledWith(
      expect.objectContaining({
        profile: "benevole",
        href: "/actions/new",
        label: "Créer une action",
      }),
    );
  });

  it("keeps light action-card labels readable when dark-theme tokens are active", () => {
    render("benevole", { tone: "light" });

    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>("a"));
    expect(links[0]?.className).toContain("text-emerald-950");
    expect(links[1]?.className).toContain("text-slate-900");
    expect(links[1]?.querySelectorAll("p")[2]?.className).toContain("text-slate-600");
  });

  it("preserves English labels and dark theme styling for a privileged profile", () => {
    mocks.locale = "en";
    render("admin", { tone: "dark", title: "Admin actions" });

    const section = host.querySelector("section")!;
    expect(section.className).toContain("bg-black/25");
    expect(host.querySelector("h2")?.textContent).toBe("Admin actions");
    expect(host.textContent).toContain("Act now");
    expect(host.textContent).toContain("Priority");
    expect(host.textContent).toContain("Creator inbox");
    expect(host.querySelector('a[href="/admin/console"]')).toBeNull();

    const links = host.querySelectorAll<HTMLAnchorElement>("a");
    act(() => links[1]?.click());
    expect(mocks.trackRoleCtaClick).toHaveBeenCalledWith(
      expect.objectContaining({
        profile: "admin",
        ctaType: "secondary",
        label: "Export data",
      }),
    );
  });

  it.each(ADMIN_MAX_CTA_CASES)("keeps $profile CTAs authorized in $locale / $displayMode", ({ profile, locale, displayMode }) => {
    mocks.locale = locale;
    mocks.displayMode = displayMode;
    render(profile);
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>("a"));
    const expectedActions = getProfileActions(profile);
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      expectedActions.map((action) => action.href),
    );
    for (const [index, action] of expectedActions.entries()) {
      expect(links[index]?.textContent).toContain(action.label[locale]);
      expect(links[index]?.textContent).toContain(action.description[locale]);
    }
    if (profile === "admin") {
      expect(host.querySelector('a[href="/admin/console"]')).toBeNull();
      expect(host.querySelector('a[href="/admin/brigade-verte"]')).toBeNull();
      expect(links.some((link) => link.getAttribute("href") === "/admin")).toBe(true);
    } else {
      expect(host.querySelectorAll('a[href="/admin/console"]')).toHaveLength(1);
      expect(host.querySelector('a[href="/admin"]')).not.toBeNull();
    }
  });

  it.each(["minimaliste", "sobre"] as const)("preserves every CTA and its tracking in %s", (mode) => {
    mocks.locale = "en";
    mocks.displayMode = mode;
    render("scientifique");
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>("a"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      getProfileActions("scientifique").map((action) => action.href),
    );
    expect(links[0]?.getAttribute("href")).toBe("/reports");
    expect(host.textContent).toContain("Analyze impact");
    expect(host.textContent).toContain("Priority");
    expect(links.every((link) => !link.className.includes("scale-105"))).toBe(true);
    act(() => { links.forEach((link) => link.click()); });
    expect(mocks.trackRoleCtaClick.mock.calls.map(([payload]) => payload.href)).toEqual(
      getProfileActions("scientifique").map((action) => action.href),
    );
  });

  it("uses a neutral token-based surface in sobre without removing business actions", () => {
    mocks.displayMode = "sobre";
    render("entreprise", { tone: "warm", title: "Partenariats" });

    expect(host.querySelector("section")?.className).not.toContain("bg-[linear-gradient");
    expect(host.querySelector("section")?.className).toContain("transition-none");
    expect(host.querySelector("h2")?.textContent).toBe("Partenariats");
    expect(host.querySelectorAll("a")).toHaveLength(getProfileActions("entreprise").length);
    expect(host.textContent).toContain("Ouvrir l’espace entreprise");
  });
});
