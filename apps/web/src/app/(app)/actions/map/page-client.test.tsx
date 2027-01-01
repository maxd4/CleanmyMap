import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useActionsMapFilters: vi.fn(),
  useActionsMapViewport: vi.fn(),
  useMapFeedData: vi.fn(),
  feedContentProps: vi.fn(),
  routerPush: vi.fn(),
  searchParams: new URLSearchParams(),
  selectedAction: null as unknown,
}));

vi.mock("next/dynamic", () => ({
  default: () => () => null,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => mocks.searchParams,
  usePathname: () => "/actions/map",
  useRouter: () => ({ push: mocks.routerPush }),
}));

vi.mock("@/components/actions/map-feed/use-actions-map-viewport", () => ({
  useActionsMapViewport: (...args: unknown[]) => mocks.useActionsMapViewport(...args),
}));

vi.mock("@/components/actions/map-feed/use-map-feed-data", () => ({
  useMapFeedData: (...args: unknown[]) => mocks.useMapFeedData(...args),
}));

vi.mock("@/components/actions/map-feed/use-map-action-by-id", () => ({
  useMapActionById: (...args: unknown[]) => ({
    item: args[1] ?? mocks.selectedAction,
    error: null,
    isLoading: false,
    reload: vi.fn(),
  }),
}));

vi.mock("@/components/actions/map/filters/use-actions-map-filters", () => ({
  useActionsMapFilters: (...args: unknown[]) => mocks.useActionsMapFilters(...args),
}));

vi.mock("@/components/actions/map/scores/action-pollution-score-references-context", () => ({
  ActionPollutionScoreReferencesProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

vi.mock("@/components/actions/map-feed/_layouts/immersive-layout", () => ({
  ImmersiveLayout: () => React.createElement("div", { "data-testid": "immersive-layout" }, "Flux actif"),
}));

vi.mock("@/components/actions/map-feed/_layouts/default-layout", () => ({
  DefaultLayout: () => React.createElement("div", { "data-testid": "default-layout" }, "Flux actif"),
}));

vi.mock("@/components/actions/actions-map-table", () => ({
  ActionsMapTable: () => null,
}));

vi.mock("./_components/map-kpi-ribbon", () => ({
  MapKpiRibbon: () => null,
}));

vi.mock("./_components/map-control-tower", () => ({
  MapControlTower: ({ modeStatusLabel }: { modeStatusLabel?: string | null }) =>
    modeStatusLabel ? React.createElement("p", { role: "status" }, modeStatusLabel) : null,
}));

vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title, subtitle, headingLevel = "h1" }: { title?: React.ReactNode; subtitle?: React.ReactNode; headingLevel?: "h1" | "h2" }) =>
    React.createElement(
      React.Fragment,
      null,
      title === null || title === undefined
        ? null
        : React.createElement(headingLevel, null, title),
      subtitle ? React.createElement("p", null, subtitle) : null,
    ),
}));

vi.mock("@/components/ui/cmm-button", () => ({
  CmmButton: ({
    children,
    href,
    onClick,
    type = "button",
  }: {
    children?: React.ReactNode;
    href?: string;
    onClick?: () => void;
    type?: "button" | "submit" | "reset";
  }) =>
    href
      ? React.createElement("a", { href, onClick }, children)
      : React.createElement("button", { type, onClick }, children),
}));

vi.mock("@/components/ui/cmm-skeleton", () => ({
  CmmSkeleton: () => null,
}));

vi.mock("@/components/actions/map-feed/actions-map-feed", async () => {
  const actual = await vi.importActual<typeof import("@/components/actions/map-feed/actions-map-feed")>(
    "@/components/actions/map-feed/actions-map-feed",
  );

  return {
    ...actual,
    ActionsMapFeedContent: (
      props: React.ComponentProps<typeof actual.ActionsMapFeedContent>,
    ) => {
      mocks.feedContentProps(props);
      return React.createElement(actual.ActionsMapFeedContent, props);
    },
  };
});

import { ActionsMapPageClient } from "./page-client";

const FALLBACK_VIEWPORT = {
  center: [48.8566, 2.3522] as [number, number],
  zoom: 12,
  bounds: { south: 48.8, west: 2.2, north: 48.9, east: 2.4 },
};

