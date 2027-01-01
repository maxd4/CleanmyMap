// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionPollutionReferenceRecordsPanel } from "./action-pollution-reference-records-panel";

const postModeration = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin/moderation/moderation-client", () => ({ postAdminModeration: postModeration }));

const record = {
  actionId: "00000000-0000-4000-8000-000000000001",
  actionUpdatedAt: "2027-01-05T12:00:00.000Z",
  actionDate: "2026-12-01",
  wasteKg: 12,
  cigaretteButts: 24,
  volunteersCount: 2,
  wastePerVolunteer: 6,
  buttsPerVolunteer: 12,
  regionCountryCode: "FR",
  regionCode: "94",
  regionName: "Corse",
  dataProvenance: "unknown",
  publicationKind: "legacy_approved_unpublished",
  publishedAt: null,
  versionNumber: 4,
  globalWasteMaximum: true,
  globalButtsMaximum: false,
  regionalWasteMaximum: true,
  regionalButtsMaximum: false,
};

describe("ActionPollutionReferenceRecordsPanel", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/admin/moderation/pollution-records")) {
        return new Response(JSON.stringify({ items: [record], hasMore: false, nextCursor: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }));
    postModeration.mockResolvedValue({ status: "ok" });
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
      root = createRoot(container);
      root.render(<ActionPollutionReferenceRecordsPanel fr />);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("loads a bounded record on demand and opens its correction preview", async () => {
    expect(fetch).not.toHaveBeenCalled();
    const buttons = () => [...container.querySelectorAll("button")];
    await act(async () => { buttons().find((button) => button.textContent?.includes("Charger les records"))?.click(); });
    expect(container.textContent).toContain("unknown");
    await act(async () => { buttons().find((button) => button.textContent?.includes("Auditer / corriger"))?.click(); });
    expect(container.textContent).toContain("Prévisualiser la correction");
    expect(container.textContent).toContain("6 kg / bénévole");
    expect(postModeration).not.toHaveBeenCalled();
  });
});
