alter policy service_email_quota_reservations_service_only
  on public.service_email_quota_reservations
  using ((select auth.role()) = 'service_role')
  with check ((select auth.role()) = 'service_role');
