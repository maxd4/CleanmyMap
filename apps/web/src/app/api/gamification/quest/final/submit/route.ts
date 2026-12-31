import { questFinalSolutionSchema } from "@/lib/gamification/quest/quest-schemas";
import { recordQuestFinalSolutionForUser } from "@/lib/gamification/quest/quest-store";
import { verifyQuestSecret } from "@/lib/gamification/quest/quest-policy";
import { handleAuthenticatedQuestPost, questPrivateJson } from "../../quest-route-helpers";

export async function POST(request: Request) {
  return handleAuthenticatedQuestPost(
    request,
    {
      routeLabel: "POST /api/gamification/quest/final/submit",
      schema: questFinalSolutionSchema,
      rateLimit: { limit: 5, window: 60 },
    },
    async (getSupabase, userId, data) => {
      const salt = process.env.QUEST_VERIFICATION_SALT?.trim() ?? "";
      const expectedHash = process.env.QUEST_PHASE_TWO_VERIFICATION_HASH?.trim() ?? "";
      if (salt.length < 8 || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
        return questPrivateJson(
          { status: "unavailable", error: "Service temporairement indisponible." },
          503,
        );
      }
      if (!verifyQuestSecret(data.proof, expectedHash, salt)) {
        return questPrivateJson({ status: "invalid", error: "Validation refusée." }, 400);
      }
      const result = await recordQuestFinalSolutionForUser(getSupabase(), userId);
      return questPrivateJson({ status: "ok", final: result });
    },
  );
}
