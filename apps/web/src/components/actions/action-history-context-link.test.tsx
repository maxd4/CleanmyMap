import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import { ActionHistoryContextLink } from "./action-history-context-link";

describe("ActionHistoryContextLink", () => {
  it("routes to field history in both supported locales", () => {
    for (const [locale, label] of [["fr", "Historique terrain"], ["en", "Field history"]] as const) {
      const markup = renderToStaticMarkup(
        <SitePreferencesProvider initialLocale={locale}>
          <ActionHistoryContextLink />
        </SitePreferencesProvider>,
      );
      expect(markup).toContain('href="/actions/history"');
      expect(markup).toContain(label);
    }
  });
});
