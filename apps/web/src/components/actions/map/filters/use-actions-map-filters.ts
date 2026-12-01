"use client";

import { useEffect, useState } from "react";
import type { MarkerCategory } from "@/components/actions/map-marker-categories";
import type { ActionContextFilter } from "@/lib/actions/action-context";
import {
  buildDefaultActionsMapFilters,
  readActionsMapFiltersFromStorage,
  writeActionsMapFiltersToStorage,
  type ActionsMapFilters,
  type ActionsMapDateScope,
} from "./actions-map-filters.utils";

export function useActionsMapFilters(initialDays: number) {
  const [filters, setFilters] = useState<ActionsMapFilters>(() => {
    if (typeof window === "undefined") {
      return buildDefaultActionsMapFilters(initialDays);
    }
    return readActionsMapFiltersFromStorage(window.localStorage, initialDays);
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      writeActionsMapFiltersToStorage(window.localStorage, filters);
    }
  }, [filters]);

  return {
    filters,
    setDays: (days: number) =>
      setFilters((current) => ({ ...current, days })),
    setDateScope: (dateScope: ActionsMapDateScope) =>
      setFilters((current) => ({ ...current, dateScope })),
    setZoneQuery: (zoneQuery: string) =>
      setFilters((current) => ({ ...current, zoneQuery })),
    setContextFilter: (contextFilter: ActionContextFilter) =>
      setFilters((current) => ({ ...current, contextFilter })),
    setPloggingOnly: (ploggingOnly: boolean) =>
      setFilters((current) => ({ ...current, ploggingOnly })),
    toggleCategory: (category: MarkerCategory) =>
      setFilters((current) => ({
        ...current,
        visibleCategories: {
          ...current.visibleCategories,
          [category]: !current.visibleCategories[category],
        },
      })),
    resetFilters: () => setFilters(buildDefaultActionsMapFilters(initialDays)),
  };
}
