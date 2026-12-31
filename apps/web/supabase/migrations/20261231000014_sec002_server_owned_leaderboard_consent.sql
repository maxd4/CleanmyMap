-- SEC-002: leaderboard consent must pass the canonical Clerk eligibility
-- check in the server API. Browser roles cannot set the source-of-truth bit.
revoke update (leaderboard_public_opt_in)
  on table public.profiles
  from public, anon, authenticated;

-- Historical values predate a consistently enforced age/parental-consent
-- check. Revoke them without copying or retaining the affected identities;
-- each eligible account can explicitly opt in again through the server route.
update public.profiles
set leaderboard_public_opt_in = false,
    updated_at = timezone('utc', now())
where leaderboard_public_opt_in is true;

comment on column public.profiles.leaderboard_public_opt_in is
  'Explicit consent managed only by the server after canonical Clerk age and parental-consent eligibility checks; false by default.';
