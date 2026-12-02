import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSpogomiRegistrationQuiz } from "./preparation/registration-quiz-service";
import { loadSpogomiRefereeQuiz } from "./referee-qualification-service";
import type { SpogomiRegistrationQuizDefinition } from "./registration-quiz";
import type { SpogomiRefereeQuizDefinition } from "./referee-qualification-service";

export type SpogomiQuizInspectionDivision = {
  id: string;
  type: "casual" | "world_cup";
  participantQuiz: SpogomiRegistrationQuizDefinition | null;
  refereeQuiz: SpogomiRefereeQuizDefinition | null;
};

/** Load only the public, answer-redacted quiz contracts for a server-authorized organizer. */
export async function loadSpogomiEventQuizInspection(params: {
  supabase: SupabaseClient;
  eventId: string;
}): Promise<SpogomiQuizInspectionDivision[]> {
  const result = await params.supabase
    .from("spogomi_divisions")
    .select("id, division_type")
    .eq("event_id", params.eventId)
    .order("division_type", { ascending: true });
  if (result.error) throw result.error;

  const divisions = (result.data ?? []).flatMap((row) =>
    typeof row.id === "string" && (row.division_type === "casual" || row.division_type === "world_cup")
      ? [{ id: row.id, type: row.division_type }]
      : [],
  );

  return Promise.all(divisions.map(async (division) => {
    const [participantQuiz, refereeQuiz] = await Promise.all([
      loadSpogomiRegistrationQuiz({ supabase: params.supabase, eventId: params.eventId, divisionId: division.id }).catch(() => null),
      loadSpogomiRefereeQuiz({ supabase: params.supabase, eventId: params.eventId, divisionId: division.id }).catch(() => null),
    ]);
    return { ...division, participantQuiz, refereeQuiz };
  }));
}
