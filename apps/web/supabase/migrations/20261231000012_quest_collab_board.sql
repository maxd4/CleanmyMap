-- PURPOSE: Store voluntary quest collaboration membership and a private, bounded aggregate leaderboard.
-- CALLER: Authenticated Next.js handlers through the server-only service client.
-- AUTHORIZATION_BOUNDARY: Clerk identity is bound by the handler; every RPC is service_role-only.
-- IDEMPOTENCY: Enrollment preserves an active membership; leaving an absent/inactive membership is a no-op.
-- ATOMICITY: Enrollment and any resulting pair match share one transaction; matching and leaving each lock rows.
-- FAILURE_BEHAVIOR: Unverified entry proof and invalid pagination raise PT409; unmatched users remain active and unpaired.
-- SEARCH_PATH: public, pg_temp on every SECURITY DEFINER function.
-- GRANTS: Tables have RLS; direct table access is not granted to PUBLIC, anon, or authenticated.

CREATE TABLE public.quest_collab_pairs (
  pair_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dissolved')),
  dissolved_at timestamptz,
  CONSTRAINT quest_collab_pairs_dissolution_state_check CHECK (
    (status = 'active' AND dissolved_at IS NULL)
    OR (status = 'dissolved' AND dissolved_at IS NOT NULL)
  )
);

CREATE TABLE public.quest_collab_members (
  user_id text PRIMARY KEY CHECK (char_length(user_id) BETWEEN 1 AND 128),
  opted_in_at timestamptz NOT NULL DEFAULT now(),
  entry_proof_verified_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  pair_id uuid REFERENCES public.quest_collab_pairs(pair_id) ON DELETE RESTRICT
);

CREATE INDEX quest_collab_members_active_unmatched_idx
  ON public.quest_collab_members (opted_in_at, user_id)
  WHERE is_active = true AND pair_id IS NULL;

CREATE INDEX quest_collab_members_pair_idx
  ON public.quest_collab_members (pair_id)
  WHERE pair_id IS NOT NULL;

ALTER TABLE public.quest_collab_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quest_collab_members ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.quest_collab_pairs FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.quest_collab_members FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.quest_collab_members TO service_role;

COMMENT ON TABLE public.quest_collab_members IS
  'Private opt-in membership; entry proof is verified from a server-recorded quest discovery before activation.';
COMMENT ON TABLE public.quest_collab_pairs IS
  'Private pair lifecycle identifiers; member identities are never stored in the pair row or exposed by the leaderboard.';

