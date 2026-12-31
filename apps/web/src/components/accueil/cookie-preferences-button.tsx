"use client";

import { requestCookieConsentPreferences } from "@/lib/storage/ui-state-storage";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";

export function CookiePreferencesButton() {
  const { locale } = useSitePreferences();
  return (
    <button
      type="button"
      onClick={requestCookieConsentPreferences}
      className="cmm-ribbon-text shrink-0 whitespace-nowrap font-semibold uppercase tracking-[0.1em] text-white transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300/50"
    >
      {locale === "en" ? "Manage cookies" : "Gérer mes cookies"}
    </button>
  );
}
