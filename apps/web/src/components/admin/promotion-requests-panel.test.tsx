import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import {
  buildPromotionReviewPayload,
  PromotionRequestsPanel,
} from "./promotion-requests-panel";
import { usePromotionRequestsPanel } from "./use-promotion-requests-panel";

vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => ({ locale: "fr" }),
}));

const pendingRequest = {
  id: "promotion-1",
  createdAt: "2026-08-26T10:00:00.000Z",
  submittedByUserId: "target-user-1",
  submittedByDisplayName: "Demandeur",
  submittedByEmail: null,
  submittedByRole: "benevole" as const,
  requestedRole: "admin" as const,
  motivation: "Motivation de la demande",
  status: "pending_owner_review" as const,
  reviewedAt: null,
  reviewedByUserId: null,
  reviewedByRole: null,
  creatorState: "pending" as const,
};

describe("PromotionRequestsPanel", () => {
  it("renders a required reason field and disables both decisions initially", () => {
    const markup = renderToStaticMarkup(
      React.createElement(PromotionRequestsPanel, { initialItems: [pendingRequest] }),
    );

    expect(markup).toContain("Motif de décision");
    expect(markup).toContain('minLength="5"');
    expect(markup).toContain('maxLength="500"');
    expect(markup.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
  });

  it("filters requests, submits a trimmed decision, updates the result, and copies its summary", async () => {
    let panel!: ReturnType<typeof usePromotionRequestsPanel>;
    let renderer!: ReactTestRenderer;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ item: { ...pendingRequest, status: "accepted" } }),
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("window", { setTimeout: vi.fn() });

    function Harness() {
      panel = usePromotionRequestsPanel([pendingRequest], true);
      return null;
    }

    act(() => {
      renderer = create(React.createElement(Harness));
    });
    try {
      act(() => panel.setQuery("admin"));
      expect(panel.filteredItems).toEqual([pendingRequest]);
      act(() => panel.setQuery("absent"));
      expect(panel.filteredItems).toEqual([]);
      act(() => panel.setQuery(""));
      act(() => panel.updateReason(pendingRequest.id, "Motif validé"));

      await act(async () => {
        await panel.reviewRequest(pendingRequest.id, "accept", "  Motif validé  ");
      });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
        requestId: pendingRequest.id,
        action: "accept",
        reason: "Motif validé",
      });
      expect(panel.items[0].status).toBe("accepted");

      await act(async () => panel.copySummary(panel.items[0]));
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Demandeur"));
      expect(panel.copiedId).toBe(pendingRequest.id);
    } finally {
      act(() => renderer.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("builds the API payload with a trimmed reason", () => {
    expect(
      buildPromotionReviewPayload({
        requestId: "promotion-1",
        action: "accept",
        reason: "  Motif validé  ",
      }),
    ).toEqual({
      requestId: "promotion-1",
      action: "accept",
      reason: "Motif validé",
    });
  });
});
