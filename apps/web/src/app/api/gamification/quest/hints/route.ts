import { questUnlockHintSchema } from "@/lib/gamification/quest/quest-schemas";
import { unlockQuestHintForUser } from "@/lib/gamification/quest/quest-store";
import { handleAuthenticatedQuestPost, questPrivateJson } from "../quest-route-helpers";

export async function POST(request: Request) {
  return handleAuthenticatedQuestPost(
    request,
    {
      routeLabel: "POST /api/gamification/quest/hints",
      schema: questUnlockHintSchema,
      rateLimit: { limit: 20, window: 60 },
    },
    async (getSupabase, userId, data) => {
      const hint = await unlockQuestHintForUser(getSupabase(), userId, data);
      return questPrivateJson({ status: "ok", hint });
    },
  );
}
