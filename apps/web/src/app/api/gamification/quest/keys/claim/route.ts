import { questClaimLevelKeysSchema } from "@/lib/gamification/quest/quest-schemas";
import { claimQuestLevelKeysForUser } from "@/lib/gamification/quest/quest-store";
import { handleAuthenticatedQuestPost, questPrivateJson } from "../../quest-route-helpers";

export async function POST(request: Request) {
  return handleAuthenticatedQuestPost(
    request,
    {
      routeLabel: "POST /api/gamification/quest/keys/claim",
      schema: questClaimLevelKeysSchema,
      rateLimit: { limit: 12, window: 60 },
    },
    async (getSupabase, userId) => {
      const claim = await claimQuestLevelKeysForUser(getSupabase(), userId);
      return questPrivateJson({ status: "ok", claim });
    },
  );
}
