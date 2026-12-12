"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import type {
  RouteOptions,
  RouteRecommendationOrigin,
  RouteResponse,
  RouteOriginMode,
  RoutePlanningMode,
} from "../route-types";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import {
  DEFAULT_ROUTE_OPTIONS,
  ROUTE_DRAFT_STORAGE_KEY,
  readRouteDraftOptions,
  writeRouteDraftOptions,
} from "../route-draft-storage";
import {
  createRouteRecommendationSubmission,
  createRouteRequestGate,
  fetchRouteRecommendation,
  resolveRouteRequestOrigin,
  type RouteRecommendationSubmission,
} from "../route-request";
import { resolveBrowserRouteOrigin } from "../route-geolocation";
import { routeTerritorialGuidedModeValidationError } from "@/lib/route/route-planning-mode";
import { buildBoundedRouteStartZone } from "@/lib/route/route-start-location";

type RouteDraftSnapshot = {
  options: RouteOptions;
  hydrated: boolean;
};

const serverRouteDraftSnapshot: RouteDraftSnapshot = {
  options: { ...DEFAULT_ROUTE_OPTIONS },
  hydrated: false,
};
let nextRequestId = 0;
const noDraftSubscription = () => () => undefined;
const getServerRouteDraftSnapshot = () => serverRouteDraftSnapshot;
let cachedRouteDraftRaw: string | null | undefined;
let cachedRouteDraftSnapshot = serverRouteDraftSnapshot;

function routeOriginModeForStartLocation(
  startLocation: RouteOptions["startLocation"],
): RouteOriginMode {
  if (!startLocation) return "browser";
  return startLocation.mode === "zone" ? "zone" : startLocation.origin.source;
}

function readRouteDraftStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function getClientRouteDraftSnapshot(): RouteDraftSnapshot {
  const storage = readRouteDraftStorage();
  let raw: string | null = null;
  try {
    raw = storage?.getItem(ROUTE_DRAFT_STORAGE_KEY) ?? null;
  } catch {
    raw = null;
  }

  if (raw === cachedRouteDraftRaw && cachedRouteDraftSnapshot !== serverRouteDraftSnapshot) {
    return cachedRouteDraftSnapshot;
  }

  cachedRouteDraftRaw = raw;
  cachedRouteDraftSnapshot = {
    options: readRouteDraftOptions(storage),
    hydrated: true,
  };
  return cachedRouteDraftSnapshot;
}

function subscribeToRouteDraft(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === ROUTE_DRAFT_STORAGE_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}