type FeedRequest = {
  enabled: boolean;
  viewport: typeof FALLBACK_VIEWPORT | null;
  scoreScope: "global";
  displayMode: "observed";
  scoreMethod: "maximum";
};
type FeedContentProps = {
  initialViewportError: Error | null;
  onRetryInitialViewport: () => unknown;
  scoreScope: "global";
  displayMode: "observed";
  scoreMethod: "maximum";
  initialViewport: typeof FALLBACK_VIEWPORT | null;
  onViewportInteraction: () => unknown;
  selectedActionId?: string | null;
  frameSelectedActionId?: string | null;
  feedData: { items: unknown[]; allItems: unknown[] };
  onOpenAction: (actionId: string) => unknown;
};

function configurePageState({
  viewport = null,
  initialViewportError = null,
  isInitialViewportResolved = true,
  hasInitialPublicActions = true,
  retryInitialViewport = vi.fn(),
  handleManualViewportInteraction = vi.fn(),
  handleViewportChange = vi.fn(),
  items = [],
}: {
  viewport?: typeof FALLBACK_VIEWPORT | null;
  initialViewportError?: Error | null;
  isInitialViewportResolved?: boolean;
  hasInitialPublicActions?: boolean;
  retryInitialViewport?: ReturnType<typeof vi.fn>;
  handleManualViewportInteraction?: ReturnType<typeof vi.fn>;
  handleViewportChange?: ReturnType<typeof vi.fn>;
  items?: unknown[];
} = {}) {
  const setZoneQuery = vi.fn();
  mocks.useActionsMapFilters.mockReturnValue({
    filters: {
      days: 30,
      dateScope: "current_year",
      zoneQuery: "",
      visibleCategories: {},
    },
    setDateScope: vi.fn(),
    setZoneQuery,
    toggleCategory: vi.fn(),
    resetFilters: vi.fn(),
  });
  mocks.useActionsMapViewport.mockReturnValue({
    viewport,
    viewportRequest: null,
    viewportRequestKey: 0,
    recenterViewport: null,
    isInitialViewportResolved,
    hasInitialPublicActions,
    initialViewportError,
    retryInitialViewport,
    handleManualViewportInteraction,
    handleViewportChange,
  });
  mocks.useMapFeedData.mockReturnValue({
    data: null,
    allItems: items,
    items,
    summary: { totalKg: 0, totalButts: 0, wasteKnownActions: 0, wasteCoverageRate: 0 },
    error: null,
    isLoading: false,
    isValidating: false,
    reload: vi.fn(),
    freshnessLabel: null,
    partialSourcesLabel: "inconnues",
    hasPartialSource: false,
  });
  return { setZoneQuery };
}

function renderPage() {
  return renderToStaticMarkup(
    React.createElement(ActionsMapPageClient, { impactMetrics: [] }),
  );
}

