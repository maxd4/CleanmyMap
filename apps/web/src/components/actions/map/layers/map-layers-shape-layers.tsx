"use client";

import { useEffect, useRef, useState } from "react";
import { useMap } from "react-leaflet";
import type { ActionDataContract } from "@/lib/actions/contracts/contract-model";
import {
  groupActionsByCorridor,
} from "@/lib/actions/pollution/corridor-history";
import { useActionPollutionScoreReferences } from "../scores/action-pollution-score-references-context";
import type { ActionPointLayerProps, ShapeBasemapMode } from "./map-layers.shared";
import {
  ShapeLayerItem,
  type ActionShapeLayerRef,
} from "./map-layers-shape-item";

type ShapeLayerRefs = Record<string, { visible?: ActionShapeLayerRef; casing?: ActionShapeLayerRef }>;

function bringShapeToFront(layerRefs: React.MutableRefObject<ShapeLayerRefs>, actionId: string | null) {
  if (!actionId) return;
  const layers = layerRefs.current[actionId];
  layers?.casing?.bringToFront?.();
  layers?.visible?.bringToFront?.();
}

function useShapeLayerViewport(map: ReturnType<typeof useMap>) {
  const [zoom, setZoom] = useState(() => map.getZoom());
  useEffect(() => {
    const handleZoomEnd = () => setZoom(map.getZoom());
    map.on("zoomend", handleZoomEnd);
    return () => { map.off("zoomend", handleZoomEnd); };
  }, [map]);
  return zoom;
}

function useShapeLayerFocus(
  selectedActionId: string | null,
  hoveredActionId: string | null,
  layerRefs: React.MutableRefObject<ShapeLayerRefs>,
) {
  useEffect(() => {
    if (!selectedActionId) return;
    layerRefs.current[selectedActionId]?.visible?.openPopup?.();
  }, [selectedActionId, layerRefs]);

  useEffect(() => {
    bringShapeToFront(layerRefs, hoveredActionId);
    bringShapeToFront(layerRefs, selectedActionId);
  }, [hoveredActionId, selectedActionId, layerRefs]);
}

function buildShapeLayerData(items: ActionPointLayerProps["items"]) {
  const actionItemsById = new Map(
    items.filter((item) => item.contract).map((item) => [item.id, item] as const),
  );
  const corridorHistories = groupActionsByCorridor(
    items.filter((item) => item.contract).map((item) => item.contract as unknown as ActionDataContract),
  );
  return { actionItemsById, corridorHistories };
}

export function ShapeLayers({
  items,
  visible = true,
  selectedActionId = null,
  onSelectAction,
  displayMode = "projected_today",
  currentPlaceStateViews = [],
  scoreScope = "global",
  basemapMode = "light",
}: ActionPointLayerProps) {
  const { references, isLoading: referencesLoading } = useActionPollutionScoreReferences();
  const map = useMap();
  const now = new Date();
  const [hoveredActionId, setHoveredActionId] = useState<string | null>(null);
  const layerRefs = useRef<ShapeLayerRefs>({});
  const zoom = useShapeLayerViewport(map);
  useShapeLayerFocus(selectedActionId, hoveredActionId, layerRefs);
  const { actionItemsById, corridorHistories } = buildShapeLayerData(items);
  const sharedItemProps = {
    currentPlaceStateViews, displayMode, scoreScope, basemapMode: basemapMode as ShapeBasemapMode,
    selectedActionId, hoveredActionId, onSelectAction, map, zoom, layerRefs, setHoveredActionId,
    references, referencesLoading, now, actionItemsById, corridorHistories,
  };

  if (!visible) {
    return null;
  }

  return (
    <>
      {items.map((item) => <ShapeLayerItem key={`shape-${item.id}`} item={item} {...sharedItemProps} />)}
    </>
  );
}
