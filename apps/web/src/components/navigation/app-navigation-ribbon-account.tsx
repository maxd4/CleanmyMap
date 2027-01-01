"use client";

import { useUser } from "@clerk/nextjs";
import { LogIn, UserPlus, UserRound } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";

import type { UserIdentity } from "@/lib/authz";
import { AccountMenuActions } from "@/components/account/account-menu-actions";
import {
  AccountIdentityChipView,
  MobileAccountMenuView,
  useAccountIdentityController,
} from "@/components/account/account-identity-chip";
import { NotificationBell } from "@/components/navigation/notification-bell";
import { CmmButton } from "@/components/ui/cmm-button";
import type { ActivityStatus } from "@/lib/account/activity-status";
import type { Locale } from "@/lib/ui/preferences";
import { cn } from "@/lib/utils";
import {
  buildCurrentInternalRoute,
  buildSignInRedirectHref,
  buildSignUpRedirectHref,
  resolveSafeAuthRedirect,
} from "@/lib/auth/redirect-url";
import { useLocationHash } from "@/hooks/use-location-hash";

import type { RibbonChrome } from "./app-navigation-ribbon-theme";
import type { RibbonActivityState } from "./app-navigation-ribbon-activity";

import type { AppProfile } from "@/lib/profiles";

export type AppNavigationRibbonProps = {
  currentProfile?: AppProfile;
  profileLabel?: string;
  identity?: UserIdentity | null;
};

export type RibbonNavigationTracker = (
  href: string,
  label: string,
  spaceId: string | null,
) => void;

export type ClerkUserLike = NonNullable<ReturnType<typeof useUser>["user"]>;

export function AccountUserBubble({
  identity,
  activityStatus,
  locale = "fr",
}: {
  identity: UserIdentity;
  activityStatus: ActivityStatus;
  locale?: Locale;
}) {
  return (
    <span
      data-navigation-account-identity
      className="flex min-w-0 items-center gap-2"
    >
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-emerald-100">
        <UserRound className="h-4 w-4" aria-hidden="true" />
        <span aria-hidden="true" className={cn("absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-slate-950", activityStatus === "active" ? "bg-emerald-400" : "bg-rose-400")} />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-xs font-bold">
          {identity.handle} · {locale === "fr" ? "Niv." : "Lvl."} {identity.currentLevel}
        </span>
        <span data-navigation-account-full-name className="block truncate text-xs font-medium text-slate-300">
          {identity.displayName}
        </span>
      </span>
    </span>
  );
}

type RibbonAccountActionsProps = {
  locale: Locale;
  isAuthenticated: boolean;
  onTrackNavigation: RibbonNavigationTracker;
  ribbonChrome: RibbonChrome;
  effectiveIdentity: UserIdentity | null;
  identityForBubble: UserIdentity | null;
  user: ClerkUserLike | null;
  activity: RibbonActivityState;
};

type RibbonAccountActionsViewProps = RibbonAccountActionsProps & {
  returnRoute: string;
  referralCode?: string;
};

function AuthenticatedAccountActions({
  locale,
  ribbonChrome,
  onTrackNavigation,
  effectiveIdentity,
  identityForBubble,
  user,
  activity: {
    activityStatus,
    isUpdatingActivityStatus,
    activityStatusError,
    handleActivityStatusToggle,
  },
}: Pick<
  RibbonAccountActionsViewProps,
  "locale" | "ribbonChrome" | "onTrackNavigation" | "effectiveIdentity" | "identityForBubble" | "user" | "activity"
>) {
  const controller = useAccountIdentityController(effectiveIdentity);
  const mobileIdentity = identityForBubble ?? effectiveIdentity;
  const triggerActivityToggle = () => {
    void /* fire-and-forget -- the account bubble owns activity update state and errors. */ handleActivityStatusToggle();
  };

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2 lg:gap-3">
      <NotificationBell ribbonChrome={ribbonChrome} />
      {mobileIdentity ? (
        <div className="flex min-w-0 items-center">
          <MobileAccountMenuView
            identity={mobileIdentity}
            activityStatus={activityStatus}
            controller={controller}
            accountActions={
              <AccountMenuActions
                locale={locale}
                activityStatus={activityStatus}
                isUpdatingActivityStatus={isUpdatingActivityStatus}
                isAccountLoading={!user}
                activityStatusError={activityStatusError}
                onActivityStatusChange={triggerActivityToggle}
                onClose={() => controller.setIsMobileMenuOpen(false)}
                onTrackNavigation={onTrackNavigation}
              />
            }
            accountHeader={
              <AccountUserBubble identity={mobileIdentity} activityStatus={activityStatus} locale={locale} />
            }
          />
        </div>
      ) : null}
      <div className="hidden xl:flex xl:items-center xl:gap-2 lg:gap-3">
        {effectiveIdentity ? (
          <AccountIdentityChipView identity={effectiveIdentity} controller={controller} />
        ) : null}
      </div>
    </div>
  );
}

