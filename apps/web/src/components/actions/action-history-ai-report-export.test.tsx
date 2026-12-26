import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActionHistoryAiReportExport } from "./action-history-ai-report-export";

vi.mock("@/components/reports/ai-markdown-export-confirmation", () => ({
  AiMarkdownExportConfirmation: ({ fallbackFilename }: { fallbackFilename: string }) => (
    <output data-fallback-filename={fallbackFilename} />
  ),
}));

describe("ActionHistoryAiReportExport", () => {
  it("uses a fallback filename that contains no action identifier", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionHistoryAiReportExport, { actionId: "private-action-id" }),
    );

    expect(markup).toContain('data-fallback-filename="cleanmymap-rapport-ia-action.md"');
    expect(markup).not.toContain("private-action-id");
  });
});
