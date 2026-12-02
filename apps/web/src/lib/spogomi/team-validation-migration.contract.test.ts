import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("../../../supabase/migrations/20261202000002_spogomi_team_validation_evidence.sql", import.meta.url), "utf8");
const hardening = readFileSync(new URL("../../../supabase/migrations/20261202000010_spogomi_team_challenge_application_reuse.sql", import.meta.url), "utf8");
const route = readFileSync(new URL("../../app/api/spogomi/events/[eventId]/teams/[teamId]/team-challenge/route.ts", import.meta.url), "utf8");

describe("SPOGOMI World Cup team validation contract", () => {
  it("requires three distinct current participant quiz proofs and preserves snapshots", () => {
    expect(sql).toContain("spogomi_registration_quiz_definition(p_event_id,p_division_id)");
    expect(sql).toContain("registration_contract_revision bigint not null");
    expect(sql).toContain("candidate.registration_contract_revision=v_event.registration_contract_revision");
    expect(sql).toContain("spogomi_team_requires_three_distinct_competitors");
    expect(sql).toContain("spogomi_three_current_participant_quiz_proofs_required");
    expect(sql).toContain("composition_revision bigint not null");
    expect(sql).toContain("regulation_version text not null");
  });
  it("requires an explicit organizer decision and uses optimistic decision revisions", () => {
    expect(sql).toContain("spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id)");
    expect(sql).toContain("p_expected_decision_revision");
    expect(sql).toContain("spogomi_team_challenge_decision_stale");
    expect(sql).toContain("decision_revision bigint not null");
    expect(sql).toContain("decision in ('approved','rejected')");
  });
  it("keeps challenge photos private and limits signed reads to the organizer route", () => {
    expect(sql).toContain("'spogomi-team-challenge-proofs', 'spogomi-team-challenge-proofs', false");
    expect(sql).toContain("revoke all on public.spogomi_team_challenge_submissions, public.spogomi_team_challenge_decisions from public, anon, authenticated");
    expect(route).toContain("loadAuthorizedSpogomiEvent(eventId, access.userId)");
    expect(route).toContain("createSignedUrl(String(result.data.photo_storage_path), 300)");
  });
  it("derives final validity from the current challenge decision and active division referee assignment", () => {
    expect(sql).toContain("v_referee_status := public.spogomi_team_referee_status(p_event_id,p_division_id,p_team_id)");
    expect(sql).toContain("v_referee_status='assigned'");
    expect(sql).toContain("v_decision.submission_id=v_submission.id");
    expect(sql).toContain("'teamChallengeSubmitted',v_submission.id is not null");
    expect(sql).toContain("v_decision.submission_id<>v_submission.id then 'pending'");
  });
  it("reuses the selected application's approved private challenge without a second decision", () => {
    expect(hardening).toContain("source_application_decision_id uuid references public.spogomi_team_application_decisions(id)");
    expect(hardening).toContain("spogomi_team_application_zzz_challenge_reuse");
    expect(hardening).toContain("'spogomi-team-applications'");
    expect(hardening).toContain("to_jsonb(v_submission.quiz_proof_ids) is distinct from (v_snapshot->'quizProofIds')");
    expect(route).toContain("reusedCollectiveApplication: true");
  });
  it("returns individual incomplete states and binds evidence to team composition, not the event-wide revision", () => {
    expect(hardening).toContain("coalesce(cardinality(v_members),0)<>3");
    expect(hardening).toContain("v_status:='incomplete'");
    expect(hardening).toContain("compositionSignature");
    expect(hardening).not.toContain("v_submission.composition_revision=(v_snapshot->>'compositionRevision')::bigint");
  });
});
