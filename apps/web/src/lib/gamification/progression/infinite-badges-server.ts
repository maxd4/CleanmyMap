import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getCurrentUserIdentity } from "@/lib/authz";
import { loadCurrentGamificationFacts } from "./gamification-facts-loader";
import { loadGamificationLedgerEvents } from "./gamification-summary-loader";
import { buildCurrentMilestones } from "./milestones";
import { loadSensitiveZoneApaisementSummary } from "./sensitive-zone-badge";
import { buildModerationProgressionState, canViewModerationProgression } from "./moderation-progression";

export async function getInfiniteBadgeTotals(userId: string) {
  const supabase = getSupabaseServerClient(true);
  const identity = await getCurrentUserIdentity({ readOnly: true, strict: true }).catch(() => null);
  const canViewModeration = canViewModerationProgression(identity, userId);
  const [facts, events, sensitiveZoneApaisement] = await Promise.all([
    loadCurrentGamificationFacts(supabase, userId, { readOnlyAuthorization: true, includeModeration: canViewModeration }),
    loadGamificationLedgerEvents(supabase, userId),
    loadSensitiveZoneApaisementSummary(supabase, userId).catch(() => null),
  ]);
  if (!facts.economyV3) throw new Error("Missing canonical economy projection");
  const count = (family: string) => facts.economyV3?.progressions.find((row) => row.family === family)?.count ?? 0;
  return {
    newPlaces: count("exploration"),
    participationCount: count("participation"),
    organisationCount: count("organisation"),
    cleanZonesCount: count("clean_zones"),
    cartographyCount: count("cartography"),
    productFeedbackCount: count("product_feedback"),
    regularityCount: count("regularity"),
    versatilityCount: count("versatility"),
    milestones: buildCurrentMilestones({ completeActionsCount: count("organisation"), events }),
    sensitiveZoneApaisement,
    moderationProgression: canViewModeration ? buildModerationProgressionState(count("moderation")) : null,
  };
}
