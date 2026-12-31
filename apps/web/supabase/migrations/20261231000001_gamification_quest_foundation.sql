-- =============================================================================
-- Migration: 20261231000001_gamification_quest_foundation.sql
--
-- PURPOSE:
--   Add server-only persistence for the optional, separated hidden-collection
--   progression (definitions, per-user state, discovered items, idempotent key
--   ledger) and two atomic RPCs for hint unlocking and discovery recording.
-- CALLER:
--   Next.js server API handlers using service_role only.
-- AUTHORIZATION_BOUNDARY:
--   All tables and RPCs are strictly server-only. PUBLIC, anon, and
--   authenticated receive zero direct privileges (including TRUNCATE).
-- IDEMPOTENCY:
--   - quest_unlock_hint: returns already_unlocked=true and key_cost=0 if the
--     requested level is already <= current max level.
--   - quest_record_discovery: returns already_discovered=true without double
--     key grant or duplicate row.
--   - quest_key_events enforces UNIQUE (user_id, idempotency_key).
-- ATOMICITY:
--   Both RPCs lock the user's quest_user_state row FOR UPDATE before checking
--   balances or inserting rows so concurrent requests cannot double-spend or
--   double-grant keys.
-- FAILURE_BEHAVIOR:
--   Deterministic business refusals (insufficient keys, locked sequential
--   level, missing item/hint) raise SQLSTATE PT409.
-- SEARCH_PATH:
--   public, pg_temp (pinned on every SECURITY DEFINER function).
-- GRANTS:
--   EXECUTE revoked from PUBLIC, anon, authenticated; granted to service_role.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.quest_definitions (
  item_code text PRIMARY KEY CHECK (item_code ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$'),
  symbol_key text NOT NULL CHECK (char_length(symbol_key) BETWEEN 1 AND 64),
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  ai_scope text NOT NULL CHECK (ai_scope IN ('ai_direct', 'ai_help', 'ai_resistant')),
  source_kind text NOT NULL CHECK (source_kind IN ('web', 'repo', 'hybrid')),
  has_location_hints boolean NOT NULL DEFAULT true,
  xp_reward numeric(6,2) NOT NULL DEFAULT 0.5 CHECK (xp_reward >= 0),
  display_label jsonb NOT NULL,
  discovery_text jsonb NOT NULL,
  location_recall jsonb NOT NULL,
  quote_text jsonb,
  quote_attribution text,
  location_hints jsonb NOT NULL DEFAULT '{}'::jsonb,
  final_item_hints jsonb NOT NULL DEFAULT '{}'::jsonb,
  verification_hash text NOT NULL CHECK (verification_hash ~ '^[a-fA-F0-9]{64}$'),
  quota_profile text NOT NULL DEFAULT 'light' CHECK (quota_profile IN ('light', 'moderate', 'heavy_exception')),
  quota_notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quest_global_hints (
  level smallint PRIMARY KEY CHECK (level BETWEEN 1 AND 3),
  hint_text jsonb NOT NULL,
  key_cost integer NOT NULL CHECK (key_cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quest_user_state (
  user_id text PRIMARY KEY CHECK (char_length(user_id) BETWEEN 1 AND 128),
  keys_balance integer NOT NULL DEFAULT 1 CHECK (keys_balance >= 0),
  keys_earned_total integer NOT NULL DEFAULT 1 CHECK (keys_earned_total >= 0),
  keys_spent_total integer NOT NULL DEFAULT 0 CHECK (keys_spent_total >= 0),
  last_level_key_claimed integer NOT NULL DEFAULT 1 CHECK (last_level_key_claimed >= 1),
  distinct_visit_days integer NOT NULL DEFAULT 0 CHECK (distinct_visit_days >= 0),
  last_visit_date date,
  intro_seen_at timestamptz,
  phase_two_unlocked_at timestamptz,
  final_solved_at timestamptz,
  max_final_global_hint_level smallint NOT NULL DEFAULT 0 CHECK (max_final_global_hint_level BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quest_user_items (
  user_id text NOT NULL CHECK (char_length(user_id) BETWEEN 1 AND 128),
  item_code text NOT NULL REFERENCES public.quest_definitions(item_code) ON DELETE RESTRICT,
  discovered_at timestamptz,
  max_location_hint_level smallint NOT NULL DEFAULT 0 CHECK (max_location_hint_level BETWEEN 0 AND 3),
  max_final_item_hint_level smallint NOT NULL DEFAULT 0 CHECK (max_final_item_hint_level BETWEEN 0 AND 3),
  granted_no_hint_key boolean NOT NULL DEFAULT false,
  xp_awarded numeric(6,2) NOT NULL DEFAULT 0 CHECK (xp_awarded >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_code)
);

CREATE TABLE IF NOT EXISTS public.quest_key_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL CHECK (char_length(user_id) BETWEEN 1 AND 128),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 160),
  delta integer NOT NULL CHECK (delta <> 0),
  reason_code text NOT NULL CHECK (char_length(reason_code) BETWEEN 1 AND 64),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_quest_definitions_active_order
  ON public.quest_definitions (is_active, sort_order);

CREATE INDEX IF NOT EXISTS idx_quest_user_items_user_discovered
  ON public.quest_user_items (user_id, discovered_at)
  WHERE discovered_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_quest_key_events_user_created
  ON public.quest_key_events (user_id, created_at DESC);

ALTER TABLE public.quest_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quest_global_hints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quest_user_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quest_user_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quest_key_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.quest_definitions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.quest_global_hints FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.quest_user_state FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.quest_user_items FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.quest_key_events FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quest_definitions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quest_global_hints TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quest_user_state TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quest_user_items TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quest_key_events TO service_role;

CREATE OR REPLACE FUNCTION public.quest_unlock_hint(
  p_user_id text,
  p_scope text,
  p_item_code text,
  p_requested_level smallint
)
RETURNS TABLE (
  already_unlocked boolean,
  key_cost integer,
  keys_balance integer,
  hint_text jsonb,
  no_hint_available boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_state public.quest_user_state%ROWTYPE;
  v_def public.quest_definitions%ROWTYPE;
  v_item public.quest_user_items%ROWTYPE;
  v_current_level smallint := 0;
  v_cost integer := 0;
  v_text jsonb := NULL;
  v_idempotency_key text;
BEGIN
  IF coalesce(btrim(p_user_id), '') = '' THEN
    RAISE EXCEPTION 'Invalid user identity' USING ERRCODE = 'PT409';
  END IF;
  IF p_scope NOT IN ('location', 'final_item', 'final_global') THEN
    RAISE EXCEPTION 'Invalid hint scope' USING ERRCODE = 'PT409';
  END IF;
  IF p_requested_level < 1 OR p_requested_level > 3 THEN
    RAISE EXCEPTION 'Invalid hint level' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_user_state (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_state
  FROM public.quest_user_state
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF p_scope = 'final_global' THEN
    v_current_level := v_state.max_final_global_hint_level;
    SELECT gh.hint_text, gh.key_cost
      INTO v_text, v_cost
    FROM public.quest_global_hints gh
    WHERE gh.level = p_requested_level;

    IF v_text IS NULL THEN
      RETURN QUERY SELECT false, 0, v_state.keys_balance, NULL::jsonb, true;
      RETURN;
    END IF;

    IF p_requested_level <= v_current_level THEN
      RETURN QUERY SELECT true, 0, v_state.keys_balance, v_text, false;
      RETURN;
    END IF;

    IF p_requested_level > v_current_level + 1 THEN
      RAISE EXCEPTION 'Previous hint level must be unlocked first' USING ERRCODE = 'PT409';
    END IF;

    IF v_state.keys_balance < v_cost THEN
      RAISE EXCEPTION 'Insufficient quest keys' USING ERRCODE = 'PT409';
    END IF;

    v_idempotency_key := format('hint:final_global:%s', p_requested_level);
    IF v_cost > 0 THEN
      INSERT INTO public.quest_key_events (user_id, idempotency_key, delta, reason_code)
      VALUES (p_user_id, v_idempotency_key, -v_cost, 'unlock_final_global_hint');
    END IF;

    UPDATE public.quest_user_state
    SET keys_balance = v_state.keys_balance - v_cost,
        keys_spent_total = v_state.keys_spent_total + v_cost,
        max_final_global_hint_level = p_requested_level,
        updated_at = now()
    WHERE user_id = p_user_id
    RETURNING * INTO v_state;

    RETURN QUERY SELECT false, v_cost, v_state.keys_balance, v_text, false;
    RETURN;
  END IF;

  SELECT * INTO v_def
  FROM public.quest_definitions
  WHERE item_code = p_item_code AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quest item not found' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_user_items (user_id, item_code)
  VALUES (p_user_id, p_item_code)
  ON CONFLICT (user_id, item_code) DO NOTHING;

  SELECT * INTO v_item
  FROM public.quest_user_items
  WHERE user_id = p_user_id AND item_code = p_item_code
  FOR UPDATE;

  IF p_scope = 'location' THEN
    IF NOT v_def.has_location_hints THEN
      RETURN QUERY SELECT false, 0, v_state.keys_balance, NULL::jsonb, true;
      RETURN;
    END IF;
    v_current_level := v_item.max_location_hint_level;
    v_text := v_def.location_hints -> (p_requested_level::text);
    v_cost := CASE p_requested_level WHEN 1 THEN 0 WHEN 2 THEN 1 ELSE 2 END;
  ELSE
    IF v_item.discovered_at IS NULL THEN
      RAISE EXCEPTION 'Item must be discovered before unlocking final item hints' USING ERRCODE = 'PT409';
    END IF;
    v_current_level := v_item.max_final_item_hint_level;
    v_text := v_def.final_item_hints -> (p_requested_level::text);
    v_cost := CASE p_requested_level WHEN 1 THEN 0 WHEN 2 THEN 1 ELSE 2 END;
  END IF;

  IF v_text IS NULL THEN
    RETURN QUERY SELECT false, 0, v_state.keys_balance, NULL::jsonb, true;
    RETURN;
  END IF;

  IF p_requested_level <= v_current_level THEN
    RETURN QUERY SELECT true, 0, v_state.keys_balance, v_text, false;
    RETURN;
  END IF;

  IF p_requested_level > v_current_level + 1 THEN
    RAISE EXCEPTION 'Previous hint level must be unlocked first' USING ERRCODE = 'PT409';
  END IF;

  IF v_state.keys_balance < v_cost THEN
    RAISE EXCEPTION 'Insufficient quest keys' USING ERRCODE = 'PT409';
  END IF;

  IF v_cost > 0 THEN
    v_idempotency_key := format('hint:%s:%s:%s', p_scope, p_item_code, p_requested_level);
    INSERT INTO public.quest_key_events (user_id, idempotency_key, delta, reason_code)
    VALUES (p_user_id, v_idempotency_key, -v_cost, format('unlock_%s_hint', p_scope));

    UPDATE public.quest_user_state
    SET keys_balance = v_state.keys_balance - v_cost,
        keys_spent_total = v_state.keys_spent_total + v_cost,
        updated_at = now()
    WHERE user_id = p_user_id
    RETURNING * INTO v_state;
  END IF;

  IF p_scope = 'location' THEN
    UPDATE public.quest_user_items
    SET max_location_hint_level = p_requested_level,
        updated_at = now()
    WHERE user_id = p_user_id AND item_code = p_item_code;
  ELSE
    UPDATE public.quest_user_items
    SET max_final_item_hint_level = p_requested_level,
        updated_at = now()
    WHERE user_id = p_user_id AND item_code = p_item_code;
  END IF;

  RETURN QUERY SELECT false, v_cost, v_state.keys_balance, v_text, false;
END;
$$;

CREATE OR REPLACE FUNCTION public.quest_record_discovery(
  p_user_id text,
  p_item_code text
)
RETURNS TABLE (
  already_discovered boolean,
  is_first_discovery boolean,
  discovered_count integer,
  total_items integer,
  xp_awarded numeric(6,2),
  no_hint_key_granted boolean,
  keys_balance integer,
  display_label jsonb,
  discovery_text jsonb,
  location_recall jsonb,
  final_item_hint_level_1 jsonb,
  quote_text jsonb,
  quote_attribution text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_state public.quest_user_state%ROWTYPE;
  v_def public.quest_definitions%ROWTYPE;
  v_item public.quest_user_items%ROWTYPE;
  v_already_discovered boolean := false;
  v_is_first boolean := false;
  v_no_hint_bonus boolean := false;
  v_discovered_count integer := 0;
  v_total_items integer := 0;
  v_xp numeric(6,2) := 0;
BEGIN
  IF coalesce(btrim(p_user_id), '') = '' THEN
    RAISE EXCEPTION 'Invalid user identity' USING ERRCODE = 'PT409';
  END IF;

  SELECT * INTO v_def
  FROM public.quest_definitions
  WHERE item_code = p_item_code AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quest item not found' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_user_state (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_state
  FROM public.quest_user_state
  WHERE user_id = p_user_id
  FOR UPDATE;

  INSERT INTO public.quest_user_items (user_id, item_code)
  VALUES (p_user_id, p_item_code)
  ON CONFLICT (user_id, item_code) DO NOTHING;

  SELECT * INTO v_item
  FROM public.quest_user_items
  WHERE user_id = p_user_id AND item_code = p_item_code
  FOR UPDATE;

  IF v_item.discovered_at IS NOT NULL THEN
    v_already_discovered := true;
    v_xp := v_item.xp_awarded;
    v_no_hint_bonus := v_item.granted_no_hint_key;
  ELSE
    SELECT count(*)::integer INTO v_discovered_count
    FROM public.quest_user_items
    WHERE user_id = p_user_id AND discovered_at IS NOT NULL;

    v_is_first := (v_discovered_count = 0);
    v_xp := v_def.xp_reward;
    v_no_hint_bonus := (v_item.max_location_hint_level = 0);

    IF v_no_hint_bonus THEN
      INSERT INTO public.quest_key_events (user_id, idempotency_key, delta, reason_code)
      VALUES (p_user_id, format('discovery_no_hint:%s', p_item_code), 1, 'discovery_without_hint')
      ON CONFLICT (user_id, idempotency_key) DO NOTHING;

      UPDATE public.quest_user_state
      SET keys_balance = v_state.keys_balance + 1,
          keys_earned_total = v_state.keys_earned_total + 1,
          updated_at = now()
      WHERE user_id = p_user_id
      RETURNING * INTO v_state;
    END IF;

    UPDATE public.quest_user_items
    SET discovered_at = now(),
        max_final_item_hint_level = GREATEST(v_item.max_final_item_hint_level, 1),
        granted_no_hint_key = v_no_hint_bonus,
        xp_awarded = v_xp,
        updated_at = now()
    WHERE user_id = p_user_id AND item_code = p_item_code;
  END IF;

  SELECT count(*)::integer INTO v_discovered_count
  FROM public.quest_user_items
  WHERE user_id = p_user_id AND discovered_at IS NOT NULL;

  SELECT count(*)::integer INTO v_total_items
  FROM public.quest_definitions
  WHERE is_active = true;

  RETURN QUERY SELECT
    v_already_discovered,
    v_is_first,
    v_discovered_count,
    v_total_items,
    v_xp,
    v_no_hint_bonus,
    v_state.keys_balance,
    v_def.display_label,
    v_def.discovery_text,
    v_def.location_recall,
    v_def.final_item_hints -> '1',
    v_def.quote_text,
    v_def.quote_attribution;
END;
$$;

REVOKE ALL ON FUNCTION public.quest_unlock_hint(text, text, text, smallint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quest_record_discovery(text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.quest_unlock_hint(text, text, text, smallint) TO service_role;
GRANT EXECUTE ON FUNCTION public.quest_record_discovery(text, text) TO service_role;
