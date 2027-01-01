// @vitest-environment jsdom

import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const clerkMocks = vi.hoisted(() => ({
  openUserProfile: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@clerk/nextjs", () => ({
  useClerk: () => clerkMocks,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, onClick, prefetch: _prefetch, ...props }: React.ComponentProps<"a"> & { href: string; prefetch?: boolean }) => {
    return (
      <a
        href={href}
        data-prefetch={String(_prefetch ?? "")}
        {...props}
        onClick={(event) => {
          event.preventDefault();
          onClick?.(event);
        }}
      >
        {children}
      </a>
    );
  },
}));

import { AccountMenuActions } from "./account-menu-actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AccountMenuActions behavior", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    vi.restoreAllMocks();
  });

  function render(overrides: Partial<React.ComponentProps<typeof AccountMenuActions>> = {}) {
    const onTrackNavigation = vi.fn();
    const onActivityStatusChange = vi.fn();
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(
        <AccountMenuActions
          locale="fr"
          activityStatus="active"
          isUpdatingActivityStatus={false}
          activityStatusError={null}
          onActivityStatusChange={onActivityStatusChange}
          onClose={() => undefined}
          onTrackNavigation={onTrackNavigation}
          {...overrides}
        />,
      );
    });
    return { onTrackNavigation, onActivityStatusChange };
  }

  it("tracks account destinations, opens the existing Clerk profile, and signs out to /", async () => {
    clerkMocks.openUserProfile.mockClear();
    clerkMocks.signOut.mockClear();
    const { onTrackNavigation } = render();

    act(() => {
      host.querySelector<HTMLAnchorElement>('a[href="/dashboard"]')?.click();
    });
    expect(onTrackNavigation).toHaveBeenCalledWith("/dashboard", "Mon espace personnel", null);
    expect(host.querySelector('a[href="/reglages"]')?.textContent).toContain("Paramètres du compte");

    act(() => {
      [...host.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
        .find((button) => button.textContent?.includes("Sécurité et connexion"))
        ?.click();
    });
    expect(clerkMocks.openUserProfile).toHaveBeenCalledOnce();
    expect(clerkMocks.openUserProfile).toHaveBeenCalledWith(expect.objectContaining({
      customPages: [{ label: "Profil CleanMyMap", url: "/profil" }],
    }));

    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
        .find((button) => button.textContent?.includes("Se déconnecter"))
        ?.click();
    });
    expect(clerkMocks.signOut).toHaveBeenCalledWith({ redirectUrl: "/" });
  });

  it("shows a localized sign-out error and keeps the menu usable after rejection", async () => {
    clerkMocks.signOut.mockRejectedValueOnce(new Error("Clerk unavailable"));
    const { onActivityStatusChange } = render();

    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
        .find((button) => button.textContent?.includes("Se déconnecter"))
        ?.click();
    });

    expect(host.querySelector('[role="alert"]')?.textContent).toBe("La déconnexion n’a pas abouti. Réessayez.");
    expect(host.querySelector('button[role="menuitem"]')?.isConnected).toBe(true);
    const status = host.querySelector<HTMLButtonElement>('button[role="switch"]');
    expect(status?.disabled).toBe(false);
    act(() => status?.click());
    expect(onActivityStatusChange).toHaveBeenCalledOnce();
  });

  it("exposes switch, saving, loading and error states accessibly", () => {
    const { onActivityStatusChange } = render({
      isUpdatingActivityStatus: true,
      activityStatusError: "Statut refusé.",
    });
    const status = host.querySelector<HTMLButtonElement>('button[role="switch"]');

    expect(status?.getAttribute("aria-checked")).toBe("true");
    expect(status?.getAttribute("aria-busy")).toBe("true");
    expect(status?.disabled).toBe(true);
    expect(status?.textContent).toContain("Enregistrement...");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Statut refusé.");
    expect(onActivityStatusChange).not.toHaveBeenCalled();
  });
});
