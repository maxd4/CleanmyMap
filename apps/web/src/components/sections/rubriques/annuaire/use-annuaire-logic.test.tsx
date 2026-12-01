// @vitest-environment jsdom

import * as React from "react";
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("@clerk/nextjs", () => ({
  useUser: () => ({ user: null }),
}));

const useSWRMock = vi.hoisted(() => vi.fn());

vi.mock("swr", () => ({
  default: useSWRMock,
}));

import { useAnnuaireLogic } from "./use-annuaire-logic";
import { ACTOR_CARDS_PAGE_SIZE } from "./annuaire-filters";
import type { PublishedAnnuaireEntry } from "@/lib/partners/annuaire-types";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
});

function renderHook() {
  let current: ReturnType<typeof useAnnuaireLogic> | null = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  act(() => {
    root?.render(
      React.createElement(() => {
        current = useAnnuaireLogic();
        return null;
      }),
    );
  });

  return {
    get current() {
      if (!current) throw new Error("Hook was not rendered");
      return current;
    },
  };
}

describe("useAnnuaireLogic canonical results", () => {
  beforeEach(() => {
    useSWRMock.mockClear();
    useSWRMock.mockReturnValue({
      data: { status: "ok", items: [] },
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });
  });

  it("uses a no-store browser fetch for the revocable partner projection", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderHook();
    const fetcher = useSWRMock.mock.calls.at(-1)?.[1] as (
      url: string,
    ) => Promise<unknown>;

    await fetcher("/api/partners/published-directory");

    expect(fetchMock).toHaveBeenCalledWith("/api/partners/published-directory", {
      method: "GET",
      cache: "no-store",
    });
  });

  it("keeps the hook invocation in the section owner", () => {
    const explorationSource = readFileSync(
      "src/components/sections/rubriques/annuaire/annuaire-exploration-view.tsx",
      "utf8",
    );

    expect(explorationSource).not.toMatch(/useAnnuaireLogic\s*\(/);
  });

  it("uses one state owner for search, combined filters and pagination", () => {
    const hook = renderHook();
    const target = hook.current.allEntries.find(
      (entry) => entry.id === "asso-runners-laveurs",
    );
    const targetTag = target?.tags?.[0];
    if (!target || !targetTag) {
      throw new Error("Expected a searchable annuaire fixture");
    }

    act(() => {
      hook.current.setSearchTerm(targetTag);
      hook.current.setFilterKind(target.kind);
      hook.current.setFilterContribution(target.contributionTypes[0]);
      hook.current.setActorCardsPage(1);
    });

    expect(hook.current.sortedAndFilteredEntries).toContainEqual(
      expect.objectContaining({ id: target.id }),
    );
    expect(hook.current.sortedAndFilteredEntries.every((entry) => (
      entry.kind === target.kind
      && entry.contributionTypes.includes(target.contributionTypes[0])
    ))).toBe(true);
    expect(hook.current.paginatedEntries).toEqual(
      hook.current.sortedAndFilteredEntries.slice(0, ACTOR_CARDS_PAGE_SIZE),
    );
    expect(hook.current.totalPages).toBe(
      Math.ceil(hook.current.sortedAndFilteredEntries.length / ACTOR_CARDS_PAGE_SIZE),
    );
    expect(hook.current.filterKey).toContain(targetTag);
  });

  it("resets pagination when the normalized search changes", () => {
    const hook = renderHook();

    act(() => {
      hook.current.setActorCardsPage(3);
      hook.current.setSearchTerm("  ACADEMIE   ");
    });

    expect(hook.current.actorCardsPage).toBe(1);
    expect(hook.current.sortedAndFilteredEntries.map((entry) => entry.id)).toEqual(["asso-4"]);
    expect(hook.current.paginatedEntries.map((entry) => entry.id)).toEqual(["asso-4"]);
    expect(hook.current.totalPages).toBe(1);
  });

  it("resets all filters before a selection that was previously excluded", () => {
    const hook = renderHook();
    const target = hook.current.allEntries[0];
    if (!target) throw new Error("Expected an annuaire fixture");

    act(() => {
      hook.current.setSearchTerm("aucun résultat");
      hook.current.setFilterKind(target.kind);
      hook.current.setFilterContribution(target.contributionTypes[0]);
      hook.current.setEngagementDomain("humanitaire");
      hook.current.setZoneFilter(1);
      hook.current.setActorCardsPage(3);
    });
    expect(hook.current.sortedAndFilteredEntries).toHaveLength(0);

    act(() => {
      hook.current.resetFilters();
    });

    expect(hook.current.filterKey).toBe("|all|all|all|all");
    expect(hook.current.sortedAndFilteredEntries.some((entry) => entry.id === target.id)).toBe(true);
    expect(hook.current.safeActorCardsPage).toBe(1);
  });

  it("does not treat historical synthetic types as a thematic classification", () => {
    const historical: PublishedAnnuaireEntry = {
      id: "historical-synthetic-domain",
      name: "Historique synthetic domain",
      legalIdentity: "Historique synthetic domain",
      kind: "association",
      provenance: "published_partner",
      types: ["social"],
      description: "Fiche historique sans déclaration thématique.",
      location: "Paris",
      lat: null,
      lng: null,
      coveredArrondissements: [],
      contributionTypes: ["communication"],
      tags: [],
      verificationStatus: "verifie",
      qualificationStatus: "partenaire_actif",
      availability: "Sur rendez-vous",
      lastUpdatedAt: "2026-10-01T00:00:00.000Z",
    };
    useSWRMock.mockReturnValue({
      data: { status: "ok", items: [historical] },
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });

    const hook = renderHook();
    act(() => {
      hook.current.setSearchTerm("historique synthetic");
      hook.current.setEngagementDomain("social");
    });
    expect(hook.current.sortedAndFilteredEntries).toEqual([]);

    act(() => hook.current.setEngagementDomain("unclassified"));
    expect(hook.current.sortedAndFilteredEntries.map((entry) => entry.id)).toEqual([
      historical.id,
    ]);
    expect(hook.current.actorCardsPage).toBe(1);
  });

  it("distinguishes initial loading, an unavailable source, and stale data", () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    const sourceError = new Error("published_directory_unavailable");
    useSWRMock.mockReturnValue({
      data: { status: "ok", items: [] },
      error: sourceError,
      isLoading: false,
      isValidating: false,
      mutate: retry,
    });

    const hook = renderHook();

    expect(hook.current.isLoading).toBe(false);
    expect(hook.current.isPublishedDirectoryUnavailable).toBe(true);
    expect(hook.current.isPublishedDirectoryStale).toBe(true);
    expect(hook.current.publishedDirectoryError).toBe(sourceError);
    expect(hook.current.allEntries.length).toBeGreaterThan(0);

    act(() => hook.current.retryPublishedDirectory());
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("keeps loading distinct from an error while editorial entries remain visible", () => {
    useSWRMock.mockReturnValue({
      data: undefined,
      error: undefined,
      isLoading: true,
      isValidating: true,
      mutate: vi.fn(),
    });

    const hook = renderHook();

    expect(hook.current.isLoading).toBe(true);
    expect(hook.current.isPublishedDirectoryUnavailable).toBe(false);
    expect(hook.current.isPublishedDirectoryStale).toBe(false);
    expect(hook.current.allEntries.length).toBeGreaterThan(0);
  });

  it("keeps editorial entries available while the first partner request is loading or fails without data", () => {
    useSWRMock.mockReturnValue({
      data: undefined,
      error: new Error("published_directory_unavailable"),
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });

    const hook = renderHook();

    expect(hook.current.isPublishedDirectoryUnavailable).toBe(true);
    expect(hook.current.isPublishedDirectoryStale).toBe(false);
    expect(hook.current.allEntries.length).toBeGreaterThan(0);
  });
});
