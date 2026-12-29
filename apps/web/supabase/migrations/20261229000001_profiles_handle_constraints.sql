-- Keep public profile handles technical, bounded, and non-reserved at the database boundary.
-- The registry is intentionally small and SQL-owned because no canonical application registry exists.
alter table public.profiles
  add constraint profiles_handle_format_check
  check (
    handle is null
    or (
      char_length(handle) between 1 and 30
      and handle collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
    )
  );

alter table public.profiles
  add constraint profiles_handle_not_reserved_check
  check (
    handle is null
    or handle <> all (array[
      'admin',
      'api',
      'auth',
      'cleanmymap',
      'support',
      'system',
      'user'
    ]::text[])
  );
