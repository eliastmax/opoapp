BEGIN;

CREATE SCHEMA commercial;
REVOKE ALL ON SCHEMA commercial FROM PUBLIC, anon, authenticated, service_role;

-- Only an operator can arm payments. Pausing checkout does not disable webhook
-- settlement or change already-earned entitlements.
CREATE TABLE commercial.payment_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  mode text NOT NULL DEFAULT 'disabled' CHECK (mode IN ('disabled','test','live')),
  checkout_enabled boolean NOT NULL DEFAULT false CHECK (NOT checkout_enabled OR mode <> 'disabled')
);
ALTER TABLE commercial.payment_config ENABLE ROW LEVEL SECURITY;
INSERT INTO commercial.payment_config DEFAULT VALUES;

CREATE TABLE commercial.access_grants (
  source text NOT NULL CHECK (source IN ('stripe', 'temporary')),
  reference text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > starts_at),
  revoked_at timestamptz,
  stripe_mode text CHECK (stripe_mode IN ('test','live')),
  CHECK ((source = 'stripe') = (stripe_mode IS NOT NULL)),
  PRIMARY KEY (source, reference)
);
CREATE INDEX access_grants_user_id_idx ON commercial.access_grants (user_id);

-- Independent of learning history and its reset. A new assignment counts even
-- if that question was seen before. A resumed attempt inserts nothing.
CREATE TABLE commercial.daily_assignments (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  madrid_day date NOT NULL,
  assigned integer NOT NULL CHECK (assigned BETWEEN 1 AND 15),
  PRIMARY KEY (user_id, madrid_day)
);

CREATE TABLE commercial.training_requests (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  opposition_id uuid NOT NULL,
  request jsonb NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (user_id, request_id)
);

ALTER TABLE commercial.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE commercial.daily_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE commercial.training_requests ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION commercial.madrid_day(p_now timestamptz)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT (p_now AT TIME ZONE 'Europe/Madrid')::date $$;

CREATE FUNCTION commercial.lock_user(p_user uuid)
RETURNS void LANGUAGE sql SET search_path = ''
AS $$ SELECT pg_advisory_xact_lock(hashtextextended('opotest-commercial:' || p_user::text, 0)) $$;

CREATE FUNCTION commercial.active_access(p_user uuid, p_now timestamptz)
RETURNS TABLE (source text, expires_at timestamptz)
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT grant_row.source, grant_row.expires_at
  FROM commercial.access_grants grant_row
  WHERE grant_row.user_id = p_user AND grant_row.revoked_at IS NULL
    AND grant_row.starts_at <= p_now AND grant_row.expires_at > p_now
    AND (grant_row.source = 'temporary' OR grant_row.stripe_mode =
      (SELECT config.mode FROM commercial.payment_config config))
  ORDER BY (grant_row.source = 'stripe') DESC, grant_row.expires_at DESC LIMIT 1
$$;

CREATE FUNCTION commercial.is_commercial(p_opposition uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.oppositions WHERE id = p_opposition AND code = 'auxiliar-administrativo-sms')
$$;

