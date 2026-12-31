// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuestSelfTestPanel } from "./quest-selftest-panel";

const quest = {
  totalItems: 10,
  discoveredCount: 0,
  keysBalance: 2,
  keysEarnedTotal: 0,
  keysSpentTotal: 0,
  itemsSolvedWithoutHints: 0,
  introPending: true,
  phaseTwoUnlocked: false,
  phaseTwoPathAvailable: false,
  finalSolved: false,
  maxFinalGlobalHintLevel: 0,
  badgeProgress: { discoveredCount: 0, totalItems: 10, tierRank: 0, currentThreshold: 1, nextThreshold: 1, progressPercent: 0 },
  slots: [{
    itemCode: "test-item",
    symbolKey: "symbol",
    discovered: false,
    discoveredAt: null,
    aiScope: "ai_direct" as const,
    sourceKind: "web" as const,
    hasLocationHints: false,
    maxLocationHintLevel: 0,
    maxFinalItemHintLevel: 0,
    grantedNoHintKey: false,
    displayLabel: { fr: "Élément de test", en: "Test item" },
    locationRecall: null,
    quoteText: null,
    quoteAttribution: null,
  }],
};

let host: HTMLDivElement;
let root: Root;

function response(nextQuest = quest, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => ({ status: "ok", quest: nextQuest }) } as Response;
}

async function mount() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(<QuestSelfTestPanel />); });
}

async function click(label: string) {
  const button = [...host.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);
  if (!button) throw new Error(`Missing button: ${label}`);
  await act(async () => { button.click(); });
}

async function openAndLoad() {
  await click("Ouvrir les outils de test");
  await act(async () => { await Promise.resolve(); });
}

afterEach(async () => {
  vi.restoreAllMocks();
  if (root) await act(async () => root.unmount());
  host?.remove();
});

describe("QuestSelfTestPanel", () => {
  it("renders the controls and loads only after opening", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    expect(fetchMock).not.toHaveBeenCalled();
    await openAndLoad();
    expect(fetchMock).toHaveBeenCalledWith("/api/gamification/quest", { method: "GET", cache: "no-store" });
    expect(host.textContent).toContain("0 / 10");
    expect(host.textContent).toContain("Accorder");
    expect(host.textContent).toContain("Retirer");
    expect(host.textContent).toContain("Tout débloquer (Phase II)");
    expect(host.textContent).toContain("Définir les clés");
    expect(host.textContent).toContain("Tout réinitialiser");
  });

  it("disables controls while a request is pending and posts the exact grant_all action", async () => {
    let finish!: (value: Response) => void;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response())
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await openAndLoad();
    await click("Tout débloquer (Phase II)");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/admin/quest/self-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "grant_all" }),
    });
    expect([...host.querySelectorAll("button")].some((button) => button.disabled)).toBe(true);
    const updated = { ...quest, discoveredCount: 10, phaseTwoUnlocked: true };
    await act(async () => { finish(response(updated)); });
    expect(host.textContent).toContain("10 / 10");
  });

  it("requires inline confirmation before reset_all", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await openAndLoad();
    await click("Tout réinitialiser");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("Confirmer la réinitialisation");
    await click("Confirmer la réinitialisation");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/admin/quest/self-test", expect.objectContaining({ body: JSON.stringify({ action: "reset_all" }) }));
  });

  it("shows a neutral error when the request fails", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network unavailable"));
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await openAndLoad();
    expect(host.textContent).toContain("La demande n’a pas abouti. Réessayez.");
  });
});
