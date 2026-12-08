"use client";

import { useMemo } from "react";
import useSWR from "swr";
import { fetchActions, fetchMapActions } from "@/lib/actions/http";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { CmmFeedback } from "@/components/ui/cmm-feedback";
import type { ActionListResponse, ActionMapResponse } from "@/lib/actions/types";
import { extractArea } from "@/lib/community/engagement.helpers";
import { buildActorActivityCards } from "@/lib/community/engagement";
import { ActorsActivityGrid, ActorsHotspotsCard } from "./actors-section-view";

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
    const byArea = new Map<string, number>();
    for (const item of mapData?.items ?? []) {
      if (item.record_type !== "action" || item.contract?.type !== "action" || item.contract.metadata.actionPhase !== "post_action_complete") continue;
      const area = extractArea(item.location_label ?? "");
      byArea.set(area, (byArea.get(area) ?? 0) + 1);
    }
    return [...byArea.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [mapData?.items]);

  const actorActivityCards = useMemo(() => {
    const items = (actionsData?.items ?? []).filter((item) =>
      item.contract?.type === "action" && item.contract.metadata.actionPhase === "post_action_complete",
    );
    return buildActorActivityCards(items);
  }, [actionsData?.items]);

  const mapDataComplete = Boolean(mapData)
    && !mapError
    && mapData?.partialSource !== true
    && mapData?.sourceHealth?.partial !== true
    && mapData?.isTruncated !== true;
  const actionsDataComplete = Boolean(actionsData)
    && !actionsError
    && actionsData?.partialSource !== true
    && actionsData?.sourceHealth?.partial !== true
    && actionsData?.isTruncated !== true;

  return (
    <section id="actors" aria-labelledby="actor-activity-title" className="space-y-4">
      <h2 id="actor-activity-title" className="text-xl font-bold cmm-text-primary">
        {fr ? "Activité des acteurs" : "Actors activity"}
      </h2>
      <p className="text-sm cmm-text-secondary">
        {fr ? "Activité issue des actions publiques observées au cours des 12 derniers mois. Agrégats non exhaustifs : jusqu’à 200 actions pour les fiches et 220 points pour les zones." : "Activity from public actions observed in the last 12 months. Aggregates are not exhaustive: up to 200 actions for profiles and 220 map points for areas."}
      </p>
      {(mapLoading || actionsLoading) && <CmmFeedback title={fr ? "Chargement de l’activité" : "Loading activity"}>{fr ? "Les agrégats sont en cours de chargement." : "Activity aggregates are loading."}</CmmFeedback>}
      {mapError && !mapData && <CmmFeedback tone="error" title={fr ? "Zones indisponibles" : "Areas unavailable"}>{fr ? "Impossible de charger les actions cartographiques." : "Map actions could not be loaded."}</CmmFeedback>}
      {actionsError && !actionsData && <CmmFeedback tone="error" title={fr ? "Acteurs indisponibles" : "Actors unavailable"}>{fr ? "Impossible de charger les actions observées." : "Observed actions could not be loaded."}</CmmFeedback>}
      {(mapError && mapData || actionsError && actionsData) && <CmmFeedback tone="warning" title={fr ? "Données périmées" : "Stale data"}>{fr ? "Les données en cache sont affichées après l’échec de leur actualisation." : "Cached data is shown because refresh failed."}</CmmFeedback>}
      {(mapData?.partialSource || mapData?.sourceHealth?.partial || actionsData?.partialSource || actionsData?.sourceHealth?.partial) && <CmmFeedback tone="warning" title={fr ? "Sources partielles" : "Partial sources"}>{fr ? "Une ou plusieurs sources d’activité sont indisponibles; les agrégats peuvent être incomplets." : "One or more activity sources are unavailable; aggregates may be incomplete."}</CmmFeedback>}
      {(mapData?.isTruncated || actionsData?.isTruncated) && <CmmFeedback tone="warning" title={fr ? "Résultats tronqués" : "Truncated results"}>{fr ? "Les limites de résultats sont atteintes; ces agrégats ne sont pas exhaustifs." : "Result limits were reached; these aggregates are not exhaustive."}</CmmFeedback>}
      <div className="grid grid-cols-1 items-start gap-[var(--cmm-section-gap)] lg:grid-cols-[1fr_2fr]">
        {mapData && <ActorsHotspotsCard fr={fr} loading={mapLoading} complete={mapDataComplete} hotspots={hotspots} />}
        {actionsData && <ActorsActivityGrid fr={fr} loading={actionsLoading} complete={actionsDataComplete} cards={actorActivityCards} />}
      </div>
    </section>
  );
}
