import { describe, expect, it, vi } from "vitest";

import { normalizeLearnProgressState, recordLearnPageVisit } from "./learn-progress";

describe("learn progress migration", () => {
  it("maps legacy hub and resources pages to the current learn pages", () => {
    const state = normalizeLearnProgressState({
      lastPage: "ressources",
      visitedPages: ["hub", "comprendre", "ressources"],
      lastUpdatedAt: "2026-06-05T12:00:00.000Z",
    });

    expect(state).toEqual({
      lastPage: "bonnes-pratiques",
      visitedPages: ["comprendre", "bonnes-pratiques"],
      lastUpdatedAt: "2026-06-05T12:00:00.000Z",
    });
  });

  it("keeps an empty legacy state anchored on the first actual page", () => {
    const state = normalizeLearnProgressState({
      lastPage: "hub",
      visitedPages: ["hub"],
      lastUpdatedAt: "2026-06-05T12:00:00.000Z",
    });

    expect(state).toEqual({
      lastPage: "comprendre",
      visitedPages: ["comprendre"],
      lastUpdatedAt: "2026-06-05T12:00:00.000Z",
    });
  });

  it.each(["constructor", "__proto__", "toString", "inexistant"])(
    "rejects invalid stored page identifier %s",
    (pageId) => {
      const valid = {
        lastPage: "comprendre",
        visitedPages: ["comprendre"],
        lastUpdatedAt: "2026-06-05T12:00:00.000Z",
      };
      expect(normalizeLearnProgressState({ ...valid, lastPage: pageId })).toBeNull();
      expect(normalizeLearnProgressState({ ...valid, visitedPages: [pageId] })).toBeNull();
    },
  );

  it("includes the last visited page in incomplete stored history", () => {
    const state = {
      lastPage: "sentrainer",
      visitedPages: ["hub", "comprendre"],
      lastUpdatedAt: "2026-06-05T12:00:00.000Z",
    };
    expect(normalizeLearnProgressState(state)?.visitedPages).toEqual(["comprendre", "sentrainer"]);
    expect(normalizeLearnProgressState({ ...state, visitedPages: [] })?.visitedPages).toEqual(["sentrainer"]);
  });

  it("records a valid visit without persisting corrupted identifiers", () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => JSON.stringify({
          lastPage: "constructor",
          visitedPages: ["constructor"],
          lastUpdatedAt: "2026-06-05T12:00:00.000Z",
        }),
        setItem,
      },
    });
    try {
      const state = recordLearnPageVisit("sentrainer");
      expect(state.visitedPages).toEqual(["sentrainer"]);
      expect(state.lastPage).toBe("sentrainer");
      expect(setItem).toHaveBeenLastCalledWith("cleanmymap.learn.progress", JSON.stringify(state));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
