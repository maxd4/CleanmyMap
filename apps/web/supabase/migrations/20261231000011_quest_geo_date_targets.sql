ALTER TABLE public.quest_definitions
  ADD COLUMN geo_target_latitude double precision,
  ADD COLUMN geo_target_longitude double precision,
  ADD COLUMN geo_tolerance_meters double precision,
  ADD COLUMN geo_max_zoom smallint,
  ADD CONSTRAINT quest_definitions_geo_target_complete CHECK (
    (geo_target_latitude IS NULL AND geo_target_longitude IS NULL
      AND geo_tolerance_meters IS NULL AND geo_max_zoom IS NULL)
    OR
    (geo_target_latitude IS NOT NULL AND geo_target_longitude IS NOT NULL
      AND geo_tolerance_meters IS NOT NULL AND geo_max_zoom IS NOT NULL
      AND geo_target_latitude BETWEEN -90 AND 90
      AND geo_target_longitude BETWEEN -180 AND 180
      AND geo_tolerance_meters BETWEEN 0 AND 10000
      AND geo_max_zoom BETWEEN 0 AND 30)
  );

COMMENT ON COLUMN public.quest_definitions.geo_target_latitude IS
  'Secret server-side discovery target; never included in a client projection.';
COMMENT ON COLUMN public.quest_definitions.geo_target_longitude IS
  'Secret server-side discovery target; never included in a client projection.';
COMMENT ON COLUMN public.quest_definitions.geo_tolerance_meters IS
  'Server-only acceptance radius for a geographic discovery target.';
COMMENT ON COLUMN public.quest_definitions.geo_max_zoom IS
  'Server-only minimum map zoom required before checking a geographic target.';
