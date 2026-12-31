import * as React from "react";
import { useEffect } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useQuestCollection } from "./use-quest-collection";

const h = vi.hoisted(() => ({
  client: {
    getSummary: vi.fn(),
    unlockHint: vi.fn(),
    discover: vi.fn(),
    markIntroSeen: vi.fn(),
    claimLevelKeys: vi.fn(),
    submitFinalSolution: vi.fn(),
  },
  create: vi.fn(),
}));
vi.mock("@/lib/gamification/quest/quest-client", () => ({ createQuestClient: h.create }));

let latest: ReturnType<typeof useQuestCollection> | null = null;
function Harness(props: { authenticated: boolean }) {
  const value = useQuestCollection(props.authenticated);
  useEffect(() => {
    latest = value;
  }, [value]);
  return null;
}

describe("useQuestCollection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    latest = null;
    h.create.mockReturnValue(h.client);
    h.client.getSummary.mockResolvedValue({ ok: true, value: { totalItems: 0 } });
    h.client.markIntroSeen.mockResolvedValue({ ok: true, value: { already_seen: true } });
  });

  it("loads only for authenticated sessions and refreshes after marking the intro", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(React.createElement(Harness, { authenticated: true }));
    });
    expect(h.client.getSummary).toHaveBeenCalledTimes(1);
    expect(latest?.isLoading).toBe(false);
    await act(async () => {
      await latest?.markIntroSeen();
    });
    expect(h.client.markIntroSeen).toHaveBeenCalledTimes(1);
    expect(h.client.getSummary).toHaveBeenCalledTimes(2);
    await act(async () => renderer?.unmount());
  });

  it("does not ask the client for data when the session is absent", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(React.createElement(Harness, { authenticated: false }));
    });
    expect(h.client.getSummary).not.toHaveBeenCalled();
    expect(latest?.error).toBe("unauthenticated");
    await act(async () => renderer?.unmount());
  });
});
