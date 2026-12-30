drop policy if exists action_templates_select_manager
  on public.action_templates;

create policy action_templates_select_manager
  on public.action_templates
  for select
  to authenticated
  using (
    public.current_actor_can_manage_action_templates(organization_id)
    and archived_at is null
  );
