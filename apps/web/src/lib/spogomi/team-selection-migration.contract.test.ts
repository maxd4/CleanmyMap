import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../../supabase/migrations/20261202000003_spogomi_team_selection_applications.sql", import.meta.url), "utf8");
const applicationDomain = migration.split("-- The existing individual admission owner remains canonical")[0];
const admission = readFileSync(new URL("../../../supabase/migrations/20261015000018_spogomi_public_admission_requests.sql", import.meta.url), "utf8");
const hardening = readFileSync(new URL("../../../supabase/migrations/20261202000009_spogomi_team_selection_hardening.sql", import.meta.url), "utf8");

describe("SPOGOMI collective team selection SQL contract", () => {
  it("keeps selection disabled when no per-event configuration exists and stores applications separately", () => {
    expect(migration).toContain("enabled boolean not null default false");
    expect(migration).toContain("create table public.spogomi_team_applications");
    expect(applicationDomain).not.toContain("insert into public.spogomi_team_join_requests");
    expect(applicationDomain).toContain("members jsonb not null check (jsonb_typeof(members) = 'array' and jsonb_array_length(members) = 3)");
    expect(applicationDomain).toContain("spogomi_team_application_members_not_distinct");
    expect(applicationDomain).toContain("questions jsonb");
  });
  it("stores private challenge media, versioned human decisions, and transactionally bounded selection", () => {
    expect(migration).toContain("values ('spogomi-team-applications', 'spogomi-team-applications', false");
    expect(migration).toContain("challenge_duration_minutes integer not null check (challenge_duration_minutes = 30)");
    expect(migration).toContain("decision in ('selected','waitlisted','rejected')");
    expect(migration).toContain("for update");
    expect(migration).toContain("spogomi_team_selection_capacity_reached");
    expect(migration).toContain("spogomi_team_application_events");
  });
  it("blocks direct World Cup registration only when selection is enabled and preserves the existing quiz owner", () => {
    expect(migration).toContain("spogomi_world_cup_team_selection_required");
    expect(migration).toContain("spogomi_registration_quiz_definition(p_event_id,v_division_id)");
    expect(migration).toContain("spogomi_create_team_for_division");
    expect(migration).toContain("spogomi_create_manual_place_for_division");
    expect(migration).toContain("spogomi_move_participant_to_team_for_division");
    expect(admission).toContain("create_spogomi_admission_request");
  });
  it("keeps private tables and RPCs behind service role and organizer checks", () => {
    expect(migration).toContain("revoke all on public.spogomi_team_selection_config, public.spogomi_team_applications");
    expect(migration).toContain("spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id)");
    expect(migration).not.toContain("createSignedUrl");
  });
  it("requires a published open application period and prevents resubmission after conversion", () => {
    expect(hardening).toContain("v_event.public_visibility <> 'published' or v_event.state <> 'registration_open'");
    expect(hardening).toContain("registrationPolicy,directRegistrationOpen");
    expect(hardening).toContain("previous.status='converted'");
  });
  it("freezes questionnaire snapshots, protects capacity reductions, and maps all converted members", () => {
    expect(hardening).toContain("questionnaire_snapshot is distinct from old.questionnaire_snapshot");
    expect(hardening).toContain("spogomi_team_selection_capacity_below_existing_selections");
    expect(hardening).toContain("spogomi_team_application_roster_members");
    expect(hardening).toContain("spogomi_team_application_roster_mapping_missing");
  });
  it("withdraws converted roster participants while retaining a timed private-photo deletion policy", () => {
    expect(hardening).toContain("registration_status='withdrawn'");
    expect(hardening).toContain("now() + interval '24 months'");
    expect(hardening).toContain("spogomi_delete_expired_team_application_photos");
  });
});
