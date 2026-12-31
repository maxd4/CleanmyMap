import { loadQuestSummaryForUser } from "@/lib/gamification/quest/quest-store";
import { handleAuthenticatedQuestGet, questPrivateJson } from "./quest-route-helpers";

export async function GET() {
  return handleAuthenticatedQuestGet("GET /api/gamification/quest", async (getSupabase, userId) => {
    const summary = await loadQuestSummaryForUser(getSupabase(), userId);
    // Justification Vercel: owner-scoped quest progress changes on discovery/hint unlock and must not be cached.
    return questPrivateJson({ status: "ok", quest: summary });
  });
}
