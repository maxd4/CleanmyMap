import { questDiscoverySchema } from "@/lib/gamification/quest/quest-schemas";
import { verifyAndRecordQuestDiscoveryForUser } from "@/lib/gamification/quest/quest-store";
import { handleAuthenticatedQuestPost, questPrivateJson } from "../quest-route-helpers";

export async function POST(request: Request) {
  return handleAuthenticatedQuestPost(
    request,
    {
      routeLabel: "POST /api/gamification/quest/discover",
      schema: questDiscoverySchema,
      rateLimit: { limit: 15, window: 60 },
    },
    async (getSupabase, userId, data) => {
      const salt = process.env.QUEST_VERIFICATION_SALT?.trim() ?? "";
      if (salt.length < 8) {
        return questPrivateJson(
          { status: "unavailable", error: "Service temporairement indisponible." },
          503,
        );
      }

      const result = await verifyAndRecordQuestDiscoveryForUser(getSupabase(), userId, data, salt);
      if (result.status === "invalid") {
        return questPrivateJson({ status: "invalid", error: "Validation refusée." }, 400);
      }
      return questPrivateJson({ status: "ok", discovery: result.discovery });
    },
  );
}