function RibbonAccountActionsView({
  locale,
  isAuthenticated,
  onTrackNavigation,
  ribbonChrome,
  effectiveIdentity,
  identityForBubble,
  user,
  returnRoute,
  referralCode,
  activity,
}: RibbonAccountActionsViewProps) {
  const signInHref = buildSignInRedirectHref(returnRoute, { referralCode });
  const signUpHref = buildSignUpRedirectHref(returnRoute, { referralCode });

  return (
    <div className="flex min-w-0 items-center gap-2 lg:gap-3">
            {!isAuthenticated ? (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <CmmButton
                  href={signInHref}
                  prefetch={false}
                  ariaLabel={locale === "fr" ? "Se connecter à CleanMyMap" : "Sign in to CleanMyMap"}
                  onClick={() => onTrackNavigation(signInHref, locale === "fr" ? "Se connecter" : "Sign in", null)}
                  tone="critical"
                  variant="pill"
                  className="cmm-ribbon-text h-11 min-h-11 w-11 min-w-11 shrink-0 whitespace-nowrap px-0 font-bold sm:h-11 sm:w-auto sm:px-3.5 xl:h-10 xl:min-h-0"
                >
                  <LogIn className="h-4 w-4 sm:hidden" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {locale === "fr" ? "Se connecter" : "Sign in"}
                  </span>
                </CmmButton>
                <CmmButton
                  href={signUpHref}
                  prefetch={false}
                  ariaLabel={locale === "fr" ? "Créer un compte CleanMyMap" : "Sign up for CleanMyMap"}
                  onClick={() => onTrackNavigation(signUpHref, locale === "fr" ? "S'inscrire" : "Sign up", null)}
                  tone="primary"
                  variant="pill"
                  className="cmm-ribbon-text h-11 min-h-11 w-11 min-w-11 shrink-0 whitespace-nowrap px-0 font-bold sm:h-11 sm:w-auto sm:px-4 xl:h-10 xl:min-h-0"
                >
                  <UserPlus className="h-4 w-4 sm:hidden" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {locale === "fr" ? "S'inscrire" : "Sign up"}
                  </span>
                </CmmButton>
              </div>
            ) : null}

            {isAuthenticated ? (
              <AuthenticatedAccountActions
                locale={locale}
                ribbonChrome={ribbonChrome}
                onTrackNavigation={onTrackNavigation}
                effectiveIdentity={effectiveIdentity}
                identityForBubble={identityForBubble}
                user={user}
                activity={activity}
              />
            ) : null}
    </div>
  );
}

export function RibbonAccountActions(props: RibbonAccountActionsProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const hash = useLocationHash();
  const currentRoute = buildCurrentInternalRoute(
    pathname,
    searchParams?.toString() ?? "",
    hash,
  );
  const isAuthPage = pathname === "/sign-in" || pathname?.startsWith("/sign-in/") || pathname === "/sign-up" || pathname?.startsWith("/sign-up/");
  const authPageReturnRoute = isAuthPage
    ? resolveSafeAuthRedirect(searchParams?.get("redirect_url") ?? undefined)
    : undefined;
  const referralCode = isAuthPage ? searchParams?.get("ref") ?? undefined : undefined;

  return <RibbonAccountActionsView {...props} returnRoute={authPageReturnRoute ?? currentRoute} referralCode={referralCode} />;
}

export function RibbonAccountActionsFallback({
  pathname,
  ...props
}: RibbonAccountActionsProps & { pathname: string }) {
  return <RibbonAccountActionsView {...props} returnRoute={buildCurrentInternalRoute(pathname, "", "")} />;
}
