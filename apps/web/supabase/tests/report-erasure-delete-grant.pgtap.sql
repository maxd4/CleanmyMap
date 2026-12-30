begin;

select plan(3);

select ok(
  has_table_privilege('service_role', 'public.report_generations', 'DELETE'),
  'service_role can delete report generation history for the guarded server handler'
);
select ok(
  not has_table_privilege('anon', 'public.report_generations', 'DELETE'),
  'anonymous browser role cannot delete report generation history'
);
select ok(
  not has_table_privilege('authenticated', 'public.report_generations', 'DELETE'),
  'authenticated browser role cannot delete report generation history'
);

select * from finish();
rollback;
