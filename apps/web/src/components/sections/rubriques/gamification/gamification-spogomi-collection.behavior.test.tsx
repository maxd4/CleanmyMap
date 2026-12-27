import * as React from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const swrState = vi.hoisted(() => ({ data: undefined as unknown, error: undefined as unknown, isLoading: true }));
const swrKeySpy = vi.hoisted(() => vi.fn());
const swrFetcher = vi.hoisted(() => ({ current: null as null | (() => Promise<unknown>) }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: true, userId: "user-test" }) }));
vi.mock("swr", () => ({ default: (key: unknown, fetcher: () => Promise<unknown>, options: unknown) => { swrKeySpy(key, options); swrFetcher.current = fetcher; return swrState; } }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement("a", props, children) }));
vi.mock("lucide-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lucide-react")>();
  return { ...actual, Award: () => null, BadgeCheck: () => null, CalendarDays: () => null, CheckCircle2: () => null, Flag: () => null, Gavel: () => null, Medal: () => null, Recycle: () => null, Trophy: () => null };
});
vi.mock("./gamification-shell", () => ({ GamificationPanelLoading: ({ ariaLabel }: { ariaLabel: string }) => React.createElement("div", { "aria-label": ariaLabel }), SectionLabel: ({ title }: { title: string }) => React.createElement("h2", null, title) }));

import { GamificationSpogomiCollection } from "./gamification-spogomi-collection";

function propsOf<Props>(node: ReactTestInstance): Props {
  return node.props as unknown as Props;
}

const collection = {
  awards: [{ id: "award-1", eventId: "event-1", badgeTypeId: "spogomi_referee", eventYear: 2026, eventLocalDate: "2026-06-01", awardedAt: "2026-06-02T00:00:00Z", rankingVersion: null, status: "active", eventName: "Paris", eventSlug: "paris-2026", eventState: "certified", eventPublic: true }],
  spogomiAwardCount: 1, spogomiDistinctBadgeTypes: 1, spogomiEventsParticipated: 1,
  collectorProgress: { currentValue: 0, lastThreshold: null, nextThreshold: 1, progressPercent: 0 },
  refereeProgress: { currentValue: 1, lastThreshold: 1, nextThreshold: 3, progressPercent: 50 },
};

describe("SPOGOMI gamification collection", () => {
  beforeEach(() => { swrState.data = undefined; swrState.error = undefined; swrState.isLoading = true; swrFetcher.current = null; Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, self: globalThis }); });
  afterEach(() => vi.unstubAllGlobals());

  it("distinguishes loading, error, empty and populated private states", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<GamificationSpogomiCollection locale="fr" />); });
    expect(renderer.root.findByProps({ "aria-label": "Chargement de la collection SPOGOMI" })).toBeTruthy();
    renderer.unmount();

    swrState.isLoading = false; swrState.error = new Error("private failure");
    act(() => { renderer = create(<GamificationSpogomiCollection locale="fr" />); });
    expect(renderer.root.findByProps({ id: "spogomi-collection" })).toBeTruthy();
    expect(propsOf<{ children?: React.ReactNode }>(renderer.root.findByType("h2")).children).toBe("Collection SPOGOMI indisponible");
    renderer.unmount();

    swrState.error = undefined; swrState.data = { ...collection, awards: [] };
    act(() => { renderer = create(<GamificationSpogomiCollection locale="fr" />); });
    expect(renderer.root.findAll((node) => propsOf<{ children?: React.ReactNode }>(node).children === "Votre collection SPOGOMI est encore vide.")).toHaveLength(1);
    renderer.unmount();

    swrState.data = collection;
    act(() => { renderer = create(<GamificationSpogomiCollection locale="fr" />); });
    expect(renderer.root.findAll((node) => node.type === "h3").map((node) => propsOf<{ children?: React.ReactNode }>(node).children)).toContain("Arbitrage SPOGOMI");
    expect(renderer.root.findAll((node) => node.type === "a" && propsOf<{ href?: string }>(node).href === "/spogomi/paris-2026")).toHaveLength(1);
    renderer.unmount();
  });

  it("loads private collection data and surfaces server and unreadable payload failures", async () => {
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<GamificationSpogomiCollection locale="en" />); });
    expect(renderer.root.findByProps({ "aria-label": "Loading SPOGOMI collection" })).toBeTruthy();
    expect(swrFetcher.current).toBeTruthy();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ collection }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Collection temporairement bloquée" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => { throw new Error("json invalide"); } });
    vi.stubGlobal("fetch", fetchMock);
    await expect(swrFetcher.current?.()).resolves.toEqual(collection);
    await expect(swrFetcher.current?.()).rejects.toThrow("Collection temporairement bloquée");
    await expect(swrFetcher.current?.()).rejects.toThrow("Collection SPOGOMI indisponible.");
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/gamification/spogomi/collection", { cache: "no-store" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    renderer.unmount();
  });

  it("filters awards by year, kind and event and labels revoked awards", () => {
    swrState.isLoading = false;
    swrState.data = {
      ...collection,
      awards: [
        ...collection.awards,
        { id: "award-2", eventId: "event-2", badgeTypeId: "spogomi_collector", eventYear: 2025, eventLocalDate: "2025-05-01", awardedAt: "2025-05-02T00:00:00Z", rankingVersion: null, status: "revoked", eventName: "Lyon", eventSlug: null, eventState: "certified", eventPublic: false },
      ],
      spogomiAwardCount: 2,
      spogomiDistinctBadgeTypes: 2,
      spogomiEventsParticipated: 2,
    };
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(<GamificationSpogomiCollection locale="fr" />); });
    expect(JSON.stringify(renderer.toJSON())).toContain("Révoquée");
    const selects = renderer.root.findAllByType("select");
    act(() => { selects[0]!.props.onChange({ target: { value: "2025" } }); });
    act(() => { selects[1]!.props.onChange({ target: { value: "collector" } }); });
    act(() => { selects[2]!.props.onChange({ target: { value: "event-2" } }); });
    const awards = renderer.root.findAllByType("li");
    expect(awards).toHaveLength(1);
    expect(awards[0]?.findAll((node) => node.type === "span").some((node) => node.props.children === "Lyon")).toBe(true);
    expect(renderer.root.findAll((node) => node.type === "a")).toHaveLength(0);
    act(() => { renderer.unmount(); });
  });
});
