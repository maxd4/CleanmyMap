BEGIN;

-- PURPOSE: Provide an atomic test-only control for the configured IMU owner's quest state.
-- CALLER: The authenticated owner-only Next.js self-test route through the server-only service client.
-- AUTHORIZATION_BOUNDARY: EXECUTE is granted only to service_role; the route binds p_user_id to access.userId.
-- IDEMPOTENCY: Grants are unique by (user_id, item_code); repeating grants preserves discovered state.
-- ATOMICITY: Every action runs in this function's single PostgreSQL transaction.
-- FAILURE_BEHAVIOR: Invalid identity/action, inactive item, or out-of-range key balance raises PT409.
-- SEARCH_PATH: public, pg_temp; object references are schema-qualified.
-- GRANTS: EXECUTE revoked from PUBLIC, anon and authenticated; only service_role may execute.

CREATE OR REPLACE FUNCTION public.quest_admin_selftest_apply(
  p_user_id text,
  p_action text,
  p_item_code text DEFAULT NULL,
  p_keys_balance integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_rows integer := 0;
  v_active_total integer := 0;
  v_discovered_total integer := 0;
BEGIN
  IF p_user_id IS NULL OR char_length(btrim(p_user_id)) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid quest self-test identity' USING ERRCODE = 'PT409';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('grant_item', 'grant_all', 'revoke_item', 'reset_all', 'set_keys') THEN
    RAISE EXCEPTION 'Invalid quest self-test action' USING ERRCODE = 'PT409';
  END IF;
  IF p_action IN ('grant_item', 'revoke_item') THEN
    IF p_item_code IS NULL OR p_item_code !~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$' OR p_keys_balance IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid quest self-test item' USING ERRCODE = 'PT409';
    END IF;
  ELSIF p_action = 'set_keys' THEN
    IF p_item_code IS NOT NULL OR p_keys_balance IS NULL OR p_keys_balance NOT BETWEEN 0 AND 999 THEN
      RAISE EXCEPTION 'Invalid quest self-test key balance' USING ERRCODE = 'PT409';
    END IF;
  ELSIF p_item_code IS NOT NULL OR p_keys_balance IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected quest self-test parameters' USING ERRCODE = 'PT409';
  END IF;

  IF p_action IN ('grant_item', 'grant_all', 'set_keys') THEN
    INSERT INTO public.quest_user_state (user_id)
    VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;

    PERFORM 1
    FROM public.quest_user_state
    WHERE user_id = p_user_id
    FOR UPDATE;
  ELSIF p_action IN ('revoke_item', 'reset_all') THEN
    PERFORM 1
    FROM public.quest_user_state
    WHERE user_id = p_user_id
    FOR UPDATE;
  END IF;

  IF p_action = 'grant_item' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.quest_definitions
      WHERE item_code = p_item_code AND is_active = true
    ) THEN
      RAISE EXCEPTION 'Active quest item not found' USING ERRCODE = 'PT409';
    END IF;

    INSERT INTO public.quest_user_items (user_id, item_code, discovered_at)
    VALUES (p_user_id, p_item_code, now())
    ON CONFLICT (user_id, item_code) DO UPDATE
      SET discovered_at = coalesce(public.quest_user_items.discovered_at, EXCLUDED.discovered_at),
          updated_at = now()
      WHERE public.quest_user_items.discovered_at IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  ELSIF p_action = 'grant_all' THEN
    INSERT INTO public.quest_user_items (user_id, item_code, discovered_at)
    SELECT p_user_id, definition.item_code, now()
    FROM public.quest_definitions AS definition
    WHERE definition.is_active = true
    ON CONFLICT (user_id, item_code) DO UPDATE
      SET discovered_at = coalesce(public.quest_user_items.discovered_at, EXCLUDED.discovered_at),
          updated_at = now()
      WHERE public.quest_user_items.discovered_at IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  ELSIF p_action = 'revoke_item' THEN
    DELETE FROM public.quest_user_items
    WHERE user_id = p_user_id AND item_code = p_item_code;
    GET DIAGNOSTICS v_rows = ROW_COUNT;

    SELECT count(*)::integer INTO v_active_total
    FROM public.quest_definitions WHERE is_active = true;
    SELECT count(*)::integer INTO v_discovered_total
    FROM public.quest_user_items AS user_item
    JOIN public.quest_definitions AS definition ON definition.item_code = user_item.item_code
    WHERE user_item.user_id = p_user_id
      AND user_item.discovered_at IS NOT NULL
      AND definition.is_active = true;

    IF v_active_total = 0 OR v_discovered_total < v_active_total THEN
      UPDATE public.quest_user_state
      SET phase_two_unlocked_at = NULL,
          final_solved_at = NULL,
          updated_at = now()
      WHERE user_id = p_user_id;
    END IF;
  ELSIF p_action = 'reset_all' THEN
    DELETE FROM public.quest_user_items WHERE user_id = p_user_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    DELETE FROM public.quest_key_events WHERE user_id = p_user_id;
    GET DIAGNOSTICS v_active_total = ROW_COUNT;
    v_rows := v_rows + v_active_total;
    DELETE FROM public.quest_dm_bonus_rewards WHERE user_id = p_user_id;
    GET DIAGNOSTICS v_active_total = ROW_COUNT;
    v_rows := v_rows + v_active_total;
    DELETE FROM public.quest_user_state WHERE user_id = p_user_id;
    GET DIAGNOSTICS v_active_total = ROW_COUNT;
    v_rows := v_rows + v_active_total;
  ELSIF p_action = 'set_keys' THEN
    INSERT INTO public.quest_user_state (user_id, keys_balance)
    VALUES (p_user_id, p_keys_balance)
    ON CONFLICT (user_id) DO UPDATE
      SET keys_balance = EXCLUDED.keys_balance,
          updated_at = now();
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  END IF;

  IF p_action IN ('grant_item', 'grant_all') THEN
    SELECT count(*)::integer INTO v_active_total
    FROM public.quest_definitions WHERE is_active = true;
    SELECT count(*)::integer INTO v_discovered_total
    FROM public.quest_user_items AS user_item
    JOIN public.quest_definitions AS definition ON definition.item_code = user_item.item_code
    WHERE user_item.user_id = p_user_id
      AND user_item.discovered_at IS NOT NULL
      AND definition.is_active = true;

    IF v_active_total > 0 AND v_discovered_total >= v_active_total THEN
      UPDATE public.quest_user_state
      SET phase_two_unlocked_at = coalesce(phase_two_unlocked_at, now()),
          updated_at = now()
      WHERE user_id = p_user_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('action', p_action, 'affected_rows', v_rows);
END;
$function$;

REVOKE ALL ON FUNCTION public.quest_admin_selftest_apply(text, text, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quest_admin_selftest_apply(text, text, text, integer)
  TO service_role;

COMMIT;
