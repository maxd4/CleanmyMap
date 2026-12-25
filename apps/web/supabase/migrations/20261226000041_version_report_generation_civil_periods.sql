-- Extend report period ids without changing the meaning of historical ids.
alter table public.report_generations
  drop constraint if exists report_generations_period_id_check;

alter table public.report_generations
  add constraint report_generations_period_id_check
  check (
    period_id in (
      'thirty_days',
      'three_months',
      'six_months',
      'twelve_months',
      'current_year',
      'full_history',
      'custom_range',
      'calendar_week_v2',
      'calendar_month_v2',
      'first_half_year_v2',
      'calendar_year_v2',
      'all_time_v2',
      'custom_range_v2'
    )
  );

alter table public.report_generation_publications
  drop constraint if exists report_generation_publications_period_id_check;

alter table public.report_generation_publications
  add constraint report_generation_publications_period_id_check
  check (
    period_id in (
      'thirty_days',
      'three_months',
      'six_months',
      'twelve_months',
      'current_year',
      'full_history',
      'custom_range',
      'calendar_week_v2',
      'calendar_month_v2',
      'first_half_year_v2',
      'calendar_year_v2',
      'all_time_v2',
      'custom_range_v2'
    )
  );
