import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { UserIdentity } from "@/lib/authz";
import { signOutToPublicHome } from "@/components/account/account-menu-actions";

const clerkMocks = vi.hoisted(() => ({
  openUserProfile: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@clerk/nextjs", () => ({
  UserButton: Object.assign(
    ({ children }: { children?: React.ReactNode }) => React.createElement("button", { "aria-label": "Compte Clerk" }, children),
    {
      UserProfileLink: ({ url, label }: { url: string; label: string }) => React.createElement("a", { href: url }, label),
    },
  ),
  useClerk: () => ({
    openUserProfile: clerkMocks.openUserProfile,
    signOut: clerkMocks.signOut,
  }),
  useUser: () => ({ user: null }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/actions/history",
  useSearchParams: () => new URLSearchParams("tab=history&filter=water"),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; prefetch?: boolean }) => {
    const anchorProps = { ...props };
    delete anchorProps.prefetch;
    return React.createElement("a", { href, ...anchorProps }, children);
  },
}));
vi.mock("@/components/account/account-identity-chip", () => {
  const IdentityChip = () => React.createElement("div", { "data-testid": "identity-chip" });
  const MobileMenu = ({ accountHeader, accountActions }: { accountHeader?: React.ReactNode; accountActions?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "mobile-account-menu" },
      React.createElement("button", { type: "button", "aria-label": "Mon compte", "aria-expanded": false }),
      accountHeader,
      accountActions,
    );
  return {
    AccountIdentityChip: IdentityChip,
    AccountIdentityChipView: IdentityChip,
    MobileAccountMenu: MobileMenu,
    MobileAccountMenuView: MobileMenu,
    useAccountIdentityController: () => ({
      locale: "fr",
      handleActiveRoleMutation: vi.fn(),
      isUpdatingProfile: false,
      profileError: null,
      hasPendingPromotionRequest: false,
      gamificationBadges: [],
      profileMenuGroups: { openProfiles: ["benevole"], obtainedProfiles: [] },
      profileOptions: ["benevole"],
      isRoleMenuOpen: false,
      setIsRoleMenuOpen: vi.fn(),
      isBadgeMenuOpen: false,
      setIsBadgeMenuOpen: vi.fn(),
      isMobileMenuOpen: false,
      setIsMobileMenuOpen: vi.fn(),
    }),
  };
});
vi.mock("@/components/navigation/notification-bell", () => ({
  NotificationBell: () => React.createElement("button", { "aria-label": "Notifications (0 à traiter)" }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { AccountUserBubble, RibbonAccountActions, RibbonAccountActionsFallback } from "./app-navigation-ribbon-account";

function makeIdentity(overrides: Partial<UserIdentity> = {}): UserIdentity {
  return {
    userId: "user-1",
    displayName: "Membre",
    handle: "public_handle",
    firstName: null,
    username: null,
    email: null,
    currentLevel: 1,
    actorNameOptions: [],
    role: "benevole",
    activeRole: "benevole",
    activeProfile: "benevole",
    badges: [],
    ...overrides,
  };
}

describe("AccountUserBubble", () => {
  it("renders only the projected identity and keeps the activity dot decorative", () => {
    const markup = renderToStaticMarkup(
      React.createElement(AccountUserBubble, {
        identity: makeIdentity({
          username: "short_handle",
          handle: "short_handle",
          displayName: "Alexandrine De La Très Longue Vallée",
          currentLevel: 42,
        }),
        activityStatus: "active",
      }),
    );

    expect(markup).toContain('data-navigation-account-identity="true"');
    expect(markup).toContain('data-navigation-account-full-name="true"');
    expect(markup).toContain("Alexandrine De La Très Longue Vallée");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain("Compte Clerk");
  });

  it("shows the application handle when Clerk username is absent", () => {
    const markup = renderToStaticMarkup(
      React.createElement(AccountUserBubble, {
        identity: makeIdentity({ handle: "user_public" }),
        activityStatus: "active",
      }),
    );

    expect(markup).toContain("user_public");
    expect(markup).not.toContain("private@example.org");
  });

  it("does not make the activity dot an independent control", () => {
    const markup = renderToStaticMarkup(
      React.createElement(AccountUserBubble, {
        identity: makeIdentity({
          username: "inactive_handle",
          handle: "inactive_handle",
          displayName: "Sam User",
          currentLevel: 2,
        }),
        activityStatus: "inactive",
      }),
    );

    expect(markup).toContain("bg-rose-400");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain("aria-pressed");
  });

  it("preserves the current query in the global authentication actions", () => {
    const markup = renderToStaticMarkup(
      <RibbonAccountActions
        locale="fr"
        isAuthenticated={false}
        onTrackNavigation={() => undefined}
        ribbonChrome={{} as never}
        effectiveIdentity={null}
        identityForBubble={null}
        user={null}
        activity={{
          activityStatus: "active",
          isUpdatingActivityStatus: false,
          activityStatusError: null,
          handleActivityStatusToggle: async () => undefined,
        }}
      />,
    );

    expect(markup).toContain("redirect_url=%2Factions%2Fhistory%3Ftab%3Dhistory%26filter%3Dwater");
  });

  it("tracks both unauthenticated actions when clicked", () => {
    const onTrackNavigation = vi.fn();
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <RibbonAccountActions
          locale="fr"
          isAuthenticated={false}
          onTrackNavigation={onTrackNavigation}
          ribbonChrome={{} as never}
          effectiveIdentity={null}
          identityForBubble={null}
          user={null}
          activity={{
            activityStatus: "active",
            isUpdatingActivityStatus: false,
            activityStatusError: null,
            handleActivityStatusToggle: async () => undefined,
          }}
        />,
      );
    });

    act(() => {
      tree.root.findByProps({ "aria-label": "Se connecter à CleanMyMap" }).props.onClick({ preventDefault: () => undefined });
      tree.root.findByProps({ "aria-label": "Créer un compte CleanMyMap" }).props.onClick({ preventDefault: () => undefined });
    });

    expect(onTrackNavigation).toHaveBeenCalledTimes(2);
    expect(onTrackNavigation.mock.calls.map(([href, label]) => ({ href, label }))).toEqual([
      { href: "/sign-in?redirect_url=%2Factions%2Fhistory%3Ftab%3Dhistory%26filter%3Dwater", label: "Se connecter" },
      { href: "/sign-up?redirect_url=%2Factions%2Fhistory%3Ftab%3Dhistory%26filter%3Dwater", label: "S'inscrire" },
    ]);
  });

  it("keeps the authenticated notification, identity and activity controls mounted", () => {
    const markup = renderToStaticMarkup(
      <RibbonAccountActions
        locale="fr"
        isAuthenticated
        onTrackNavigation={() => undefined}
        ribbonChrome={{} as never}
        effectiveIdentity={{
          username: "active_handle",
          handle: "active_handle",
          displayName: "Sam User",
          currentLevel: 3,
          badges: [],
          role: "benevole",
          activeRole: "benevole",
        } as unknown as UserIdentity}
        identityForBubble={{
          username: "active_handle",
          handle: "active_handle",
          displayName: "Sam User",
          currentLevel: 3,
          badges: [],
          role: "benevole",
          activeRole: "benevole",
        } as unknown as UserIdentity}
        user={{
          username: "active_handle",
          firstName: "Sam",
          lastName: "User",
        } as never}
        activity={{
          activityStatus: "active",
          isUpdatingActivityStatus: false,
          activityStatusError: null,
          handleActivityStatusToggle: async () => undefined,
        }}
      />
    );

    expect(markup).toContain('aria-label="Notifications (0 à traiter)"');
    expect(markup).toContain('data-navigation-account-identity="true"');
    expect(markup).toContain("Mon compte");
    expect(markup).toContain("Statut : actif");
    expect(markup).toContain("Mon espace personnel");
    expect(markup).toContain("Paramètres du compte");
    expect(markup).toContain("Sécurité et connexion");
    expect(markup).toContain("Se déconnecter");
    expect(markup).not.toContain("Compte Clerk");
  });

  it("tracks the authenticated activity toggle and supports the English auth-page labels", async () => {
    const handleActivityStatusToggle = vi.fn().mockResolvedValue(undefined);
    const onTrackNavigation = vi.fn();
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <RibbonAccountActions
          locale="en"
          isAuthenticated
          onTrackNavigation={onTrackNavigation}
          ribbonChrome={{} as never}
          effectiveIdentity={null}
          identityForBubble={null}
          user={null}
          activity={{
            activityStatus: "inactive",
            isUpdatingActivityStatus: false,
            activityStatusError: null,
            handleActivityStatusToggle,
          }}
        />,
      );
    });

    expect(tree.root.findByProps({ "aria-label": "Notifications (0 à traiter)" })).toBeDefined();
    expect(tree.root.findAllByProps({ "aria-label": "Menu du profil actif" })).toHaveLength(0);

    let authPageTree!: ReactTestRenderer;
    act(() => {
      authPageTree = create(
        <RibbonAccountActionsFallback
          pathname="/sign-in"
          locale="en"
          isAuthenticated={false}
          onTrackNavigation={onTrackNavigation}
          ribbonChrome={{} as never}
          effectiveIdentity={null}
          identityForBubble={null}
          user={null}
          activity={{
            activityStatus: "active",
            isUpdatingActivityStatus: false,
            activityStatusError: null,
            handleActivityStatusToggle: async () => undefined,
          }}
        />,
      );
    });

    act(() => {
      authPageTree.root.findByProps({ "aria-label": "Sign in to CleanMyMap" }).props.onClick({ preventDefault: () => undefined });
      authPageTree.root.findByProps({ "aria-label": "Sign up for CleanMyMap" }).props.onClick({ preventDefault: () => undefined });
    });

    expect(onTrackNavigation).toHaveBeenCalledWith("/sign-in", "Sign in", null);
    expect(onTrackNavigation).toHaveBeenCalledWith("/sign-up", "Sign up", null);

    let authenticatedTree!: ReactTestRenderer;
    act(() => {
      authenticatedTree = create(
        <RibbonAccountActions
          locale="fr"
          isAuthenticated
          onTrackNavigation={onTrackNavigation}
          ribbonChrome={{} as never}
          effectiveIdentity={null}
          identityForBubble={{
            username: "active_handle",
            handle: "active_handle",
            displayName: "Sam User",
            currentLevel: 3,
          } as unknown as UserIdentity}
          user={{ username: "active_handle", firstName: "Sam", lastName: "User" } as never}
          activity={{
            activityStatus: "inactive",
            isUpdatingActivityStatus: false,
            activityStatusError: null,
            handleActivityStatusToggle,
          }}
        />,
      );
    });

    const statusButtons = authenticatedTree.root.findAllByProps({ "aria-label": "Statut : inactif" });
    expect(statusButtons).toHaveLength(1);
    expect(String(statusButtons[0].props.className)).toContain("min-h-11 min-w-11");
    await act(async () => {
      statusButtons[0].props.onClick();
    });
    expect(handleActivityStatusToggle).toHaveBeenCalledTimes(1);
  });

  it("keeps the mobile role/account menu accessible while Clerk user is still loading", () => {
    const markup = renderToStaticMarkup(
      <RibbonAccountActions
        locale="fr"
        isAuthenticated
        onTrackNavigation={() => undefined}
        ribbonChrome={{} as never}
        effectiveIdentity={{
          handle: "loading_handle",
          displayName: "Membre en cours",
          currentLevel: 4,
          role: "benevole",
          activeRole: "benevole",
          activeProfile: "benevole",
          badges: [],
        } as unknown as UserIdentity}
        identityForBubble={null}
        user={null}
        activity={{
          activityStatus: "active",
          isUpdatingActivityStatus: false,
          activityStatusError: null,
          handleActivityStatusToggle: async () => undefined,
        }}
      />,
    );

    expect(markup).toContain('data-testid="mobile-account-menu"');
    expect(markup).toContain("loading_handle");
    expect(markup).toContain("Statut : chargement...");
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain("disabled");
    expect(markup).toContain("min-h-11 min-w-11");
  });

  it("keeps the fallback authentication actions on the current route", () => {
    const markup = renderToStaticMarkup(
      <RibbonAccountActionsFallback
        pathname="/methodologie"
        locale="fr"
        isAuthenticated={false}
        onTrackNavigation={() => undefined}
        ribbonChrome={{} as never}
        effectiveIdentity={null}
        identityForBubble={null}
        user={null}
        activity={{
          activityStatus: "active",
          isUpdatingActivityStatus: false,
          activityStatusError: null,
          handleActivityStatusToggle: async () => undefined,
        }}
      />
    );

    expect(markup).toContain("redirect_url=%2Fmethodologie");
  });
});

describe("authenticated account menu actions", () => {
  it("renders personal and Clerk actions without nesting a UserButton", () => {
    const markup = renderToStaticMarkup(
      <RibbonAccountActions
        locale="fr"
        isAuthenticated
        onTrackNavigation={() => undefined}
        ribbonChrome={{} as never}
        effectiveIdentity={makeIdentity({ currentLevel: 3, username: "public_handle" })}
        identityForBubble={null}
        user={null}
        activity={{
          activityStatus: "active",
          isUpdatingActivityStatus: false,
          activityStatusError: null,
          handleActivityStatusToggle: async () => undefined,
        }}
      />,
    );

    expect(markup).toContain('href="/dashboard"');
    expect(markup).toContain('href="/reglages"');
    expect(markup).toContain("Sécurité et connexion");
    expect(markup).toContain("Se déconnecter");
    expect(markup).not.toContain('aria-label="Compte Clerk"');
  });

  it("redirects Clerk sign out to the public home page", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    await signOutToPublicHome(signOut);
    expect(signOut).toHaveBeenCalledWith({ redirectUrl: "/" });
  });
});
