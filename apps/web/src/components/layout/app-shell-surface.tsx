"use client";

import { DeferredWeatherWarningBar } from "@/components/ui/deferred-weather-warning-bar";
import type { ReactNode } from "react";
import { useUser } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { resolveActiveProfileFromMetadata } from "@/lib/profiles";

type AppShellSurfaceProps = {
  children: ReactNode;
};

function isRouteRecommendationPath(pathname: string | null): boolean {
  return pathname === "/sections/route";
}

export function AppShellSurface({ children }: AppShellSurfaceProps) {
  const { displayMode } = useSitePreferences();
  const { user } = useUser();
  const pathname = usePathname();
  const currentProfile = resolveActiveProfileFromMetadata(
    user?.publicMetadata as Record<string, unknown> | undefined,
    "benevole",
  );

  return (
    <div
      className="flex min-h-screen w-full flex-col bg-transparent transition-all duration-300"
      data-display-mode={displayMode}
      data-user-profile={currentProfile}
    >
      <DeferredWeatherWarningBar autoGeolocation={!isRouteRecommendationPath(pathname)} />
      <div className="flex-1">{children}</div>
    </div>
  );
}
