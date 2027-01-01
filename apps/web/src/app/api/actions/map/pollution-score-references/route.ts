import { NextResponse } from "next/server";
import {
  loadActionCollectionContextReferenceAverages,
  loadActionCollectionReferenceAverages,
} from "@/lib/actions/action-collection-reference-averages";
import { loadPollutionScoreReferencesForMap } from "@/lib/actions/pollution/pollution-score-reference-snapshot";

export const runtime = "nodejs";

export async function GET() {
  try {
    const [pollutionResult, collectionResult, contextualCollectionResult] = await Promise.allSettled([
      loadPollutionScoreReferencesForMap(),
      loadActionCollectionReferenceAverages(),
      loadActionCollectionContextReferenceAverages(),
    ]);
    if (pollutionResult.status === "rejected") {
      throw pollutionResult.reason;
    }

    const result = pollutionResult.value;
    const collectionReferences = collectionResult.status === "fulfilled"
      ? collectionResult.value
      : null;
    const contextualCollectionReferences = contextualCollectionResult.status === "fulfilled"
      ? contextualCollectionResult.value
      : {};

    return NextResponse.json({ ...result, collectionReferences, contextualCollectionReferences }, {
      headers: {
        // Keep shared HTTP caches from extending the freshness of refreshed scientific references and collection averages.
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      {
        status: "error",
        error: "Impossible de charger la référence du score pollution.",
      },
      { status: 503 },
    );
  }
}
