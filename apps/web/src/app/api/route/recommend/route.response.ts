import { NextResponse } from "next/server";
import {
  buildRouteOperationalContext,
  buildRouteProofContext,
  type RouteRecommendationResponseInput,
} from "./route.response.builders";
import {
  buildEmptyRouteResponsePayload,
  buildResultRouteResponsePayload,
} from "./route.response.payload";

function hasRealRouteGeometry(
  context: ReturnType<typeof buildRouteOperationalContext>,
): boolean {
  if (context.groupRoutes.length > 0) {
    return context.groupRoutes.some(({ routeGeometry }) =>
      routeGeometry.distanceKm > 0 || routeGeometry.durationMinutes > 0,
    );
  }
  return context.multiRoute.totalDistanceKm > 0 || context.multiRoute.totalDurationMinutes > 0;
}

function buildRouteRecommendationPayload(
  input: RouteRecommendationResponseInput,
  context: ReturnType<typeof buildRouteOperationalContext>,
  proofs: ReturnType<typeof buildRouteProofContext>,
) {
  if (input.planning.plannedStops.length === 0 && !hasRealRouteGeometry(context)) {
    return buildEmptyRouteResponsePayload(input, context, proofs);
  }
  return buildResultRouteResponsePayload(input, context, proofs);
}

export function buildRouteRecommendationResponse(
  input: RouteRecommendationResponseInput,
): NextResponse {
  const context = buildRouteOperationalContext(input);
  const proofs = buildRouteProofContext(input, context);
  const responsePayload = buildRouteRecommendationPayload(input, context, proofs);
  return NextResponse.json(responsePayload);
}
