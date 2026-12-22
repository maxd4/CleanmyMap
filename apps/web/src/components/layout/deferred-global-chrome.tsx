"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import type { DisplayMode } from "@/lib/ui/preferences";
import { PagePaletteInitializer } from "@/components/ui/page-palette-initializer";

const DeferredNetworkToastHost = dynamic(
  () => import("@/components/ui/network-toast").then((module) => module.NetworkToastHost),
  { ssr: false, loading: () => null },
);

const DeferredGamificationCelebrationHost = dynamic(
  () =>
    import("@/components/gamification/gamification-celebration-host").then(
      (module) => module.GamificationCelebrationHost,
    ),
  { ssr: false, loading: () => null },
);

const DeferredVibrantBackground = dynamic(
  () =>
    import("@/components/ui/vibrant-background-no-ssr").then(
      (module) => module.VibrantBackgroundNoSSR,
    ),
  { ssr: false, loading: () => null },
);

const DeferredSiteTooltips = dynamic(
  () => import("@/components/ui/site-tooltips").then((module) => module.SiteTooltips),
  { ssr: false, loading: () => null },
);

const DeferredConditionalAnalytics = dynamic(
  () =>
    import("@/components/ui/conditional-analytics").then(
      (module) => module.ConditionalAnalytics,
    ),
  { ssr: false, loading: () => null },
);

const DeferredCookieConsentBanner = dynamic(
  () =>
    import("@/components/ui/cookie-consent-banner").then(
      (module) => module.CookieConsentBanner,
    ),
  { ssr: false, loading: () => null },
);

export function isAuthSurfacePath(pathname: string | null): boolean {
  return pathname === "/sign-in" ||
    pathname?.startsWith("/sign-in/") === true ||
    pathname === "/sign-up" ||
    pathname?.startsWith("/sign-up/") === true;
}

export function shouldLoadDeferredChrome(
  pathname: string | null,
  authIdleCompleted: boolean,
): boolean {
  return !isAuthSurfacePath(pathname) || authIdleCompleted;
}

export function shouldLoadDecorativeBackdrop(
  mode: DisplayMode,
  preferencesResolved: boolean,
  idleMode: DisplayMode | null,
): boolean {
  return preferencesResolved && mode === "exhaustif" && idleMode === mode;
}

function scheduleAfterIdle(callback: () => void): () => void {
  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    const idleCallback = window.requestIdleCallback(callback, { timeout: 2000 });
    return () => window.cancelIdleCallback(idleCallback);
  }

  const timeout = setTimeout(callback, 1000);
  return () => clearTimeout(timeout);
}

export function DeferredGlobalChrome() {
  const pathname = usePathname();
  const { displayMode, hasResolvedClientPreferences } = useSitePreferences();
  const isAuthSurface = isAuthSurfacePath(pathname);
  const [authIdleCompleted, setAuthIdleCompleted] = useState(
    () => !isAuthSurface,
  );
  const [decorativeIdleMode, setDecorativeIdleMode] = useState<DisplayMode | null>(null);
  const shouldLoad = shouldLoadDeferredChrome(pathname, authIdleCompleted);
  const shouldLoadBackdrop = shouldLoadDecorativeBackdrop(displayMode, hasResolvedClientPreferences, decorativeIdleMode);

  useEffect(() => {
    if (!isAuthSurface || authIdleCompleted) {
      return;
    }

    return scheduleAfterIdle(() => setAuthIdleCompleted(true));
  }, [isAuthSurface, authIdleCompleted]);

  useEffect(() => {
    if (!shouldLoad || !hasResolvedClientPreferences || displayMode !== "exhaustif") return;
    return scheduleAfterIdle(() => setDecorativeIdleMode(displayMode));
  }, [displayMode, hasResolvedClientPreferences, shouldLoad]);

  return (
    <>
      <PagePaletteInitializer />
      {shouldLoad ? (
        <>
          <DeferredNetworkToastHost />
          <DeferredGamificationCelebrationHost />
          {shouldLoadBackdrop ? <DeferredVibrantBackground /> : null}
          <DeferredSiteTooltips />
          <DeferredConditionalAnalytics />
        </>
      ) : null}
      <DeferredCookieConsentBanner />
    </>
  );
}
