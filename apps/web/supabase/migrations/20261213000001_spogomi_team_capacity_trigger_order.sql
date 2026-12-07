-- Run legacy single-division resolution before capacity enforcement.
-- PostgreSQL orders same-event BEFORE triggers by trigger name. The previous
-- capacity trigger ran first and rejected a NULL division before the canonical
-- fill trigger could resolve a single-division event or reject an ambiguous
-- mixed event with its intended constraint error.
drop trigger if exists spogomi_team_capacity_guard on public.spogomi_teams;

create trigger spogomi_teams_z_capacity_guard
before insert or update of division_id on public.spogomi_teams
for each row execute function public.spogomi_enforce_team_capacity();

comment on trigger spogomi_teams_z_capacity_guard on public.spogomi_teams is
  'Runs after division resolution so every persisted division assignment is capacity-checked.';