CREATE OR REPLACE FUNCTION public.quest_collab_match_next_pair()
RETURNS TABLE (matched boolean, pair_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_member_ids text[];
  v_member_count integer := 0;
  v_pair_id uuid;
  v_updated integer := 0;
BEGIN
  SELECT array_agg(candidate.user_id ORDER BY candidate.user_id), count(*)::integer
  INTO v_member_ids, v_member_count
  FROM (
    SELECT member.user_id
    FROM public.quest_collab_members AS member
    WHERE member.is_active = true
      AND member.pair_id IS NULL
    ORDER BY member.opted_in_at, member.user_id
    FOR UPDATE SKIP LOCKED
    LIMIT 2
  ) AS candidate;

  IF v_member_count <> 2
     OR v_member_ids[1] IS NULL
     OR v_member_ids[2] IS NULL
     OR v_member_ids[1] = v_member_ids[2] THEN
    RETURN QUERY SELECT false, NULL::uuid;
    RETURN;
  END IF;

  v_pair_id := gen_random_uuid();
  INSERT INTO public.quest_collab_pairs (pair_id) VALUES (v_pair_id);

  UPDATE public.quest_collab_members
  SET pair_id = v_pair_id
  WHERE user_id = ANY (v_member_ids)
    AND is_active = true
    AND pair_id IS NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated <> 2 THEN
    RAISE EXCEPTION 'Quest pair membership changed during matching' USING ERRCODE = 'PT409';
  END IF;

  RETURN QUERY SELECT true, v_pair_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.quest_collab_enroll_with_proof(p_user_id text)
RETURNS TABLE (
  is_active boolean,
  is_paired boolean,
  opted_in_at timestamptz,
  entry_proof_verified_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_member public.quest_collab_members%ROWTYPE;
BEGIN
  IF coalesce(btrim(p_user_id), '') = '' THEN
    RAISE EXCEPTION 'Invalid user identity' USING ERRCODE = 'PT409';
  END IF;

  SELECT member.*
  INTO v_member
  FROM public.quest_collab_members AS member
  WHERE member.user_id = p_user_id
  FOR UPDATE;

  IF FOUND AND v_member.is_active THEN
    PERFORM public.quest_collab_match_next_pair();
    SELECT member.*
    INTO v_member
    FROM public.quest_collab_members AS member
    WHERE member.user_id = p_user_id;
    RETURN QUERY SELECT true, v_member.pair_id IS NOT NULL, v_member.opted_in_at, v_member.entry_proof_verified_at;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.quest_user_items AS user_item
    JOIN public.quest_definitions AS definition ON definition.item_code = user_item.item_code
    WHERE user_item.user_id = p_user_id
      AND user_item.discovered_at IS NOT NULL
      AND definition.is_active = true
  ) THEN
    RAISE EXCEPTION 'Quest collaboration entry condition is not met' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.quest_collab_members AS current_member (
    user_id,
    opted_in_at,
    entry_proof_verified_at,
    is_active,
    pair_id
  )
  VALUES (p_user_id, now(), now(), true, NULL)
  ON CONFLICT (user_id) DO UPDATE
  SET opted_in_at = CASE WHEN current_member.is_active THEN current_member.opted_in_at ELSE now() END,
      entry_proof_verified_at = CASE
        WHEN current_member.is_active THEN current_member.entry_proof_verified_at
        ELSE now()
      END,
      is_active = true,
      pair_id = CASE WHEN current_member.is_active THEN current_member.pair_id ELSE NULL END
  RETURNING current_member.* INTO v_member;

  PERFORM public.quest_collab_match_next_pair();

  SELECT member.*
  INTO v_member
  FROM public.quest_collab_members AS member
  WHERE member.user_id = p_user_id;

  RETURN QUERY SELECT true, v_member.pair_id IS NOT NULL, v_member.opted_in_at, v_member.entry_proof_verified_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.quest_collab_leave(p_user_id text)
RETURNS TABLE (already_left boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_member public.quest_collab_members%ROWTYPE;
  v_pair_id uuid;
  v_updated integer;
BEGIN
  IF coalesce(btrim(p_user_id), '') = '' THEN
    RAISE EXCEPTION 'Invalid user identity' USING ERRCODE = 'PT409';
  END IF;

  LOOP
    SELECT member.*
    INTO v_member
    FROM public.quest_collab_members AS member
    WHERE member.user_id = p_user_id;

    IF NOT FOUND OR NOT v_member.is_active THEN
      RETURN QUERY SELECT true;
      RETURN;
    END IF;

    v_pair_id := v_member.pair_id;
    IF v_pair_id IS NULL THEN
      UPDATE public.quest_collab_members
      SET is_active = false
      WHERE user_id = p_user_id
        AND is_active = true
        AND pair_id IS NULL;
      GET DIAGNOSTICS v_updated = ROW_COUNT;
      IF v_updated = 1 THEN
        RETURN QUERY SELECT false;
        RETURN;
      END IF;
      -- A matcher assigned a pair while leave waited for the row; retry using its current pair.
      CONTINUE;
    END IF;

    PERFORM member.user_id
    FROM public.quest_collab_members AS member
    WHERE member.pair_id = v_pair_id
    ORDER BY member.user_id
    FOR UPDATE;

    SELECT member.*
    INTO v_member
    FROM public.quest_collab_members AS member
    WHERE member.user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND OR NOT v_member.is_active THEN
      RETURN QUERY SELECT true;
      RETURN;
    END IF;

    IF v_member.pair_id IS DISTINCT FROM v_pair_id THEN
      CONTINUE;
    END IF;

    UPDATE public.quest_collab_pairs
    SET status = 'dissolved', dissolved_at = now()
    WHERE quest_collab_pairs.pair_id = v_pair_id
      AND quest_collab_pairs.status = 'active';

    UPDATE public.quest_collab_members
    SET pair_id = NULL
    WHERE pair_id = v_pair_id
      AND user_id <> p_user_id
      AND is_active = true;

    UPDATE public.quest_collab_members
    SET is_active = false
    WHERE user_id = p_user_id;

    RETURN QUERY SELECT false;
    RETURN;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.quest_get_aggregated_leaderboard(p_limit integer, p_offset integer)
RETURNS TABLE (
  display_handle text,
  discovered_count integer,
  base_total integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
     OR p_offset IS NULL OR p_offset < 0 OR p_offset > 10000 THEN
    RAISE EXCEPTION 'Invalid quest leaderboard page' USING ERRCODE = 'PT409';
  END IF;

  RETURN QUERY
  SELECT
    btrim(profile.handle),
    count(user_item.item_code)::integer,
    base.total
  FROM public.quest_collab_members AS member
  JOIN public.profiles AS profile
    ON profile.id = member.user_id
   AND profile.leaderboard_public_opt_in = true
   AND nullif(btrim(profile.handle), '') IS NOT NULL
  CROSS JOIN (
    SELECT count(*)::integer AS total
    FROM public.quest_definitions AS active_definition
    WHERE active_definition.is_active = true
  ) AS base
  -- The numerator includes retired definitions; the current active base is intentionally not a cap.
  LEFT JOIN public.quest_user_items AS user_item
    ON user_item.user_id = member.user_id
   AND user_item.discovered_at IS NOT NULL
  WHERE member.is_active = true
  GROUP BY member.user_id, profile.handle, base.total
  ORDER BY count(user_item.item_code) DESC, lower(profile.handle), profile.handle
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

REVOKE ALL ON FUNCTION public.quest_collab_match_next_pair() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quest_collab_enroll_with_proof(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quest_collab_leave(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quest_get_aggregated_leaderboard(integer, integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.quest_collab_match_next_pair() TO service_role;
GRANT EXECUTE ON FUNCTION public.quest_collab_enroll_with_proof(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.quest_collab_leave(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.quest_get_aggregated_leaderboard(integer, integer) TO service_role;
