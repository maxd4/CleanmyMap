import { questIntroSeenSchema } from "@/lib/gamification/quest/quest-schemas";
import { markQuestIntroSeenForUser } from "@/lib/gamification/quest/quest-store";
import { handleAuthenticatedQuestPost, questPrivateJson } from "../quest-route-helpers";

export async function POST(request: Request) {
  return handleAuthenticatedQuestPost(
    request,
    {
      routeLabel: "POST /api/gamification/quest/intro",
      schema: questIntroSeenSchema,
      rateLimit: { limit: 10, window: 60 },
    },
    async (getSupabase, userId) => {
      const result = await markQuestIntroSeenForUser(getSupabase(), userId);
      return questPrivateJson({ status: "ok", intro: result });
    },
  );
}
