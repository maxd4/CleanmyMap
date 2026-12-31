BEGIN;

CREATE TABLE public.quest_dm_bonus_rewards (
  user_id text NOT NULL CHECK (char_length(btrim(user_id)) BETWEEN 1 AND 128),
  reward_code text NOT NULL CHECK (reward_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quest_dm_bonus_rewards_user_reward_key UNIQUE (user_id, reward_code)
);

ALTER TABLE public.quest_dm_bonus_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.quest_dm_bonus_rewards FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.quest_record_dm_bonus_reward(
  p_user_id text,
  p_reward_code text
)
RETURNS TABLE (already_recorded boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_inserted integer := 0;
BEGIN
  IF p_user_id IS NULL OR char_length(btrim(p_user_id)) NOT BETWEEN 1 AND 128
    OR p_reward_code IS NULL OR p_reward_code !~ '^[a-z][a-z0-9_]{1,63}$' THEN
    RAISE EXCEPTION 'Invalid quest reward record' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_dm_bonus_rewards (user_id, reward_code)
  VALUES (p_user_id, p_reward_code)
  ON CONFLICT (user_id, reward_code) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN QUERY SELECT v_inserted = 0;
END;
$function$;

REVOKE ALL ON FUNCTION public.quest_record_dm_bonus_reward(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quest_record_dm_bonus_reward(text, text)
  TO service_role;

COMMENT ON TABLE public.quest_dm_bonus_rewards IS
  'Server-only idempotency records for a separated bonus; excluded from quest item, XP, and badge projections.';

COMMIT;
