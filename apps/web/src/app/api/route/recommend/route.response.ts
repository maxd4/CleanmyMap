import { NextResponse } from "next/server";
import {
  buildRouteOperationalContext,
  buildRouteProofContext,
  type RouteRecommendationResponseInput,
} from "./route.response.builders";
import { buildRouteRecommendationPayload } from "./route.response.payload";

export function buildRouteRecommendationResponse(
  input: RouteRecommendationResponseInput,
): NextResponse {
  const context = buildRouteOperationalContext(input);
  const proofs = buildRouteProofContext(input, context);
  return NextResponse.json(buildRouteRecommendationPayload(input, context, proofs));
}
