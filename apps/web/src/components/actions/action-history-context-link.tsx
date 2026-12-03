"use client";

import { CmmButton } from "@/components/ui/cmm-button";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";

export function ActionHistoryContextLink() {
  const { locale } = useSitePreferences();
  return (
    <div className="flex justify-end">
      <CmmButton href="/actions/history" tone="secondary" variant="pill">
        {locale === "en" ? "Field history" : "Historique terrain"}
      </CmmButton>
    </div>
  );
}
