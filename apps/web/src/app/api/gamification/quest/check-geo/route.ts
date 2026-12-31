import { questGeoCheckSchema } from "@/lib/gamification/quest/quest-schemas";
import {
  isAtMaxZoom,
  isWithinGeoTarget,
  type QuestGeoTarget,
} from "@/lib/gamification/quest/quest-geo-date";
import { handleAuthenticatedQuestPost, questPrivateJson } from "../quest-route-helpers";

type StoredGeoTarget = QuestGeoTarget & Readonly<{
  toleranceMeters: number;
  maxZoom: number;
}>;

function readStoredGeoTarget(value: unknown): StoredGeoTarget | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const target = {
    lat: row.geo_target_latitude,
    lng: row.geo_target_longitude,
    toleranceMeters: row.geo_tolerance_meters,
    maxZoom: row.geo_max_zoom,
  };
  if (typeof target.lat !== "number" || typeof target.lng !== "number"
    || typeof target.toleranceMeters !== "number" || typeof target.maxZoom !== "number") {
    return null;
  }
  return {
    lat: target.lat,
    lng: target.lng,
    toleranceMeters: target.toleranceMeters,
    maxZoom: target.maxZoom,
  };
}

export async function POST(request: Request): Promise<Response> {
  const response = await handleAuthenticatedQuestPost(
    request,
    {
      routeLabel: "POST /api/gamification/quest/check-geo",
      schema: questGeoCheckSchema,
      rateLimit: { limit: 10, window: 60 },
    },
    async (getSupabase, userId, input) => {
      const salt = process.env.QUEST_VERIFICATION_SALT?.trim() ?? "";
      if (salt.length < 8) {
        return questPrivateJson(
          { status: "unavailable", error: "Service temporairement indisponible." },
          503,
        );
      }
      if (!isAtMaxZoom(input.zoom, input.maxZoom)) {
        return questPrivateJson({ status: "invalid", error: "Validation refusée." }, 400);
      }

      const client = getSupabase();
      const definitionResult = await client
        .from("quest_definitions")
        .select("item_code,geo_target_latitude,geo_target_longitude,geo_tolerance_meters,geo_max_zoom")
        .eq("item_code", input.itemCode)
        .eq("is_active", true)
        .maybeSingle();
      if (definitionResult.error) throw new Error(definitionResult.error.message);
      if (!definitionResult.data) {
        return questPrivateJson({ status: "invalid", error: "Clé de découverte inconnue." }, 422);
      }

      const target = readStoredGeoTarget(definitionResult.data);
      if (!target || input.maxZoom !== target.maxZoom
        || !isWithinGeoTarget({ lat: input.lat, lng: input.lng }, target, target.toleranceMeters)) {
        return questPrivateJson({ status: "invalid", error: "Validation refusée." }, 400);
      }

      const result = await client.rpc("quest_record_discovery", {
        p_user_id: userId,
        p_item_code: input.itemCode,
      });
      if (result.error) throw new Error(result.error.message);
      const hasResult = Array.isArray(result.data)
        ? result.data.length > 0
        : Boolean(result.data && typeof result.data === "object");
      if (!hasResult) throw new Error("Quest geo discovery returned no result.");
      return questPrivateJson({ status: "ok" });
    },
  );
  // Justification Vercel: the geographic target is private and depends on the authenticated user and current verification result.
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
