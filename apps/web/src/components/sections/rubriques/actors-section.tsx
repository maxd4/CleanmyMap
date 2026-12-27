"use client";

import { useMemo } from "react";
import useSWR from "swr";
import { fetchActions, fetchMapActions } from "@/lib/actions/http";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { CmmFeedback } from "@/components/ui/cmm-feedback";
import type { ActionListResponse, ActionMapResponse } from "@/lib/actions/types";
import { buildActorActivityCards } from "@/lib/community/engagement";
import { ActorsActivityGrid, ActorsHotspotsCard } from "./actors-section-view";
import { buildActorSectionHotspots, completedObservedActions, sourceIsComplete } from "./actors-section.model";

const ACTION_LIST_LIMIT = 200;
const MAP_ACTION_LIMIT = 220;

export function ActorsSection() {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  
  const { data: mapData, isLoading: mapLoading, error: mapError } = useSWR<ActionMapResponse>(
    ["section-actors-map"],
    () => fetchMapActions({ limit: MAP_ACTION_LIMIT, days: 365, status: "approved", types: "action", observedOnly: true }),
  );
  const { data: actionsData, isLoading: actionsLoading, error: actionsError } = useSWR<ActionListResponse>(
    ["section-actors-actions"],
    () => fetchActions({ status: "approved", limit: ACTION_LIST_LIMIT, days: 365, types: "action" }),
  );

  const hotspots = useMemo(() => {
    return buildActorSectionHotspots(mapData?.items ?? []);
  }, [mapData?.items]);

  const actorActivityCards = useMemo(() => {
    return buildActorActivityCards(completedObservedActions(actionsData?.items ?? []));
  }, [actionsData?.items]);

  const mapDataComplete = sourceIsComplete(mapData, mapError);
  const actionsDataComplete = sourceIsComplete(actionsData, actionsError);

  return (
    <section id="actors" aria-labelledby="actor-activity-title" className="space-y-4">
      <h2 id="actor-activity-title" className="text-xl font-bold cmm-text-primary">
        {fr ? "Activité des acteurs" : "Actors activity"}
      </h2>
      <p className="text-sm cmm-text-secondary">
        {fr ? "Activité issue des actions publiques observées au cours des 12 derniers mois. Agrégats non exhaustifs : jusqu’à 200 actions pour les fiches et 220 points pour les zones." : "Activity from public actions observed in the last 12 months. Aggregates are not exhaustive: up to 200 actions for profiles and 220 map points for areas."}
      </p>
      <ActorsSectionFeedback fr={fr} mapData={mapData} actionsData={actionsData} mapLoading={mapLoading} actionsLoading={actionsLoading} mapError={mapError} actionsError={actionsError} />
      <ActorsSectionResults fr={fr} mapData={mapData} actionsData={actionsData} mapLoading={mapLoading} actionsLoading={actionsLoading} mapDataComplete={mapDataComplete} actionsDataComplete={actionsDataComplete} hotspots={hotspots} actorActivityCards={actorActivityCards} />
    </section>
  );
}

function ActorsSectionFeedback({ fr, mapData, actionsData, mapLoading, actionsLoading, mapError, actionsError }: {
  fr: boolean;
  mapData?: ActionMapResponse;
  actionsData?: ActionListResponse;
  mapLoading: boolean;
  actionsLoading: boolean;
  mapError: unknown;
  actionsError: unknown;
}) {
  const feedback = [
    { show: mapLoading || actionsLoading, title: fr ? "Chargement de l’activité" : "Loading activity", body: fr ? "Les agrégats sont en cours de chargement." : "Activity aggregates are loading." },
    { show: hasMapFailure(mapError, mapData), tone: "error" as const, title: fr ? "Zones indisponibles" : "Areas unavailable", body: fr ? "Impossible de charger les actions cartographiques." : "Map actions could not be loaded." },
    { show: hasActionsFailure(actionsError, actionsData), tone: "error" as const, title: fr ? "Acteurs indisponibles" : "Actors unavailable", body: fr ? "Impossible de charger les actions observées." : "Observed actions could not be loaded." },
    { show: hasStaleData(mapError, mapData, actionsError, actionsData), tone: "warning" as const, title: fr ? "Données périmées" : "Stale data", body: fr ? "Les données en cache sont affichées après l’échec de leur actualisation." : "Cached data is shown because refresh failed." },
    { show: hasPartialSource(mapData, actionsData), tone: "warning" as const, title: fr ? "Sources partielles" : "Partial sources", body: fr ? "Une ou plusieurs sources d’activité sont indisponibles; les agrégats peuvent être incomplets." : "One or more activity sources are unavailable; aggregates may be incomplete." },
    { show: hasTruncatedResults(mapData, actionsData), tone: "warning" as const, title: fr ? "Résultats tronqués" : "Truncated results", body: fr ? "Les limites de résultats sont atteintes; ces agrégats ne sont pas exhaustifs." : "Result limits were reached; these aggregates are not exhaustive." },
  ];
  return <>{feedback.filter((item) => item.show).map((item) => <CmmFeedback key={item.title} tone={item.tone} title={item.title}>{item.body}</CmmFeedback>)}</>;
}

function hasMapFailure(error: unknown, data?: ActionMapResponse): boolean { return Boolean(error && !data); }
function hasActionsFailure(error: unknown, data?: ActionListResponse): boolean { return Boolean(error && !data); }
function hasStaleData(mapError: unknown, mapData?: ActionMapResponse, actionsError?: unknown, actionsData?: ActionListResponse): boolean {
  return Boolean(mapError && mapData || actionsError && actionsData);
}
function hasPartialSource(mapData?: ActionMapResponse, actionsData?: ActionListResponse): boolean {
  return Boolean(mapData?.partialSource || mapData?.sourceHealth?.partial || actionsData?.partialSource || actionsData?.sourceHealth?.partial);
}
function hasTruncatedResults(mapData?: ActionMapResponse, actionsData?: ActionListResponse): boolean {
  return Boolean(mapData?.isTruncated || actionsData?.isTruncated);
}

function ActorsSectionResults({ fr, mapData, actionsData, mapLoading, actionsLoading, mapDataComplete, actionsDataComplete, hotspots, actorActivityCards }: {
  fr: boolean;
  mapData?: ActionMapResponse;
  actionsData?: ActionListResponse;
  mapLoading: boolean;
  actionsLoading: boolean;
  mapDataComplete: boolean;
  actionsDataComplete: boolean;
  hotspots: Array<[string, number]>;
  actorActivityCards: ReturnType<typeof buildActorActivityCards>;
}) {
  return <div className="grid grid-cols-1 items-start gap-[var(--cmm-section-gap)] lg:grid-cols-[1fr_2fr]">
    {mapData ? <ActorsHotspotsCard fr={fr} loading={mapLoading} complete={mapDataComplete} hotspots={hotspots} /> : null}
    {actionsData ? <ActorsActivityGrid fr={fr} loading={actionsLoading} complete={actionsDataComplete} cards={actorActivityCards} /> : null}
  </div>;
}
