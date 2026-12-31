-- PURPOSE: Add atomic, idempotent writes for the neutral progression state.
-- CALLER: Authenticated Next.js handlers through the server-only service client.
-- AUTHORIZATION_BOUNDARY: RPC execute is granted only to service_role; handlers
--   bind p_user_id to the authenticated session and never accept it in payloads.
-- IDEMPOTENCY: intro timestamps, claimed level ledger keys and final timestamps
--   are monotonic and return the prior state on duplicate calls.
-- ATOMICITY: Each RPC locks the user state row before checking or writing.
-- FAILURE_BEHAVIOR: Invalid identity or unmet progression gates raise PT409.
-- SEARCH_PATH: public, pg_temp on every SECURITY DEFINER function.
-- GRANTS: EXECUTE revoked from PUBLIC, anon and authenticated; service_role only.

CREATE OR REPLACE FUNCTION public.quest_mark_intro_seen(p_user_id text)
RETURNS TABLE(already_seen boolean, intro_seen_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_state public.quest_user_state%ROWTYPE;
BEGIN
  IF coalesce(btrim(p_user_id), '') = '' THEN
    RAISE EXCEPTION 'Invalid user identity' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_user_state (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_state
  FROM public.quest_user_state
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF v_state.intro_seen_at IS NOT NULL THEN
    RETURN QUERY SELECT true, v_state.intro_seen_at;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.quest_user_items
    WHERE user_id = p_user_id AND discovered_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Introduction is not available' USING ERRCODE = 'PT409';
  END IF;

  UPDATE public.quest_user_state
  SET intro_seen_at = now(), updated_at = now()
  WHERE user_id = p_user_id
  RETURNING * INTO v_state;

  RETURN QUERY SELECT false, v_state.intro_seen_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.quest_claim_level_keys(p_user_id text)
RETURNS TABLE(already_claimed boolean, claimed_level integer, key_delta integer, keys_balance integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_state public.quest_user_state%ROWTYPE;
  v_discovered_count integer := 0;
  v_target_level integer := 1;
  v_delta integer := 0;
  v_inserted integer := 0;
BEGIN
  IF coalesce(btrim(p_user_id), '') = '' THEN
    RAISE EXCEPTION 'Invalid user identity' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_user_state (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_state
  FROM public.quest_user_state
  WHERE user_id = p_user_id
  FOR UPDATE;

  SELECT count(*)::integer INTO v_discovered_count
  FROM public.quest_user_items
  WHERE user_id = p_user_id AND discovered_at IS NOT NULL;

  v_target_level := CASE
    WHEN v_discovered_count >= 10 THEN 4
    WHEN v_discovered_count >= 6 THEN 3
    WHEN v_discovered_count >= 3 THEN 2
    ELSE 1
  END;
  v_delta := greatest(0, v_target_level - v_state.last_level_key_claimed);

  IF v_delta > 0 THEN
    INSERT INTO public.quest_key_events (user_id, idempotency_key, delta, reason_code)
    VALUES (
      p_user_id,
      format('level_up:%s', v_target_level),
      v_delta,
      'level_up_claim'
    )
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    IF v_inserted = 1 THEN
      UPDATE public.quest_user_state
      SET keys_balance = keys_balance + v_delta,
          keys_earned_total = keys_earned_total + v_delta,
          last_level_key_claimed = v_target_level,
          updated_at = now()
      WHERE user_id = p_user_id
      RETURNING * INTO v_state;
    ELSE
      v_delta := 0;
    END IF;
  END IF;

  RETURN QUERY SELECT v_delta = 0, v_state.last_level_key_claimed, v_delta, v_state.keys_balance;
END;
$function$;

CREATE OR REPLACE FUNCTION public.quest_record_final_solution(p_user_id text)
RETURNS TABLE(already_solved boolean, final_solved_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_state public.quest_user_state%ROWTYPE;
  v_total_items integer := 0;
  v_discovered_count integer := 0;
BEGIN
  IF coalesce(btrim(p_user_id), '') = '' THEN
    RAISE EXCEPTION 'Invalid user identity' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_user_state (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_state
  FROM public.quest_user_state
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF v_state.final_solved_at IS NOT NULL THEN
    RETURN QUERY SELECT true, v_state.final_solved_at;
    RETURN;
  END IF;

  SELECT count(*)::integer INTO v_total_items
  FROM public.quest_definitions
  WHERE is_active = true;

  SELECT count(*)::integer INTO v_discovered_count
  FROM public.quest_user_items user_item
  JOIN public.quest_definitions definition ON definition.item_code = user_item.item_code
  WHERE user_item.user_id = p_user_id
    AND user_item.discovered_at IS NOT NULL
    AND definition.is_active = true;

  IF v_total_items = 0 OR v_discovered_count < v_total_items THEN
    RAISE EXCEPTION 'Final step is not available' USING ERRCODE = 'PT409';
  END IF;

  UPDATE public.quest_user_state
  SET final_solved_at = now(), updated_at = now()
  WHERE user_id = p_user_id
  RETURNING * INTO v_state;

  RETURN QUERY SELECT false, v_state.final_solved_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.quest_mark_intro_seen(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quest_claim_level_keys(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quest_record_final_solution(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quest_mark_intro_seen(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.quest_claim_level_keys(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.quest_record_final_solution(text) TO service_role;
