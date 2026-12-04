-- Review only. Do not copy into automatic migrations before approval.
BEGIN;
CREATE FUNCTION public.eli25_create_manual_practice(
  p_request_id uuid,
  p_question_ids uuid[],
  p_mode text,
  p_learning_stage text,
  p_stage_free_mode boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  learner uuid := auth.uid();
  opposition uuid := public.current_active_opposition_id();
  expected integer := cardinality(p_question_ids);
  prior public.tests%ROWTYPE;
  prior_ids uuid[];
BEGIN
  IF learner IS NULL OR opposition IS NULL OR NOT EXISTS (
    SELECT FROM public.oppositions o
    WHERE o.id = opposition AND o.published AND o.code = 'auxiliar-administrativo-sms'
  ) THEN
    RAISE EXCEPTION 'OPONEXUS_MANUAL_PRACTICE_UNAVAILABLE' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR expected IS NULL OR expected NOT BETWEEN 1 AND 200
     OR array_ndims(p_question_ids) IS DISTINCT FROM 1 OR array_lower(p_question_ids, 1) <> 1
     OR p_mode IS NULL OR p_mode NOT IN ('nuevas', 'falladas', 'dudas')
     OR (p_learning_stage IS NOT NULL AND p_learning_stage NOT IN ('aprendizaje', 'consolidacion', 'tribunal'))
     OR p_stage_free_mode IS NULL OR (SELECT count(DISTINCT id) FROM unnest(p_question_ids) AS q(id)) <> expected THEN
    RAISE EXCEPTION 'OPONEXUS_MANUAL_SELECTION_INVALID' USING ERRCODE = '22023';
  END IF;

  -- Same account lock as the quota; replay of the same request cannot charge again.
  PERFORM pg_advisory_xact_lock(25123456, hashtext(learner::text));
  SELECT t.* INTO prior FROM public.tests t WHERE t.id = p_request_id AND t.user_id = learner;
  IF FOUND THEN
    SELECT array_agg(a.question_id ORDER BY a.orden) INTO prior_ids
    FROM public.test_answers a WHERE a.test_id = prior.id AND a.user_id = learner;
    IF prior.opposition_id IS DISTINCT FROM opposition OR prior.tipo IS DISTINCT FROM p_mode
       OR prior.learning_stage IS DISTINCT FROM p_learning_stage
       OR prior.stage_free_mode IS DISTINCT FROM p_stage_free_mode
       OR prior.numero_preguntas IS DISTINCT FROM expected OR prior_ids IS DISTINCT FROM p_question_ids THEN
      RAISE EXCEPTION 'OPONEXUS_MANUAL_REQUEST_MISMATCH' USING ERRCODE = '22023';
    END IF;
    RETURN prior.id;
  END IF;

  IF EXISTS (
    SELECT FROM unnest(p_question_ids) AS chosen(id)
    WHERE NOT EXISTS (
      SELECT FROM public.questions q
      WHERE q.id = chosen.id AND q.opposition_id = opposition AND q.activa
    )
    OR (p_mode = 'nuevas' AND EXISTS (
      SELECT FROM public.test_answers a JOIN public.tests t ON t.id = a.test_id AND t.user_id = a.user_id
      WHERE a.question_id = chosen.id AND a.user_id = learner AND t.opposition_id = opposition
        AND a.correcta IS NOT NULL
    ))
    OR (p_mode = 'falladas' AND NOT EXISTS (
      SELECT FROM public.active_failed_questions f WHERE f.user_id = learner AND f.question_id = chosen.id
    ))
    OR (p_mode = 'dudas' AND NOT EXISTS (
      SELECT FROM public.active_doubt_questions f WHERE f.user_id = learner AND f.question_id = chosen.id
    ))
  ) THEN
    RAISE EXCEPTION 'OPONEXUS_MANUAL_SELECTION_INVALID' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tests(id, user_id, opposition_id, tipo, learning_stage, stage_free_mode,
                           numero_preguntas, sin_responder)
  VALUES (p_request_id, learner, opposition, p_mode, p_learning_stage, p_stage_free_mode,
          expected, expected);
  INSERT INTO public.test_answers(user_id, test_id, question_id, orden)
  SELECT learner, p_request_id, q.question_id, q.ord::integer
  FROM unnest(p_question_ids) WITH ORDINALITY AS q(question_id, ord);
  RETURN p_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.eli25_create_manual_practice(uuid, uuid[], text, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.eli25_create_manual_practice(uuid, uuid[], text, text, boolean) TO authenticated;
COMMIT;
