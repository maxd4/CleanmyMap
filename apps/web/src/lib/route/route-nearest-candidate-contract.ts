import type { Coordinate } from "./pedestrian-network";
import type { RoutePlannerOrigin } from "./route-planner";

export type RouteNearestRelevantReference = {
  kind: "precise" | "zone";
  center: Coordinate;
  source: RoutePlannerOrigin["source"] | "zone";
  label?: string;
  radiusKm?: number;
  bounds?: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
};

export type CandidateNodesResult = {
  candidates: Array<{
    id: string;
    point: Coordinate;
    accessDistanceKm: number;
  }>;
  considered: number;
  networkAccessFailures: number;
  aborted: boolean;
  timedOut: boolean;
};