describe("ActionsMapPageClient initial viewport contract", () => {
  beforeEach(() => {
    mocks.useActionsMapFilters.mockReset();
    mocks.useActionsMapViewport.mockReset();
    mocks.useMapFeedData.mockReset();
    mocks.feedContentProps.mockReset();
    mocks.routerPush.mockReset();
    mocks.searchParams = new URLSearchParams();
    mocks.selectedAction = null;
  });

  it("exposes a resolver error with retry and never renders a false empty feed", () => {
    const resolverError = new Error("resolver failed");
    const retryInitialViewport = vi.fn();
    configurePageState({
      viewport: null,
      initialViewportError: resolverError,
      hasInitialPublicActions: false,
      retryInitialViewport,
    });

    const markup = renderPage();
    const feedRequest = mocks.useMapFeedData.mock.calls[0]?.[0] as unknown as FeedRequest;
    const feedContentProps = mocks.feedContentProps.mock.calls[0]?.[0] as unknown as FeedContentProps;

    expect(markup).toContain("Carte indisponible");
    expect(markup).toContain("Réessayer");
    expect(markup).not.toContain("Aucune action");
    expect(feedRequest).toEqual(expect.objectContaining({
      enabled: false,
      viewport: null,
      scoreScope: "global",
      displayMode: "observed",
      scoreMethod: "maximum",
    }));
    expect(feedContentProps).toEqual(expect.objectContaining({
      initialViewportError: resolverError,
      onRetryInitialViewport: retryInitialViewport,
      scoreScope: "global",
      displayMode: "observed",
      scoreMethod: "maximum",
    }));
  });

  it("keeps the feed enabled with a stable fallback and never returns [0, 0]", () => {
    configurePageState({ viewport: FALLBACK_VIEWPORT, hasInitialPublicActions: true });

    const markup = renderPage();
    const feedRequest = mocks.useMapFeedData.mock.calls[0]?.[0] as unknown as FeedRequest;

    expect(feedRequest).toEqual(expect.objectContaining({
      enabled: true,
      viewport: FALLBACK_VIEWPORT,
      scoreScope: "global",
      displayMode: "observed",
      scoreMethod: "maximum",
    }));
    if (!feedRequest.viewport) throw new Error("Expected the map feed viewport to be resolved");
    expect(feedRequest.viewport.center).not.toEqual([0, 0]);
    expect(markup).toContain('data-testid="immersive-layout"');
    expect(markup).not.toContain("Carte indisponible");
    expect(markup).not.toContain("Aucune action");
  });

  it("keeps the dynamic subtitle without adding a second primary heading", () => {
    configurePageState({ viewport: FALLBACK_VIEWPORT, hasInitialPublicActions: true });

    const markup = renderPage();

    expect(markup.match(/<h1\b/g) ?? []).toHaveLength(0);
    expect(markup).toContain("Score de pollution le jour de l’action actif.");
  });

  it("keeps manual viewport interaction as the consumer priority", () => {
    const manualViewport = {
      ...FALLBACK_VIEWPORT,
      center: [43.6045, 1.444] as [number, number],
    };
    const handleManualViewportInteraction = vi.fn();
    configurePageState({
      viewport: manualViewport,
      isInitialViewportResolved: false,
      hasInitialPublicActions: false,
      handleManualViewportInteraction,
    });

    renderPage();
    const feedRequest = mocks.useMapFeedData.mock.calls[0]?.[0] as unknown as FeedRequest;
    const feedContentProps = mocks.feedContentProps.mock.calls[0]?.[0] as unknown as FeedContentProps;

    expect(feedRequest.viewport).toBe(manualViewport);
    if (!feedRequest.viewport) throw new Error("Expected the manual map viewport to be forwarded");
    expect(feedRequest.viewport.center).not.toEqual([0, 0]);
    expect(feedContentProps.initialViewport).toBe(manualViewport);
    expect(feedContentProps.onViewportInteraction).toEqual(expect.any(Function));
    feedContentProps.onViewportInteraction();
    expect(handleManualViewportInteraction).toHaveBeenCalledTimes(1);
  });

  it("merges a public deep-link target fetched outside the initial viewport", () => {
    const outsideViewportAction = {
      id: "outside-viewport",
      location_label: "Action hors viewport",
    };
    mocks.searchParams = new URLSearchParams("tab=journal&actionId=outside-viewport");
    mocks.selectedAction = outsideViewportAction;
    configurePageState({
      items: [{ id: "visible-action", location_label: "Action visible" }],
    });

    renderPage();
    const feedContentProps = mocks.feedContentProps.mock.calls[0]?.[0] as unknown as FeedContentProps;

    expect(feedContentProps.selectedActionId).toBe("outside-viewport");
    expect(feedContentProps.frameSelectedActionId).toBe("outside-viewport");
    expect(feedContentProps.feedData.items).toContain(outsideViewportAction);
    expect(feedContentProps.feedData.allItems).toContain(outsideViewportAction);
  });

  it("writes selection and deselection as browser-history navigations", () => {
    configurePageState();
    renderPage();
    const feedContentProps = mocks.feedContentProps.mock.calls[0]?.[0] as unknown as FeedContentProps;

    feedContentProps.onOpenAction("action-1");
    expect(mocks.routerPush).toHaveBeenCalledWith(
      "/actions/map?actionId=action-1",
      { scroll: false },
    );

    mocks.routerPush.mockReset();
    mocks.searchParams = new URLSearchParams("actionId=action-1");
    configurePageState();
    renderPage();
    const selectedFeedContentProps = mocks.feedContentProps.mock.calls.at(-1)?.[0] as unknown as FeedContentProps;
    selectedFeedContentProps.onOpenAction("action-1");
    expect(mocks.routerPush).toHaveBeenCalledWith("/actions/map", { scroll: false });
  });

  it("does not navigate when a filter changes without a selected action", () => {
    const { setZoneQuery } = configurePageState();
    renderPage();
    const feedContentProps = mocks.feedContentProps.mock.calls[0]?.[0] as unknown as FeedContentProps & {
      onZoneQueryChange: (query: string) => void;
    };

    feedContentProps.onZoneQueryChange("Paris");

    expect(setZoneQuery).toHaveBeenCalledWith("Paris");
    expect(mocks.routerPush).not.toHaveBeenCalled();
  });
});
