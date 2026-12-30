"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";
import type { ReactNode } from "react";
import { PostHogProvider } from "@/components/posthog-provider";
import { ClerkLocalizationProvider } from "@/components/auth/clerk-localization-provider";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import { RootLayoutChrome } from "@/components/layout/root-layout-chrome";
import { HomeFooter } from "@/components/accueil/accueil-footer";
import { HOME_ROUTE } from "@/lib/home-routes";

type ClerkRuntimeConfig = {
  publishableKey?: string;
  proxyUrl?: string;
  domain?: string;
  isSatellite?: boolean;
  satelliteAutoSync?: boolean;
  allowedRedirectOrigins?: string[];
};

export function RootLayoutProviders({
  children,
  clerkRuntime,
}: {
  children: ReactNode;
  clerkRuntime: ClerkRuntimeConfig;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isRefreshPending, startRefreshTransition] = useTransition();
  const hasQueuedLocaleRefresh = useRef(false);
  const refreshServerComponents = useCallback(() => {
    if (isRefreshPending) {
      hasQueuedLocaleRefresh.current = true;
      return;
    }

    startRefreshTransition(() => router.refresh());
  }, [isRefreshPending, router, startRefreshTransition]);

  useEffect(() => {
    if (isRefreshPending || !hasQueuedLocaleRefresh.current) return;

    hasQueuedLocaleRefresh.current = false;
    startRefreshTransition(() => router.refresh());
  }, [isRefreshPending, router, startRefreshTransition]);
  const localQaPreview = pathname === "/preview/actions/new";
  const pageContent = (
    <main id="main-content" tabIndex={-1} className="cmm-site-frame flex flex-1 flex-col pt-2 sm:pt-0">
      {children}
    </main>
  );

  if (localQaPreview) return pageContent;

  const useClerkProxy = Boolean(clerkRuntime.proxyUrl);
  return (
    <SitePreferencesProvider refreshServerComponents={refreshServerComponents}>
      <ClerkLocalizationProvider
        signInUrl="/sign-in"
        signUpUrl="/sign-up"
        signInFallbackRedirectUrl={HOME_ROUTE}
        signUpFallbackRedirectUrl="/onboarding/localisation"
        afterSignOutUrl="/"
        publishableKey={clerkRuntime.publishableKey}
        proxyUrl={clerkRuntime.proxyUrl}
        domain={useClerkProxy ? undefined : clerkRuntime.domain}
        isSatellite={useClerkProxy ? undefined : clerkRuntime.isSatellite}
        satelliteAutoSync={useClerkProxy ? undefined : clerkRuntime.satelliteAutoSync}
        allowedRedirectOrigins={clerkRuntime.allowedRedirectOrigins}
      >
        <PostHogProvider>
          <a
            href="#main-content"
            className="fixed left-4 top-4 z-[100] -translate-y-24 rounded-md bg-slate-950 px-4 py-2 text-sm font-bold text-white shadow-lg transition-transform focus-visible:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            Aller au contenu principal
          </a>
          <RootLayoutChrome />
          {pageContent}
          <HomeFooter />
        </PostHogProvider>
      </ClerkLocalizationProvider>
    </SitePreferencesProvider>
  );
}
