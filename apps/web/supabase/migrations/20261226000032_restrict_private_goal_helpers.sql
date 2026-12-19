begin;

-- The public SECURITY DEFINER RPCs call these helpers as their owner.
revoke all on function private.environmental_goal_source(text,text,text,text,uuid,integer)
  from public, anon, authenticated, service_role;
revoke all on function private.personal_ai_declaration_exclusively_owned_by(public.personal_ai_declarations,text,text,text)
  from public, anon, authenticated, service_role;

commit;
