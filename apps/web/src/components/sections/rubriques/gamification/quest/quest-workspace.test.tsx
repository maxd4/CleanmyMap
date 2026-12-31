import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { makeQuestSlotFixture, makeQuestSummaryFixture, renderQuestTree } from "./quest-test-fixtures";
import { QuestWorkspace } from "./quest-workspace";

const h = vi.hoisted(() => ({ useCollection: vi.fn(), fetch: vi.fn() }));
vi.mock("./use-quest-collection", () => ({ useQuestCollection: h.useCollection }));
vi.mock("@/components/ui/cmm-button", () => ({
  CmmButton: ({ children, onClick }: React.PropsWithChildren<{ onClick?: () => void }>) =>
    React.createElement("button", { onClick }, children),
}));
vi.mock("@/components/ui/cmm-card", () => ({
  CmmCard: ({ children, as = "div" }: React.PropsWithChildren<{ as?: string }>) =>
    React.createElement(as, null, children),
}));
vi.mock("@/components/ui/cmm-badge", () => ({
  CmmBadge: ({ children }: React.PropsWithChildren) => React.createElement("span", null, children),
}));
vi.mock("@/components/ui/cmm-dialog", () => ({
  CmmDialog: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) =>
    open ? React.createElement("div", { role: "dialog" }, children) : null,
}));

describe("QuestWorkspace", () => {
  it.each([
    ["fr", "exhaustif", "0 / 1 découvert(s)"],
    ["en", "minimaliste", "0 / 1 discovered"],
    ["fr", "sobre", "Compris"],
  ] as const)("assembles the authenticated %s / %s workspace", (locale, mode, expected) => {
    h.useCollection.mockReturnValue({
      summary: makeQuestSummaryFixture([makeQuestSlotFixture({ discovered: false, displayLabel: null, locationRecall: null })], {
        introPending: true,
      }),
      discovery: null,
      isLoading: false,
      error: null,
      refresh: vi.fn(),
      unlockHint: vi.fn().mockResolvedValue({ ok: true, value: { text: null, noHintAvailable: false, keysBalance: 2 } }),
      markIntroSeen: vi.fn().mockResolvedValue({ ok: true, value: {} }),
      dismissDiscovery: vi.fn(),
    });
    const renderer = renderQuestTree(React.createElement(QuestWorkspace, {
      authenticated: true,
      locale,
      mode,
    }));
    const tree = JSON.stringify(renderer.toJSON());
    expect(tree).toContain(expected);
    expect(tree).toContain('data-quest-mode');
    expect(h.useCollection).toHaveBeenCalledWith(true, undefined);
  });

  it("shows a sign-in state without mounting the collection panel", () => {
    h.useCollection.mockReturnValue({
      summary: null,
      discovery: null,
      isLoading: false,
      error: "unauthenticated",
      refresh: vi.fn(),
      unlockHint: vi.fn(),
      markIntroSeen: vi.fn(),
      dismissDiscovery: vi.fn(),
    });
    const renderer = renderQuestTree(React.createElement(QuestWorkspace, {
      authenticated: false,
      locale: "en",
      mode: "sobre",
    }));
    expect(JSON.stringify(renderer.toJSON())).toContain("Sign in to load your progress.");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("Available slot");
  });
});
