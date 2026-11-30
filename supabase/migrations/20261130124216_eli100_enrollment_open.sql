BEGIN;

ALTER TABLE public.oppositions ADD COLUMN enrollment_open boolean NOT NULL DEFAULT false;

UPDATE public.oppositions SET enrollment_open = true WHERE code = 'auxiliar-administrativo-sms';

ALTER POLICY user_oppositions_enroll_own ON public.user_oppositions
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.oppositions AS opposition
      WHERE opposition.id = user_oppositions.opposition_id
        AND opposition.published
        AND opposition.enrollment_open
    )
  );

-- Saving an existing preparation must not attempt a new admission.
DO $migration$
DECLARE
  original text;
  previous constant text := $old$  INSERT INTO public.user_oppositions (user_id, opposition_id)
  VALUES (v_user_id, p_opposition_id)
  ON CONFLICT (user_id, opposition_id) DO NOTHING;$old$;
  revised constant text := $new$  INSERT INTO public.user_oppositions (user_id, opposition_id)
  SELECT v_user_id, p_opposition_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.user_oppositions existing
    WHERE existing.user_id = v_user_id AND existing.opposition_id = p_opposition_id
  )
  ON CONFLICT (user_id, opposition_id) DO NOTHING;$new$;
BEGIN
  SELECT pg_get_functiondef(
    'public.save_preparation_profile(uuid,text,text,smallint[],integer,text,uuid,jsonb,boolean)'::regprocedure
  ) INTO original;
  IF length(original) - length(replace(original, previous, '')) <> length(previous) THEN
    RAISE EXCEPTION 'Unexpected preparation profile enrollment definition';
  END IF;
  EXECUTE replace(original, previous, revised);
END;
$migration$;

COMMIT;
