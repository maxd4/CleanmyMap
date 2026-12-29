"use client";

import { useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import {
  hasAnalyticsConsent,
  subscribeAnalyticsConsent,
} from "@/lib/analytics-consent";
import { useOptionalAnalyticsEligibility } from "@/components/posthog-provider";

const DeferredProjectPageviewTracker = dynamic(
  () =>
    import("@/components/analytics/project-pageview-tracker").then(
      (module) => module.ProjectPageviewTracker,
    ),
  { ssr: false, loading: () => null },
);

const DeferredVercelAnalytics = dynamic(
  () => import("@vercel/analytics/next").then((module) => module.Analytics),
  { ssr: false, loading: () => null },
);

const DeferredSpeedInsights = dynamic(
  () =>
    import("@vercel/speed-insights/next").then((module) => module.SpeedInsights),
  { ssr: false, loading: () => null },
);

export const CONDITIONAL_ANALYTICS_CONFIG = {
  analyticsMode: "production",
  speedInsightsSampleRate: 0.25,
} as const;

export function ConditionalAnalytics() {
  const hasConsent = useSyncExternalStore(
    subscribeAnalyticsConsent,
    hasAnalyticsConsent,
    () => false,
  );
  const optionalAnalyticsAllowed = useOptionalAnalyticsEligibility();

  if (!hasConsent || !optionalAnalyticsAllowed) {
    return null;
  }

  return (
    <>
      <DeferredProjectPageviewTracker />
      <DeferredVercelAnalytics mode={CONDITIONAL_ANALYTICS_CONFIG.analyticsMode} />
      <DeferredSpeedInsights sampleRate={CONDITIONAL_ANALYTICS_CONFIG.speedInsightsSampleRate} />
    </>
  );
}