CREATE FUNCTION public.get_my_commercial_access()
RETURNS TABLE (plan text, expires_at timestamptz, remaining integer, resets_at timestamptz,
  commercial_opposition boolean, payment_mode text, checkout_enabled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  moment timestamptz := statement_timestamp();
  local_day date := commercial.madrid_day(moment);
  access_source text;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT config.mode, config.checkout_enabled INTO payment_mode, checkout_enabled
  FROM commercial.payment_config config;
  SELECT active.source, active.expires_at INTO access_source, expires_at
  FROM commercial.active_access(actor, moment) active;
  plan := CASE
    WHEN access_source = 'stripe' THEN 'premium'
    WHEN access_source = 'temporary' THEN 'temporary'
    WHEN EXISTS (SELECT 1 FROM commercial.access_grants grant_row
      WHERE grant_row.user_id = actor AND grant_row.source = 'stripe' AND grant_row.stripe_mode = payment_mode) THEN 'expired'
    ELSE 'free' END;
  commercial_opposition := commercial.is_commercial(public.current_active_opposition_id());
  IF access_source IS NULL THEN
    SELECT 15 - COALESCE((SELECT assigned FROM commercial.daily_assignments
      WHERE user_id = actor AND madrid_day = local_day), 0) INTO remaining;
  END IF;
  resets_at := (local_day + 1)::timestamp AT TIME ZONE 'Europe/Madrid';
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_commercial_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_commercial_access() TO authenticated;

CREATE FUNCTION commercial.charge_assignments()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  allocation record;
  moment timestamptz := statement_timestamp();
BEGIN
  FOR allocation IN
    SELECT test.user_id, count(*)::integer AS quantity, bool_or(test.tipo = 'simulacro') AS exam
    FROM inserted_answers AS answer
    JOIN public.tests AS test ON test.id = answer.test_id
    WHERE commercial.is_commercial(test.opposition_id)
    GROUP BY test.user_id ORDER BY test.user_id
  LOOP
    PERFORM commercial.lock_user(allocation.user_id);
    IF EXISTS (SELECT 1 FROM commercial.active_access(allocation.user_id, moment)) THEN CONTINUE; END IF;
    IF allocation.exam THEN RAISE EXCEPTION 'OPOTEST_PREMIUM_SIMULATION' USING ERRCODE = 'P0001'; END IF;
    IF allocation.quantity > 15 THEN RAISE EXCEPTION 'OPOTEST_DAILY_LIMIT' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO commercial.daily_assignments AS usage (user_id, madrid_day, assigned)
    VALUES (allocation.user_id, commercial.madrid_day(moment), allocation.quantity)
    ON CONFLICT (user_id, madrid_day) DO UPDATE SET assigned = usage.assigned + EXCLUDED.assigned
      WHERE usage.assigned + EXCLUDED.assigned <= 15;
    IF NOT FOUND THEN RAISE EXCEPTION 'OPOTEST_DAILY_LIMIT' USING ERRCODE = 'P0001'; END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE TRIGGER commercial_charge_assignments
  AFTER INSERT ON public.test_answers
  REFERENCING NEW TABLE AS inserted_answers
  FOR EACH STATEMENT EXECUTE FUNCTION commercial.charge_assignments();

-- Preserve the selection rules of the previous single-topic browser pool and
-- result-based review. All identifiers and history are now resolved on the server.
CREATE FUNCTION commercial.filtered_test(
  actor uuid, opposition uuid, kind text, args jsonb, quantity integer
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  topic uuid := (args->>'topic_id')::uuid;
  parent_id uuid := (args->>'test_id')::uuid;
  stage text := args->>'learning_stage';
  override_stage boolean := COALESCE((args->>'free_mode')::boolean, false);
  mode text := args->>'mode';
  subtopics uuid[];
  selected uuid[];
  new_id uuid;
  parent public.tests%ROWTYPE;
BEGIN
  IF kind = 'review' THEN
    SELECT * INTO parent FROM public.tests
    WHERE id = parent_id AND user_id = actor AND opposition_id = opposition AND completado;
    IF NOT FOUND THEN RAISE EXCEPTION 'Completed test not found' USING ERRCODE = '42501'; END IF;
    stage := parent.learning_stage;
    override_stage := parent.stage_free_mode;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.topics WHERE id = topic AND opposition_id = opposition)
      OR stage IS NULL OR stage NOT IN ('aprendizaje', 'consolidacion', 'tribunal') THEN
      RAISE EXCEPTION 'Invalid topic or stage' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(value::uuid) INTO subtopics
    FROM jsonb_array_elements_text(COALESCE(args->'subtopic_ids', '[]'::jsonb));
    IF EXISTS (SELECT 1 FROM unnest(subtopics) AS ids(id) WHERE NOT EXISTS (
      SELECT 1 FROM public.subtopics s WHERE s.id = ids.id AND s.topic_id = topic AND s.opposition_id = opposition
    )) THEN RAISE EXCEPTION 'Invalid subtopic filter' USING ERRCODE = '22023'; END IF;
    IF NOT override_stage AND EXISTS (
      SELECT 1 FROM public.get_learning_stage_progress() progress WHERE progress.topic_id = topic
        AND ((stage = 'consolidacion' AND NOT progress.consolidation_unlocked)
          OR (stage = 'tribunal' AND NOT progress.tribunal_unlocked))
    ) THEN RAISE EXCEPTION 'Learning stage is locked' USING ERRCODE = '22023'; END IF;
  END IF;

  IF mode IS NULL OR mode NOT IN ('nuevas', 'falladas', 'dudas') OR (kind = 'review' AND mode = 'nuevas') THEN
    RAISE EXCEPTION 'Invalid practice mode' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(candidate.id ORDER BY candidate.position, candidate.id) INTO selected
  FROM (
    SELECT q.id, CASE WHEN kind = 'review' THEN historic.position::double precision ELSE random() END AS position
    FROM public.questions q
    LEFT JOIN LATERAL (
      SELECT min(a.orden) AS position FROM public.test_answers a
      WHERE kind = 'review' AND a.test_id = parent_id AND a.user_id = actor AND a.question_id = q.id
        AND ((mode = 'falladas' AND a.correcta IS FALSE) OR (mode = 'dudas' AND a.marked_doubt))
    ) historic ON true
    WHERE q.opposition_id = opposition AND q.activa
      AND ((kind = 'review' AND historic.position IS NOT NULL)
        OR (kind = 'filtered' AND q.topic_id = topic AND (subtopics IS NULL OR q.subtopic_id = ANY(subtopics))
          AND COALESCE(q.nivel_pedagogico, 'aprendizaje') = stage))
      AND CASE mode
        WHEN 'nuevas' THEN NOT EXISTS (
          SELECT 1 FROM public.test_answers a WHERE a.user_id = actor AND a.question_id = q.id AND a.correcta IS NOT NULL
        )
        WHEN 'falladas' THEN EXISTS (
          SELECT 1 FROM public.active_failed_questions f WHERE f.user_id = actor AND f.question_id = q.id
        )
        WHEN 'dudas' THEN EXISTS (
          SELECT 1 FROM public.active_doubt_questions d WHERE d.user_id = actor AND d.question_id = q.id
        )
      END
    ORDER BY position, q.id LIMIT quantity
  ) candidate;
  IF selected IS NULL THEN RAISE EXCEPTION 'OPOTEST_NO_QUESTIONS' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.tests (user_id, tipo, learning_stage, stage_free_mode, numero_preguntas, sin_responder)
    VALUES (actor, mode, stage, override_stage, cardinality(selected), cardinality(selected)) RETURNING id INTO new_id;
  INSERT INTO public.test_answers (user_id, test_id, question_id, orden)
    SELECT actor, new_id, chosen.id, chosen.position::integer
    FROM unnest(selected) WITH ORDINALITY AS chosen(id, position);
  RETURN jsonb_build_object('test_id', new_id, 'selected_count', cardinality(selected));
END;
$$;

CREATE FUNCTION public.start_commercial_training(p_request_id uuid, p_kind text, p_args jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  opposition uuid;
  moment timestamptz := statement_timestamp();
  stored commercial.training_requests%ROWTYPE;
  request jsonb := jsonb_build_object('kind', p_kind, 'args', p_args);
  quantity integer := (p_args->>'question_count')::integer;
  topic_ids uuid[];
  subtopic_ids uuid[];
  remaining integer;
  result jsonb;
BEGIN
  IF actor IS NULL OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and request ID required' USING ERRCODE = '42501';
  END IF;
  PERFORM commercial.lock_user(actor);
  -- Keep the active opposition stable until the selectors and the insert triggers finish.
  PERFORM 1 FROM public.profiles WHERE id = actor FOR SHARE;
  opposition := public.current_active_opposition_id();
  IF opposition IS NULL THEN RAISE EXCEPTION 'An active opposition is required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO stored FROM commercial.training_requests WHERE user_id = actor AND request_id = p_request_id;
  IF FOUND THEN
    IF stored.request <> request OR stored.opposition_id <> opposition THEN
      RAISE EXCEPTION 'Request ID already used for a different training' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tests WHERE id = (stored.result->>'test_id')::uuid AND user_id = actor) THEN
      RAISE EXCEPTION 'OPOTEST_TRAINING_RESET' USING ERRCODE = '22023';
    END IF;
    RETURN stored.result;
  END IF;

  IF jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR p_kind IS NULL
    OR p_kind NOT IN ('concept', 'level', 'multi', 'mixed', 'simulation', 'review', 'filtered', 'v4') THEN
    RAISE EXCEPTION 'Invalid training request' USING ERRCODE = '22023';
  END IF;
  IF p_kind <> 'review' AND (quantity IS NULL OR quantity < 1 OR quantity >
      CASE p_kind WHEN 'simulation' THEN 200 WHEN 'concept' THEN 10 ELSE 100 END) THEN
    RAISE EXCEPTION 'Invalid question count' USING ERRCODE = '22023';
  END IF;

  IF commercial.is_commercial(opposition)
    AND NOT EXISTS (SELECT 1 FROM commercial.active_access(actor, moment)) THEN
    IF p_kind = 'simulation' THEN RAISE EXCEPTION 'OPOTEST_PREMIUM_SIMULATION' USING ERRCODE = 'P0001'; END IF;
    SELECT 15 - COALESCE((SELECT assigned FROM commercial.daily_assignments
      WHERE user_id = actor AND madrid_day = commercial.madrid_day(moment)), 0) INTO remaining;
    IF remaining = 0 THEN RAISE EXCEPTION 'OPOTEST_DAILY_LIMIT' USING ERRCODE = 'P0001'; END IF;
    quantity := LEAST(quantity, remaining);
  END IF;
  SELECT array_agg(value::uuid) INTO topic_ids
    FROM jsonb_array_elements_text(COALESCE(p_args->'topic_ids', '[]'::jsonb));
  SELECT array_agg(value::uuid) INTO subtopic_ids
    FROM jsonb_array_elements_text(COALESCE(p_args->'subtopic_ids', '[]'::jsonb));

  IF p_kind = 'v4' AND remaining = 1 AND p_args->>'mode' = 'verify' AND EXISTS (
    SELECT 1 FROM public.concepts c WHERE c.id = (p_args->>'concept_id')::uuid AND c.opposition_id = opposition
      AND c.source_capacity_status IS DISTINCT FROM 'source_limited'
  ) THEN
    RAISE EXCEPTION 'OPOTEST_DAILY_LIMIT' USING ERRCODE = 'P0001';
  END IF;
  IF p_kind IN ('mixed', 'multi') AND remaining IS NOT NULL AND
    quantity < cardinality(ARRAY(SELECT DISTINCT unnest(topic_ids))) THEN
    RAISE EXCEPTION 'OPOTEST_DAILY_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  CASE p_kind
    WHEN 'concept' THEN
      SELECT to_jsonb(t) INTO result FROM public.create_tests_first_concept_test(
        ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_args->'concept_ids')), quantity) t;
    WHEN 'simulation' THEN
      SELECT to_jsonb(t) INTO result FROM public.create_exam_simulation(quantity, (p_args->>'duration_minutes')::integer) t
        WHERE (p_args->>'duration_minutes') IS NOT NULL;
    WHEN 'v4' THEN
      SELECT to_jsonb(t) INTO result FROM public.create_v4_concept_check(
        (p_args->>'concept_id')::uuid, quantity, p_args->>'mode') t;
    WHEN 'level' THEN
      SELECT to_jsonb(t) INTO result FROM public.create_level_test(
        (p_args->>'topic_id')::uuid, p_args->>'learning_stage', quantity,
        COALESCE((p_args->>'free_mode')::boolean, false), subtopic_ids) t;
    WHEN 'multi' THEN
      SELECT to_jsonb(t) INTO result FROM public.create_multi_topic_test(
        topic_ids, p_args->>'learning_stage', p_args->>'mode', quantity,
        COALESCE((p_args->>'free_mode')::boolean, false)) t;
    WHEN 'mixed' THEN
      SELECT to_jsonb(t) INTO result FROM public.create_mixed_stage_test(
        topic_ids, p_args->>'mode', quantity, subtopic_ids) t;
    ELSE result := commercial.filtered_test(actor, opposition, p_kind, p_args, quantity);
  END CASE;
  IF result->>'test_id' IS NULL OR COALESCE((result->>'selected_count')::integer, 0) < 1 THEN
    RAISE EXCEPTION 'OPOTEST_NO_QUESTIONS' USING ERRCODE = '22023';
  END IF;
  INSERT INTO commercial.training_requests VALUES (actor, p_request_id, opposition, request, result);
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.start_commercial_training(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_commercial_training(uuid, text, jsonb) TO authenticated;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.tests FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.test_answers FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.test_question_selection FROM PUBLIC, anon, authenticated;
GRANT UPDATE (respuesta_usuario, marked_doubt) ON public.test_answers TO authenticated;
-- Production grants anon SELECT on the whole table. Column REVOKE alone does
-- not remove an inherited blanket table grant. Retain signed-in metadata ACLs.
REVOKE ALL PRIVILEGES ON public.questions FROM PUBLIC, anon;
REVOKE SELECT ON public.questions FROM authenticated;
REVOKE SELECT (pregunta, opcion_a, opcion_b, opcion_c, opcion_d, respuesta_correcta, explicacion)
  ON public.questions FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, user_id, codigo, subject_id, topic_id, subtopic_id, dificultad,
  concepto, objetivo_aprendizaje, referencia_fuente, activa, created_at, apartado,
  perspectiva, nivel_pedagogico, dificultad_conceptual, dificultad_examen, tipo_trampa,
  documento_referencia, pagina_inicio, pagina_fin, frecuencia_historica, opposition_id
) ON public.questions TO authenticated;
-- The session RPC already checks the signed-in owner and active opposition.
ALTER FUNCTION public.get_my_test_session(uuid) SECURITY DEFINER;
ALTER FUNCTION public.get_my_test_session(uuid) SET search_path = pg_catalog, pg_temp;
-- Catalog assignment/authorization runs first. The uniqueness trigger needs
-- the protected statement columns when an authorized editor writes a question.
ALTER FUNCTION public.guard_question_stem_uniqueness() SECURITY DEFINER;
REVOKE EXECUTE ON FUNCTION public.guard_question_stem_uniqueness() FROM PUBLIC, anon, authenticated;
-- Reset and new training serialize for the same user. The counters are independent.
CREATE OR REPLACE FUNCTION public.reset_learning_progress()
RETURNS TABLE(deleted_tests integer, deleted_statistics integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  PERFORM commercial.lock_user(actor);
  DELETE FROM public.question_statistics WHERE user_id = actor;
  GET DIAGNOSTICS deleted_statistics = ROW_COUNT;
  DELETE FROM public.tests WHERE user_id = actor;
  GET DIAGNOSTICS deleted_tests = ROW_COUNT;
  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.create_exam_simulation(integer, integer),
  public.create_level_test(uuid, text, integer, boolean, uuid[], public.dificultad_enum[]),
  public.create_mixed_stage_test(uuid[], text, integer, uuid[]),
  public.create_multi_topic_test(uuid[], text, text, integer, boolean),
  public.create_recommended_test(integer),
  public.create_smart_test(uuid, uuid[], public.dificultad_enum[], integer),
  public.create_tests_first_concept_test(uuid[], integer),
  public.create_v4_concept_check(uuid, integer, text),
  private.create_v4_concept_check_standard(uuid, integer, text),
  private.create_v4_concept_check(uuid, integer, text),
  private.create_v4_source_limited_concept_check(uuid, integer, text)
FROM PUBLIC, anon, authenticated;

-- Keep the evidence calculation. Only the full evidence projection is private.
ALTER FUNCTION public.get_my_tests_first_concept_progress() SET SCHEMA commercial;
REVOKE EXECUTE ON FUNCTION commercial.get_my_tests_first_concept_progress() FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.get_my_tests_first_concept_progress()
RETURNS TABLE (
  concept_id uuid, concept_title text, topic_id uuid, topic_number integer,
  topic_name text, learner_state text, evidence_reason text,
  distinct_test_questions integer, distinct_completed_test_sessions integer,
  safe_accuracy numeric, attention_required boolean, doubt_answers integer,
  next_review_on timestamptz, active_primary_question_count integer, priority_rank integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH access AS (SELECT NOT commercial.is_commercial(public.current_active_opposition_id())
    OR EXISTS (SELECT 1 FROM commercial.active_access(auth.uid(), statement_timestamp())) AS extended)
  SELECT progress.concept_id, progress.concept_title, progress.topic_id, progress.topic_number,
    progress.topic_name, progress.learner_state, progress.evidence_reason, progress.distinct_test_questions,
    CASE WHEN access.extended THEN progress.distinct_completed_test_sessions END,
    CASE WHEN access.extended THEN progress.safe_accuracy END, progress.attention_required,
    CASE WHEN access.extended THEN progress.doubt_answers END,
    CASE WHEN access.extended THEN progress.next_review_on END,
    progress.active_primary_question_count,
    (dense_rank() OVER (ORDER BY (progress.learner_state = 'needs_reinforcement') DESC,
      progress.doubt_answers DESC, progress.safe_accuracy ASC NULLS LAST))::integer
  FROM commercial.get_my_tests_first_concept_progress() progress CROSS JOIN access
  WHERE auth.uid() IS NOT NULL
  ORDER BY progress.topic_number, progress.concept_title
$$;
REVOKE ALL ON FUNCTION public.get_my_tests_first_concept_progress() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_tests_first_concept_progress() TO authenticated, service_role;

COMMIT;
