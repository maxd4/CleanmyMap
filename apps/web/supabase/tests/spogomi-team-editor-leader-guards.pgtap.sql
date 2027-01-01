begin;

select plan(11);
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"spogomi-team-editor-leader-pgtap"}', true);

insert into public.actions (id, created_by_clerk_id, action_date, location_label, status, volunteers_count)
values ('a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1', 'spogomi-team-editor-leader-pgtap', current_date, 'Synthetic team editor', 'pending', 1);
insert into public.spogomi_events (
  id, action_id, created_by_clerk_id, name, mode, state, starts_at,
  regulation_version, regulation_status, team_size_config, regulation_config, location_label
) values (
  'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1',
  'spogomi-team-editor-leader-pgtap', 'Synthetic team editor', 'mixed', 'draft', now(),
  'pending', 'incomplete', '{}'::jsonb, '{}'::jsonb, 'Synthetic team editor'
);
insert into public.spogomi_divisions (
  id, event_id, division_type, division_key, regulation_version, regulation_status,
  regulation_config, team_size_config
) values (
  'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'casual', 'casual',
  'pending', 'incomplete', '{}'::jsonb, '{"casual":{"minMembers":null,"maxMembers":4}}'::jsonb
), (
  'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2', 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'world_cup', 'world_cup',
  'pending', 'incomplete', '{}'::jsonb, '{"casual":{"minMembers":null,"maxMembers":null}}'::jsonb
);
insert into public.spogomi_teams (id, event_id, division_id, team_number, public_name)
values
  ('d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1', 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 1, 'Team One'),
  ('e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1', 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 2, 'Team Two'),
  ('e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2', 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2', 1, 'World Cup Team');
insert into public.spogomi_participants (id, event_id, division_id, team_id, display_name)
values
  ('f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1', 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1', 'Leader A'),
  ('f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2', 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1', 'Member B');

select lives_ok($$update public.spogomi_teams set leader_participant_id = 'f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1' where id = 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1'$$, 'an active member of the team may be its leader');
select throws_ok($$update public.spogomi_teams set leader_participant_id = 'f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2' where id = 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1'$$, '23514', 'A team leader must be an active competitor assigned to the same team', 'a member from another team cannot be its leader');
select lives_ok($$insert into public.spogomi_participants (event_id, division_id, team_id, display_name) values ('b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1', 'Casual 2'), ('b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1', 'Casual 3'), ('b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1', 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1', 'Casual 4')$$, 'Casual accepts its configured maximum of four members');
set constraints spogomi_team_member_capacity_guard immediate;
select set_config('spogomi.composition_write_context', 'composition_manual_move', true);
select throws_ok($$update public.spogomi_participants set team_id = 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1' where id = 'f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2'$$, '23514', 'The SPOGOMI team has no available competitor place', 'Casual rejects a fifth member above its configured maximum');
select lives_ok($$insert into public.spogomi_participants (event_id, division_id, team_id, display_name) values ('b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2', 'e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2', 'World 1'), ('b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2', 'e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2', 'World 2'), ('b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2', 'e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2', 'World 3')$$, 'World Cup accepts the three competitor capacity');
select throws_ok($$insert into public.spogomi_participants (event_id, division_id, team_id, display_name) values ('b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', 'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2', 'e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2', 'World 4')$$, '23514', 'The SPOGOMI team has no available competitor place', 'World Cup rejects a fourth competitor');
select set_config('spogomi.composition_write_context', 'composition_manual_move', true);
select lives_ok($$update public.spogomi_participants set team_id = 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1' where id = 'f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1'$$, 'a protected composition move can transfer a participant');
select is((select leader_participant_id from public.spogomi_teams where id = 'd1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1'), null::uuid, 'moving the leader clears the old team leader');
select lives_ok($$update public.spogomi_teams set leader_participant_id = 'f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1' where id = 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1'$$, 'the moved participant may lead the destination team');
select lives_ok($$update public.spogomi_participants set registration_status = 'withdrawn' where id = 'f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1'$$, 'withdrawal is allowed and triggers leader reconciliation');
select is((select leader_participant_id from public.spogomi_teams where id = 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1'), null::uuid, 'withdrawing the leader clears the team leader');

select * from finish();
rollback;
