import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportsExportConfirmationDetails } from "./reports-export-confirmation-details";

describe("ReportsExportConfirmationDetails", () => {
  it("keeps the page preview link secure and accessible in French and English", () => {
    for (const [locale, label] of [["fr", "Voir la première page"], ["en", "View the first page"]] as const) {
      const markup = renderToStaticMarkup(React.createElement(ReportsExportConfirmationDetails, {
        locale,
        quotaSummary: "1 page",
      }));
      expect(markup).toContain(label);
      expect(markup).toContain('target="_blank"');
      expect(markup).toContain('rel="noopener noreferrer"');
      expect(markup).toContain('aria-describedby="cmm-new-tab-hint"');
    }
  });
});