export function useRouteData({
  initialOptions,
  initialPlanningMode,
  persistDraft = true,
}: {
  initialOptions?: Partial<RouteOptions>;
  initialPlanningMode?: RoutePlanningMode;
  persistDraft?: boolean;
} = {}) {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";

  const [optionsState, setOptionsState] = useState<RouteOptions>(() => ({
    ...DEFAULT_ROUTE_OPTIONS,
    ...initialOptions,
  }));
  const routeDraftSnapshot = useSyncExternalStore(
    persistDraft ? subscribeToRouteDraft : noDraftSubscription,
    persistDraft ? getClientRouteDraftSnapshot : getServerRouteDraftSnapshot,
    getServerRouteDraftSnapshot,
  );
  const [recommendationRequest, setRecommendationRequest] =
    useState<RouteRecommendationSubmission | null>(null);
  const [nearestRelevantRequest, setNearestRelevantRequest] =
    useState<RouteRecommendationSubmission | null>(null);
  const [acceptedAlternative, setAcceptedAlternative] =
    useState<RouteResponse | null>(null);
  const [acceptedSubmission, setAcceptedSubmission] = useState<RouteRecommendationSubmission | null>(null);
  const [alternativeDismissed, setAlternativeDismissed] = useState(false);
  const [planningMode, setPlanningModeState] = useState<RoutePlanningMode>(() => initialPlanningMode ?? { type: "free" });
  const [originMode, setOriginModeState] = useState<RouteOriginMode>(() => routeOriginModeForStartLocation(initialOptions?.startLocation));
  const [mapOrigin, setMapOriginState] = useState<RouteRecommendationOrigin | null>(() => {
    const start = initialOptions?.startLocation;
    return start?.mode === "precise" && start.origin.source === "map" ? start.origin : null;
  });
  const [originSelectionError, setOriginSelectionError] = useState(false);
  const [isResolvingOrigin, setIsResolvingOrigin] = useState(false);
  const [isRequestInFlight, setIsRequestInFlight] = useState(false);
  const requestController = useRef<AbortController | null>(null);
  const latestEditedOptions = useRef<RouteOptions | null>(null);
  const activeRequestId = useRef<number | null>(null);
  const requestGate = useRef(createRouteRequestGate());
  const [draftEditedBeforeHydration, setDraftEditedBeforeHydration] = useState(false);

  const options = persistDraft && routeDraftSnapshot.hydrated && !draftEditedBeforeHydration
    ? routeDraftSnapshot.options
    : optionsState;
  const isDraftHydrated = !persistDraft || routeDraftSnapshot.hydrated;
  const draftIsAuthoritative = persistDraft && isDraftHydrated && !draftEditedBeforeHydration;
  const effectiveOriginMode = draftIsAuthoritative
    ? routeOriginModeForStartLocation(routeDraftSnapshot.options.startLocation)
    : originMode;
  const effectiveMapOrigin = draftIsAuthoritative &&
      routeDraftSnapshot.options.startLocation?.mode === "precise" &&
      routeDraftSnapshot.options.startLocation.origin.source === "map"
    ? routeDraftSnapshot.options.startLocation.origin
    : mapOrigin;

  const invalidateRecommendation = useCallback(() => {
    requestController.current?.abort();
    requestController.current = null;
    activeRequestId.current = null;
    requestGate.current.finish();
    setRecommendationRequest(null);
    setNearestRelevantRequest(null);
    setAcceptedAlternative(null);
    setAcceptedSubmission(null);
    setAlternativeDismissed(true);
    setIsResolvingOrigin(false);
    setIsRequestInFlight(false);
  }, []);

  useEffect(() => () => {
    requestController.current?.abort();
    activeRequestId.current = null;
    requestGate.current.finish();
  }, []);

  const setOptions = useCallback<React.Dispatch<React.SetStateAction<RouteOptions>>>((update) => {
    const baseOptions = latestEditedOptions.current ?? options;
    const nextOptions = typeof update === "function" ? update(baseOptions) : update;
    // Even an unchanged options object can accompany a new origin mode.
    latestEditedOptions.current = nextOptions;
    invalidateRecommendation();
    setDraftEditedBeforeHydration(true);
    setOptionsState(nextOptions);
  }, [invalidateRecommendation, options]);

  const setOriginMode = useCallback((mode: RouteOriginMode) => {
    setOriginModeState(mode);
    setOriginSelectionError(false);
    if (mode !== "map") setMapOriginState(null);
    setOptions((previous) => {
      const startLocation = previous.startLocation;
      const keepsActiveSelection = mode === "zone"
        ? startLocation?.mode === "zone"
        : mode === "map"
          ? startLocation?.mode === "precise" && startLocation.origin.source === "map"
          : startLocation?.mode === "precise" && startLocation.origin.source === mode;
      return keepsActiveSelection
        ? previous
        : { ...previous, startLocation: undefined };
    });
  }, [setOptions]);

  const setPlanningMode = useCallback((mode: RoutePlanningMode) => {
    invalidateRecommendation();
    setPlanningModeState(
      mode.type === "event-centered"
        ? { ...mode }
        : mode.type === "territorial-guided"
          ? {
              ...mode,
              groups: mode.groups.map((group) => ({
                ...group,
                sector: { ...group.sector, center: { ...group.sector.center } },
                waypoints: group.waypoints.map((waypoint) => ({ ...waypoint })),
              })),
            }
          : { type: "free" },
    );
  }, [invalidateRecommendation]);

  const setMapOrigin = useCallback((origin: RouteRecommendationOrigin) => {
    setOriginModeState("map");
    setMapOriginState(origin);
    setOptions((previous) => ({
      ...previous,
      startLocation: { mode: "precise", label: "Point choisi sur la carte", origin },
    }));
    setOriginSelectionError(false);
  }, [setOptions]);

  const clearMapOrigin = useCallback(() => {
    setOriginModeState("map");
    setMapOriginState(null);
    setOptions((previous) => ({
      ...previous,
      ...(previous.startLocation?.mode === "precise" && previous.startLocation.origin.source === "map"
        ? { startLocation: undefined }
        : {}),
    }));
    setOriginSelectionError(false);
  }, [setOptions]);

  const setZoneCenter = useCallback((center: { latitude: number; longitude: number }) => {
    setOptions((previous) => {
      if (previous.startLocation?.mode !== "zone") return previous;
      const zone = buildBoundedRouteStartZone(
        previous.startLocation.label,
        center,
        previous.startLocation.zone.radiusKm,
        "user",
      );
      return { ...previous, startLocation: { mode: "zone", label: previous.startLocation.label, zone } };
    });
    setOriginSelectionError(false);
  }, [setOptions]);

  useEffect(() => {
    if (!persistDraft || !isDraftHydrated) return;

    writeRouteDraftOptions(readRouteDraftStorage(), options);
  }, [options, isDraftHydrated, persistDraft]);

  const fetchActiveRecommendation = useCallback((request: RouteRecommendationSubmission) => {
    const signal = activeRequestId.current === request.id
      ? requestController.current?.signal
      : AbortSignal.abort();
    return fetchRouteRecommendation(request, fetch, signal);
  }, []);

  const { data: primaryData, isLoading, error } = useSWR<RouteResponse, Error>(
    recommendationRequest
      ? ["section-route", recommendationRequest]
      : null,
    ([, request]: readonly [string, RouteRecommendationSubmission]) =>
      fetchActiveRecommendation(request),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      revalidateIfStale: false,
      shouldRetryOnError: false,
      onSuccess: () => {
        if (recommendationRequest?.id !== activeRequestId.current) return;
        activeRequestId.current = null;
        requestGate.current.finish();
        setIsRequestInFlight(false);
      },
      onError: () => {
        if (recommendationRequest?.id !== activeRequestId.current) return;
        activeRequestId.current = null;
        requestGate.current.finish();
        setIsRequestInFlight(false);
      },
    },
  );

  const {
    data: alternativeData,
    isLoading: isAlternativeLoading,
    error: alternativeError,
  } = useSWR<RouteResponse, Error>(
    nearestRelevantRequest
      ? ["section-route-nearest-relevant", nearestRelevantRequest]
      : null,
    ([, request]: readonly [string, RouteRecommendationSubmission]) =>
      fetchActiveRecommendation(request),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      revalidateIfStale: false,
      shouldRetryOnError: false,
      onSuccess: () => {
        if (nearestRelevantRequest?.id !== activeRequestId.current) return;
        activeRequestId.current = null;
        requestGate.current.finish();
        setIsRequestInFlight(false);
      },
      onError: () => {
        if (nearestRelevantRequest?.id !== activeRequestId.current) return;
        activeRequestId.current = null;
        requestGate.current.finish();
        setIsRequestInFlight(false);
      },
    },
  );

  const data = recommendationRequest ? acceptedAlternative ?? primaryData : undefined;
  const comparisonData = !acceptedAlternative && alternativeData?.nearestRelevantSearch?.status === "found"
    ? alternativeData
    : undefined;

  const picks = useMemo(() => data?.stops ?? [], [data?.stops]);

  const totalKm = useMemo(() => data?.travelDistanceKm ?? 0, [data?.travelDistanceKm]);

  const totalMinutes = useMemo(() => data?.travelMinutes ?? 0, [data?.travelMinutes]);

  const serviceMinutes = data?.serviceMinutesEstimate ?? null;
  const operationalTotalMinutes = data?.totalMinutesEstimate ?? null;

  const hasData = !isLoading && !error && Boolean(data);
  const hasRoute = hasData && (
    picks.length > 0 ||
    (data?.groupRoutes ?? []).some(({ plannedWaypoints, routeGeometry }) =>
      (plannedWaypoints?.length ?? 0) > 0 || routeGeometry.distanceKm > 0 || routeGeometry.durationMinutes > 0)
  );
  const planningModeValidationError = routeTerritorialGuidedModeValidationError(planningMode);

  const requestRecommendation = useCallback(async (
    overrides: Partial<RouteOptions> = {},
    searchMode: "standard" | "nearest_relevant" = "standard",
  ) => {
    const requestOptions = structuredClone({ ...options, ...overrides });
    if (planningModeValidationError) return;
    if (effectiveOriginMode === "map" && !effectiveMapOrigin) {
      setOriginSelectionError(true);
      return;
    }
    if (effectiveOriginMode === "zone" && !(requestOptions.startLocation?.mode === "zone" && requestOptions.startLocation.zone.confirmed)) {
      setOriginSelectionError(true);
      return;
    }
    if ((effectiveOriginMode === "address" || effectiveOriginMode === "gps") && requestOptions.startLocation?.mode !== "precise") {
      setOriginSelectionError(true);
      return;
    }

    if (!requestGate.current.start()) return;

    if (searchMode === "standard") {
      setRecommendationRequest(null);
      setNearestRelevantRequest(null);
      setAcceptedAlternative(null);
      setAcceptedSubmission(null);
      setAlternativeDismissed(true);
    }
    setIsRequestInFlight(true);
    setIsResolvingOrigin(effectiveOriginMode === "browser");
    const requestId = ++nextRequestId;
    requestController.current = new AbortController();
    activeRequestId.current = requestId;

    let origin: RouteRecommendationOrigin | undefined = requestOptions.startLocation?.mode === "precise"
      ? requestOptions.startLocation.origin
      : undefined;
    try {
      if (effectiveOriginMode === "browser") {
        origin = await resolveRouteRequestOrigin(effectiveOriginMode, effectiveMapOrigin, resolveBrowserRouteOrigin);
      }
    } catch {
      origin = undefined;
    } finally {
      if (activeRequestId.current === requestId) setIsResolvingOrigin(false);
    }

    if (activeRequestId.current !== requestId) return;
    setRecommendationRequest(
      createRouteRecommendationSubmission(
        requestId,
        requestOptions,
        origin,
        planningMode,
        searchMode,
      ),
    );
  }, [effectiveMapOrigin, effectiveOriginMode, options, planningMode, planningModeValidationError]);

  const requestNearestRelevantRoute = useCallback(
    async () => {
      setAlternativeDismissed(false);
      if (!recommendationRequest) {
        await requestRecommendation({}, "nearest_relevant");
        return;
      }
      if (!requestGate.current.start()) return;
      setIsRequestInFlight(true);
      const requestId = ++nextRequestId;
      requestController.current = new AbortController();
      activeRequestId.current = requestId;
      setNearestRelevantRequest({
        ...recommendationRequest,
        id: requestId,
        searchMode: "nearest_relevant",
      });
    },
    [recommendationRequest, requestRecommendation],
  );

  const acceptNearestRelevantRoute = useCallback(() => {
    if (!alternativeData || alternativeData.nearestRelevantSearch?.status !== "found") return;
    setAcceptedAlternative(alternativeData);
    setAcceptedSubmission(nearestRelevantRequest);
    setAlternativeDismissed(true);
    setNearestRelevantRequest(null);
    activeRequestId.current = null;
    requestGate.current.finish();
    setIsRequestInFlight(false);
  }, [alternativeData, nearestRelevantRequest]);

  const keepCurrentRoute = useCallback(() => {
    requestController.current?.abort();
    setAlternativeDismissed(true);
    setNearestRelevantRequest(null);
    activeRequestId.current = null;
    requestGate.current.finish();
    setIsRequestInFlight(false);
  }, []);

  return {
    options,
    setOptions,
    data,
    initialData: primaryData,
    resultSubmission: data ? acceptedSubmission ?? recommendationRequest : null,
    alternativeData: alternativeDismissed ? undefined : alternativeData,
    comparisonData,
    isAlternativeLoading,
    alternativeError,
    isLoading,
    error,
    picks,
    totalKm,
    totalMinutes,
    serviceMinutes,
    operationalTotalMinutes,
    hasData,
    hasRoute,
    fr,
    recommendationRequested: recommendationRequest !== null,
    planningMode,
    planningModeValidationError,
    setPlanningMode,
    originMode: effectiveOriginMode,
    setOriginMode,
    mapOrigin: effectiveMapOrigin,
    setMapOrigin,
    setZoneCenter,
    clearMapOrigin,
    originSelectionError,
    isResolvingOrigin,
    isRequestInFlight,
    requestRecommendation,
    requestNearestRelevantRoute,
    acceptNearestRelevantRoute,
    keepCurrentRoute,
  };
}
