-- ELI-102. Install the release mechanism only. This migration carries no bank data.
CREATE TABLE catalog_maintenance_private.auxiliar_v6_release (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reverted_at timestamptz,
  summary jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE catalog_maintenance_private.auxiliar_v6_item (
  original_id uuid PRIMARY KEY REFERENCES public.questions(id),
  original_row jsonb NOT NULL,
  original_mappings jsonb NOT NULL,
  applied_id uuid REFERENCES public.questions(id),
  applied_row jsonb,
  applied_mappings jsonb,
  restored_id uuid REFERENCES public.questions(id),
  archived_row jsonb
);

CREATE TABLE catalog_maintenance_private.auxiliar_v6_version (
  question_id uuid PRIMARY KEY REFERENCES public.questions(id) DEFERRABLE INITIALLY DEFERRED,
  original_id uuid NOT NULL REFERENCES catalog_maintenance_private.auxiliar_v6_item(original_id),
  primary_id uuid NOT NULL REFERENCES public.concepts(id),
  topic_id uuid NOT NULL,
  retired boolean NOT NULL DEFAULT false,
  fenced_at timestamptz,
  redirect_id uuid REFERENCES public.questions(id),
  valid_answers jsonb,
  proof text,
  UNIQUE (original_id, question_id),
  CHECK ((valid_answers IS NULL) = (proof IS NULL))
);
CREATE UNIQUE INDEX auxiliar_v6_one_active_version
  ON catalog_maintenance_private.auxiliar_v6_version (original_id) WHERE NOT retired;

ALTER TABLE catalog_maintenance_private.auxiliar_v6_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_maintenance_private.auxiliar_v6_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_maintenance_private.auxiliar_v6_version ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_maintenance_private.auxiliar_v6_release,
  catalog_maintenance_private.auxiliar_v6_item, catalog_maintenance_private.auxiliar_v6_version
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION catalog_maintenance_private.v6_catalog_fields(q public.questions)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'stem', q.pregunta, 'options', jsonb_build_array(q.opcion_a, q.opcion_b, q.opcion_c, q.opcion_d),
    'answer', q.respuesta_correcta, 'explanation', q.explicacion, 'level', q.nivel_pedagogico,
    'source', q.referencia_fuente, 'document', q.documento_referencia,
    'page_start', q.pagina_inicio, 'page_end', q.pagina_fin, 'trap', q.tipo_trampa,
    'section', q.apartado, 'authored_concept', q.concepto
  );
$$;

CREATE FUNCTION catalog_maintenance_private.v6_mappings(p_question uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.concept_id, 'role', m.role) ORDER BY m.concept_id), '[]')
  FROM public.question_concepts m WHERE m.question_id = p_question;
$$;

CREATE FUNCTION catalog_maintenance_private.v6_exposed(p_question uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT FROM public.test_question_selection s WHERE s.question_id = p_question)
      OR EXISTS (SELECT FROM public.test_answers a WHERE a.question_id = p_question);
$$;

CREATE FUNCTION catalog_maintenance_private.v6_row_snapshot(q public.questions)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT to_jsonb(q) - 'updated_at';
$$;

-- Bind writes to the private journal and existing Auxiliar topic/curator. ELI-45's
-- existing trigger branch remains responsible for in-place content changes.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.assign_catalog_opposition()'::regprocedure);
  anchor constant text := E'  v_actor_user_id uuid; v_locked_subject_id uuid; v_locked_curator_id uuid;\nbegin\n';
  addition constant text := $body$
  IF current_user = 'postgres' AND tg_table_name = 'questions'
     AND current_setting('opoapp.auxiliar_v6.operation', true) IN ('apply', 'revert')
     AND coalesce(current_setting('opoapp.aux_hardening.operation', true), '') = '' THEN
    IF NEW.opposition_id IS DISTINCT FROM '00000000-0000-4000-8000-000000000001'::uuid
       OR NOT EXISTS (
         SELECT FROM catalog_maintenance_private.auxiliar_v6_version version
         JOIN public.topics topic ON topic.id = version.topic_id
         WHERE version.question_id = NEW.id AND version.topic_id = NEW.topic_id
           AND version.retired = NOT NEW.activa AND topic.opposition_id = NEW.opposition_id
           AND topic.subject_id = NEW.subject_id AND topic.user_id = NEW.user_id
       ) THEN
      RAISE EXCEPTION 'ELI-102 question is outside the release journal' USING ERRCODE = '42501';
    END IF;
    IF tg_op = 'UPDATE' AND (to_jsonb(NEW) - 'activa' - 'updated_at')
         IS DISTINCT FROM (to_jsonb(OLD) - 'activa' - 'updated_at') THEN
      RAISE EXCEPTION 'ELI-102 version transition can only change availability' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
$body$;
BEGIN
  IF cardinality(string_to_array(definition, anchor)) <> 2 THEN
    RAISE EXCEPTION 'ELI-102 catalog trigger contract changed';
  END IF;
  EXECUTE replace(definition, anchor, anchor || addition);
END
$migration$;

-- Use the existing guard's expression to avoid a full catalog scan per successor.
CREATE INDEX questions_normalized_statement_idx ON public.questions
  (opposition_id, lower(regexp_replace(btrim(pregunta), '\s+', ' ', 'g')));

-- Ordinary writers still encounter the existing stem guard. The release can
-- repeat a stem only within the same lineage, against an inactive row.
CREATE FUNCTION catalog_maintenance_private.v6_same_archived_stem(p_new uuid, p_existing uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM catalog_maintenance_private.auxiliar_v6_version candidate
    JOIN catalog_maintenance_private.auxiliar_v6_version predecessor USING (original_id)
    WHERE candidate.question_id = p_new AND predecessor.question_id = p_existing
      AND predecessor.retired
  );
$$;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.guard_question_stem_uniqueness()'::regprocedure);
  anchor constant text := E'      AND existing_question.id IS DISTINCT FROM NEW.id\n';
  addition constant text := $body$
      AND NOT CASE WHEN current_user = 'postgres'
        AND NEW.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid
        AND current_setting('opoapp.auxiliar_v6.operation', true) IN ('apply', 'revert')
        AND NOT existing_question.activa
        THEN catalog_maintenance_private.v6_same_archived_stem(NEW.id, existing_question.id)
        ELSE false END
$body$;
BEGIN
  IF cardinality(string_to_array(definition, anchor)) <> 2 THEN
    RAISE EXCEPTION 'ELI-102 statement guard contract changed';
  END IF;
  EXECUTE replace(definition, anchor, anchor || addition);
END
$migration$;

CREATE FUNCTION catalog_maintenance_private.v6_guard_availability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid
     AND EXISTS (
       SELECT FROM catalog_maintenance_private.auxiliar_v6_version v
       WHERE v.question_id = NEW.id AND (v.retired = NEW.activa OR
         (NOT OLD.activa AND (to_jsonb(NEW) - 'activa' - 'updated_at')
           IS DISTINCT FROM (to_jsonb(OLD) - 'activa' - 'updated_at')))
     ) THEN
    RAISE EXCEPTION 'ELI-102 version availability must match the release journal' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER questions_v6_availability AFTER UPDATE ON public.questions
  FOR EACH ROW WHEN (OLD.activa IS DISTINCT FROM NEW.activa OR NOT OLD.activa)
  EXECUTE FUNCTION catalog_maintenance_private.v6_guard_availability();

CREATE FUNCTION catalog_maintenance_private.v6_guard_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  version catalog_maintenance_private.auxiliar_v6_version%ROWTYPE;
BEGIN
  -- FOR SHARE detects a changed row even under a stale REPEATABLE READ snapshot.
  PERFORM FROM public.questions q WHERE q.id = NEW.question_id
    AND q.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid FOR SHARE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO version FROM catalog_maintenance_private.auxiliar_v6_version v
    WHERE v.question_id = NEW.question_id;
  IF FOUND AND (version.retired OR version.fenced_at > transaction_timestamp()) THEN
    -- Allow completion of a previously recorded assignment where only one of
    -- the two records existed. Both the test and the assigned learner must match.
    IF (tg_table_name = 'test_answers' AND EXISTS (
          SELECT FROM public.test_question_selection s WHERE s.test_id = NEW.test_id
            AND s.question_id = NEW.question_id AND s.user_id = NEW.user_id
        )) OR (tg_table_name = 'test_question_selection' AND EXISTS (
          SELECT FROM public.test_answers a WHERE a.test_id = NEW.test_id
            AND a.question_id = NEW.question_id AND a.user_id = NEW.user_id
        )) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'ELI-102 assignment crossed a catalog release; restart test selection'
      USING ERRCODE = '40001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER test_answers_v6_assignment BEFORE INSERT ON public.test_answers
  FOR EACH ROW EXECUTE FUNCTION catalog_maintenance_private.v6_guard_assignment();
CREATE TRIGGER test_selection_v6_assignment BEFORE INSERT ON public.test_question_selection
  FOR EACH ROW EXECUTE FUNCTION catalog_maintenance_private.v6_guard_assignment();
CREATE TRIGGER test_answers_v6_reassignment BEFORE UPDATE OF question_id, test_id, user_id ON public.test_answers
  FOR EACH ROW WHEN ((OLD.question_id, OLD.test_id, OLD.user_id) IS DISTINCT FROM
    (NEW.question_id, NEW.test_id, NEW.user_id))
  EXECUTE FUNCTION catalog_maintenance_private.v6_guard_assignment();
CREATE TRIGGER test_selection_v6_reassignment BEFORE UPDATE OF question_id, test_id, user_id ON public.test_question_selection
  FOR EACH ROW WHEN ((OLD.question_id, OLD.test_id, OLD.user_id) IS DISTINCT FROM
    (NEW.question_id, NEW.test_id, NEW.user_id))
  EXECUTE FUNCTION catalog_maintenance_private.v6_guard_assignment();

-- Only demonstrated differences between stored grading and the approved
-- adjudication in original catalog order affect pedagogical evidence.
CREATE FUNCTION catalog_maintenance_private.v6_valid_grade(
  p_valid jsonb, p_response text, p_correct boolean
)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN p_valid IS NULL OR p_response IS NULL OR p_correct IS NULL THEN true
    WHEN jsonb_array_length(p_valid) = 0 THEN false
    ELSE p_correct = (p_valid ? p_response)
  END;
$$;

CREATE FUNCTION catalog_maintenance_private.v6_review_target(p_question uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce((
    SELECT CASE WHEN NOT source.retired THEN source.question_id
                ELSE coalesce(successor.question_id,
                  CASE WHEN redirect.question_id IS NULL THEN source.redirect_id END,
                  redirect_successor.question_id)
           END
    FROM catalog_maintenance_private.auxiliar_v6_version source
    LEFT JOIN catalog_maintenance_private.auxiliar_v6_version successor
      ON successor.original_id = source.original_id AND NOT successor.retired
     AND successor.primary_id = source.primary_id
    LEFT JOIN catalog_maintenance_private.auxiliar_v6_version redirect
      ON redirect.question_id = source.redirect_id
    LEFT JOIN catalog_maintenance_private.auxiliar_v6_version redirect_successor
      ON redirect_successor.original_id = redirect.original_id AND NOT redirect_successor.retired
     AND redirect_successor.primary_id = source.primary_id
    WHERE source.question_id = p_question
  ), p_question);
$$;

-- Carry a schedule to its active version, never copy or increment historical
-- attempt counters. A new valid answer on the active question sets its schedule
-- normally. Later completion of an old open attempt follows this same route.
CREATE FUNCTION catalog_maintenance_private.v6_sync_review(
  p_question uuid, p_user uuid DEFAULT NULL
)
RETURNS void LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.question_statistics AS target
    (user_id, question_id, next_review_at, retention_level)
  SELECT source.user_id, target_q.id, source.next_review_at, source.retention_level
  FROM public.question_statistics source
  JOIN catalog_maintenance_private.auxiliar_v6_version version ON version.question_id = source.question_id
  JOIN public.questions target_q
    ON target_q.id = catalog_maintenance_private.v6_review_target(source.question_id)
   AND target_q.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid AND target_q.activa
  WHERE source.question_id = p_question AND version.retired AND source.last_answered_at IS NOT NULL
    AND (p_user IS NULL OR p_user = source.user_id)
    AND NOT EXISTS (
      SELECT FROM public.test_answers a JOIN public.tests t ON t.id = a.test_id
      WHERE a.question_id = source.question_id AND a.user_id = source.user_id
        AND (t.fecha_finalizacion = source.last_answered_at OR NOT t.completado AND p_user IS NOT NULL)
        AND NOT catalog_maintenance_private.v6_valid_grade(
          version.valid_answers, a.respuesta_usuario::text, a.correcta
        )
    )
    AND NOT EXISTS (
      SELECT FROM public.question_statistics newer
      WHERE newer.user_id = source.user_id
        AND catalog_maintenance_private.v6_review_target(newer.question_id) = target_q.id
        AND newer.last_answered_at > source.last_answered_at
    )
  ON CONFLICT (user_id, question_id) DO UPDATE
    SET next_review_at = excluded.next_review_at, retention_level = excluded.retention_level
    WHERE (target.next_review_at, target.retention_level)
      IS DISTINCT FROM (excluded.next_review_at, excluded.retention_level);
$$;

CREATE FUNCTION catalog_maintenance_private.v6_follow_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT FROM catalog_maintenance_private.auxiliar_v6_version v
             WHERE v.question_id = NEW.question_id AND v.retired) THEN
    PERFORM catalog_maintenance_private.v6_sync_review(NEW.question_id, NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER question_statistics_v6_review AFTER UPDATE OF next_review_at ON public.question_statistics
  FOR EACH ROW EXECUTE FUNCTION catalog_maintenance_private.v6_follow_review();

-- These existing read entry points keep their ACLs. Explicit viewer and scope
-- checks bound the definer queries to the same user's own active opposition.
DO $migration$
DECLARE
  v4_proc constant regprocedure := 'public.get_my_v4_concept_evidence(uuid)'::regprocedure;
  tests_proc constant regprocedure := 'public.get_my_tests_first_concept_progress()'::regprocedure;
  definition text;
  mapping_join constant text := $body$
    LEFT JOIN catalog_maintenance_private.auxiliar_v6_version version ON version.question_id = answer.question_id
$body$;
  valid_grade constant text := $body$
      AND catalog_maintenance_private.v6_valid_grade(version.valid_answers, answer.respuesta_usuario::text, answer.correcta)
$body$;
BEGIN
  definition := pg_get_functiondef(v4_proc);
  IF cardinality(string_to_array(definition, E'     AND question.activa IS TRUE\n    LEFT JOIN')) <> 2
     OR cardinality(string_to_array(definition, E'      AND answer.correcta IS NOT NULL\n')) <> 2
     OR cardinality(string_to_array(definition, $id$'questionId', answer.question_id,$id$)) <> 2 THEN
    RAISE EXCEPTION 'ELI-102 V4 evidence contract changed';
  END IF;
  definition := replace(definition, E'     AND question.activa IS TRUE\n    LEFT JOIN',
    mapping_join || E'    LEFT JOIN');
  definition := replace(definition, E'      AND answer.correcta IS NOT NULL\n',
    E'      AND answer.correcta IS NOT NULL\n      AND (question.activa OR version.question_id IS NOT NULL)\n' || valid_grade);
  definition := replace(definition, $id$'questionId', answer.question_id,$id$,
    $id$'questionId', coalesce(version.original_id, answer.question_id),$id$);
  IF cardinality(string_to_array(definition, 'WHERE viewer.user_id IS NOT NULL')) <> 2 THEN
    RAISE EXCEPTION 'ELI-102 V4 viewer contract changed';
  END IF;
  definition := replace(definition, 'WHERE viewer.user_id IS NOT NULL',
    'WHERE viewer.user_id IS NOT NULL AND EXISTS (SELECT FROM public.user_oppositions member
      WHERE member.user_id = viewer.user_id AND member.opposition_id = viewer.opposition_id)');
  EXECUTE definition;
  ALTER FUNCTION public.get_my_v4_concept_evidence(uuid) SECURITY DEFINER;
  ALTER FUNCTION public.get_my_v4_concept_evidence(uuid) SET search_path = pg_catalog, public, pg_temp;

  definition := pg_get_functiondef(tests_proc);
  IF cardinality(string_to_array(definition, 'SELECT answer.question_id, answer.test_id')) <> 2
     OR cardinality(string_to_array(definition, E'  LEFT JOIN public.test_question_selection selection\n')) <> 2
     OR cardinality(string_to_array(definition, E'statistics.question_id = answer.question_id\n), evidence AS')) <> 2 THEN
    RAISE EXCEPTION 'ELI-102 tests-first evidence contract changed';
  END IF;
  definition := replace(definition, 'SELECT answer.question_id, answer.test_id',
    'SELECT coalesce(version.original_id, answer.question_id) AS question_id, answer.test_id');
  definition := replace(definition, E'  LEFT JOIN public.test_question_selection selection\n',
    mapping_join || E'  LEFT JOIN public.test_question_selection selection\n');
  definition := replace(definition, E'statistics.question_id = answer.question_id\n), evidence AS',
    E'statistics.question_id = catalog_maintenance_private.v6_review_target(answer.question_id)\n  WHERE true\n'
    || valid_grade || E'), evidence AS');
  IF cardinality(string_to_array(definition, 'JOIN scope ON scope.opposition_id = concept.opposition_id')) <> 3 THEN
    RAISE EXCEPTION 'ELI-102 tests-first viewer contract changed';
  END IF;
  definition := replace(definition, 'JOIN scope ON scope.opposition_id = concept.opposition_id',
    'JOIN scope ON scope.opposition_id = concept.opposition_id AND EXISTS (SELECT FROM public.user_oppositions member
      WHERE member.user_id = scope.user_id AND member.opposition_id = scope.opposition_id)');
  EXECUTE definition;
  ALTER FUNCTION public.get_my_tests_first_concept_progress() SECURITY DEFINER;
  ALTER FUNCTION public.get_my_tests_first_concept_progress() SET search_path = pg_catalog, public, pg_temp;
END;
$migration$;

CREATE VIEW catalog_maintenance_private.v6_review_attempts AS
SELECT a.user_id,
       CASE WHEN version.retired THEN coalesce(successor.question_id, redirect_successor.question_id,
           CASE WHEN redirect.question_id IS NULL THEN version.redirect_id END, a.question_id)
         ELSE a.question_id END AS question_id,
       t.opposition_id, a.correcta, a.marked_doubt, a.respuesta_usuario, a.created_at, a.id, t.fecha_finalizacion
FROM public.test_answers a
JOIN public.tests t ON t.id = a.test_id AND t.user_id = a.user_id
LEFT JOIN catalog_maintenance_private.auxiliar_v6_version version ON version.question_id = a.question_id
LEFT JOIN catalog_maintenance_private.auxiliar_v6_version successor
  ON successor.original_id = version.original_id AND NOT successor.retired AND successor.primary_id = version.primary_id
LEFT JOIN catalog_maintenance_private.auxiliar_v6_version redirect ON redirect.question_id = version.redirect_id
LEFT JOIN catalog_maintenance_private.auxiliar_v6_version redirect_successor
  ON redirect_successor.original_id = redirect.original_id AND NOT redirect_successor.retired
 AND redirect_successor.primary_id = version.primary_id
WHERE a.user_id = (SELECT auth.uid())
  AND t.opposition_id = public.current_active_opposition_id()
  AND EXISTS (SELECT FROM public.user_oppositions member
    WHERE member.user_id = a.user_id AND member.opposition_id = t.opposition_id)
  AND t.completado AND t.fecha_finalizacion IS NOT NULL
  AND CASE
    WHEN version.valid_answers IS NULL OR a.respuesta_usuario IS NULL OR a.correcta IS NULL THEN true
    WHEN jsonb_array_length(version.valid_answers) = 0 THEN false
    ELSE a.correcta = (version.valid_answers ? a.respuesta_usuario::text)
  END;
REVOKE ALL ON catalog_maintenance_private.v6_review_attempts FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE VIEW public.active_failed_questions WITH (security_invoker = false) AS
WITH latest AS (
  SELECT DISTINCT ON (a.question_id) a.*
  FROM catalog_maintenance_private.v6_review_attempts a WHERE a.correcta IS NOT NULL
  ORDER BY a.question_id, a.fecha_finalizacion DESC, a.created_at DESC, a.id DESC
)
SELECT a.user_id, a.question_id, q.topic_id, q.subtopic_id, q.dificultad, a.fecha_finalizacion AS last_answered_at
FROM latest a JOIN public.questions q ON q.id = a.question_id AND q.opposition_id = a.opposition_id
WHERE q.activa AND a.correcta IS FALSE;

CREATE OR REPLACE VIEW public.active_doubt_questions WITH (security_invoker = false) AS
WITH latest AS (
  SELECT DISTINCT ON (a.question_id) a.*
  FROM catalog_maintenance_private.v6_review_attempts a WHERE a.respuesta_usuario IS NOT NULL OR a.marked_doubt IS TRUE
  ORDER BY a.question_id, a.fecha_finalizacion DESC, a.created_at DESC, a.id DESC
)
SELECT a.user_id, a.question_id, q.topic_id, q.subtopic_id, q.dificultad, a.fecha_finalizacion AS last_reviewed_at
FROM latest a JOIN public.questions q ON q.id = a.question_id AND q.opposition_id = a.opposition_id
WHERE q.activa AND a.marked_doubt IS TRUE;

CREATE FUNCTION catalog_maintenance_private.v6_coverage()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(counts) ORDER BY counts.topic, counts.concept, counts.level), '[]')
  FROM (
    SELECT q.topic_id AS topic, m.concept_id AS concept, q.nivel_pedagogico AS level, count(*) AS total
    FROM public.questions q
    LEFT JOIN public.question_concepts m ON m.question_id = q.id AND m.role = 'primary'
    WHERE q.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid AND q.activa
    GROUP BY q.topic_id, m.concept_id, q.nivel_pedagogico
  ) counts;
$$;

CREATE FUNCTION catalog_maintenance_private.v6_catalog_identity()
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT md5(string_agg(q.id::text || ':' || q.codigo || ':' || q.topic_id::text || ':' ||
    coalesce(m.concept_id::text, ''), '|' ORDER BY q.codigo COLLATE "C"))
  FROM public.questions q
  LEFT JOIN public.question_concepts m ON m.question_id = q.id AND m.role = 'primary'
  WHERE q.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid AND q.activa;
$$;

CREATE FUNCTION catalog_maintenance_private.v6_bundle_fingerprint(p_bundle jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT encode(sha256(convert_to(p_bundle::text, 'UTF8')), 'hex');
$$;

CREATE FUNCTION catalog_maintenance_private.v6_eli45_fields(p_fields jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'pregunta', p_fields->'stem', 'opcion_a', p_fields->'options'->0, 'opcion_b', p_fields->'options'->1,
    'opcion_c', p_fields->'options'->2, 'opcion_d', p_fields->'options'->3,
    'respuesta_correcta', p_fields->'answer', 'explicacion', p_fields->'explanation',
    'nivel_pedagogico', p_fields->'level', 'tipo_trampa', p_fields->'trap'
  );
$$;

CREATE FUNCTION catalog_maintenance_private.v6_insert_version(
  p_baseline jsonb, p_id uuid, p_code text, p_fields jsonb, p_mappings jsonb
)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, catalog_maintenance_private, pg_temp AS $$
DECLARE
  target public.questions;
BEGIN
  target := jsonb_populate_record(NULL::public.questions,
    p_baseline || jsonb_build_object('id', p_id, 'codigo', p_code, 'activa', true,
      'created_at', clock_timestamp(), 'updated_at', clock_timestamp())
    || v6_eli45_fields(p_fields)
    || jsonb_build_object(
      'referencia_fuente', p_fields->'source', 'documento_referencia', p_fields->'document',
      'pagina_inicio', p_fields->'page_start', 'pagina_fin', p_fields->'page_end',
      'apartado', p_fields->'section', 'concepto', p_fields->'authored_concept'
    ));
  INSERT INTO public.questions SELECT target.*;
  INSERT INTO public.question_concepts (opposition_id, topic_id, question_id, concept_id, role)
  SELECT target.opposition_id, target.topic_id, p_id, (m->>'id')::uuid, m->>'role'
  FROM jsonb_array_elements(p_mappings) m;
END;
$$;

CREATE FUNCTION catalog_maintenance_private.v6_validate_mappings(p_mappings jsonb, p_topic uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  primary_id uuid;
BEGIN
  IF jsonb_typeof(p_mappings) IS DISTINCT FROM 'array'
     OR (SELECT count(*) FROM jsonb_array_elements(p_mappings) m WHERE m->>'role' = 'primary') <> 1
     OR EXISTS (
       SELECT FROM jsonb_array_elements(p_mappings) m
       LEFT JOIN public.concepts c ON c.id = (m->>'id')::uuid AND c.topic_id = p_topic AND c.active
         AND c.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid
       WHERE c.id IS NULL OR coalesce(m->>'role', '') NOT IN ('primary', 'secondary')
     ) OR EXISTS (
       SELECT FROM jsonb_array_elements(p_mappings) m GROUP BY m->>'id' HAVING count(*) > 1
     ) THEN
    RAISE EXCEPTION 'ELI-102 invalid or cross-catalog mappings for topic %', p_topic USING ERRCODE = '23514';
  END IF;
  SELECT (m->>'id')::uuid INTO STRICT primary_id FROM jsonb_array_elements(p_mappings) m
  WHERE m->>'role' = 'primary';
  RETURN primary_id;
END;
$$;

CREATE FUNCTION catalog_maintenance_private.v6_run_eli45(p_package jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, catalog_maintenance_private, pg_temp AS $$
DECLARE
  result jsonb;
BEGIN
  p_package := p_package - 'package_fingerprint';
  result := execute_auxiliar_question_hardening(
    p_package || jsonb_build_object('package_fingerprint', md5(p_package::text)));
  PERFORM set_config('opoapp.aux_hardening.operation', '', true);
  PERFORM set_config('opoapp.aux_hardening.topic_id', '', true);
  PERFORM set_config('opoapp.aux_hardening.opposition_id', '', true);
  RETURN result;
END;
$$;

CREATE FUNCTION catalog_maintenance_private.v6_grade_counts(p_question uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(grades.bucket, grades.total), '{}')
  FROM (
    SELECT a.respuesta_usuario::text || ':' || a.correcta::text AS bucket, count(*) AS total
    FROM public.test_answers a JOIN public.tests t ON t.id = a.test_id AND t.user_id = a.user_id
    WHERE a.question_id = p_question AND a.respuesta_usuario IS NOT NULL AND a.correcta IS NOT NULL
      AND t.opposition_id = '00000000-0000-4000-8000-000000000001'::uuid AND t.completado
    GROUP BY 1
  ) grades;
$$;

CREATE FUNCTION catalog_maintenance_private.auxiliar_v6_apply(
  p_bundle jsonb, p_fingerprint text, p_publish boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, catalog_maintenance_private, pg_temp AS $$
DECLARE
  auxiliar constant uuid := '00000000-0000-4000-8000-000000000001';
  change jsonb;
  package jsonb;
  approved_edit jsonb;
  in_place_ids uuid[] := '{}';
  eli45_edits jsonb;
  original public.questions;
  target public.questions;
  change_id uuid;
  target_id uuid;
  successor_id uuid;
  redirect_id uuid;
  original_primary uuid;
  target_primary uuid;
  mappings jsonb;
  fields jsonb;
  current_coverage jsonb;
  expected_coverage jsonb;
  exposure_count integer := 0;
  pending_grade_checks jsonb := '{}';
  live_grades jsonb;
  new_versions integer := 0;
  converted integer := 0;
  retired_count integer := 0;
  result jsonb;
BEGIN
  IF current_user <> 'postgres' OR p_publish IS NULL THEN
    RAISE EXCEPTION 'ELI-102 only trusted Postgres maintenance can run this operation' USING ERRCODE = '42501';
  END IF;
  IF p_publish THEN
    -- Freeze both assignment paths before reading exposure. Fail fast rather
    -- than wait behind a test; repeat as a fresh READ COMMITTED transaction.
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'ELI-102 requires READ COMMITTED';
    END IF;
    LOCK TABLE public.test_answers, public.test_question_selection, public.question_statistics,
      public.question_concepts, public.questions, public.concepts, public.topics
      IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  END IF;
  IF EXISTS (SELECT FROM auxiliar_v6_release) THEN
    RAISE EXCEPTION 'ELI-102 V6 release already recorded' USING ERRCODE = '23505';
  END IF;
  IF p_fingerprint IS NULL OR p_fingerprint IS DISTINCT FROM v6_bundle_fingerprint(p_bundle)
     OR p_bundle->>'opposition_id' IS DISTINCT FROM auxiliar::text
     OR p_bundle->>'release' IS DISTINCT FROM 'ELI-102'
     OR jsonb_typeof(p_bundle->'changes') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_bundle->'changes') = 0
     OR jsonb_typeof(p_bundle->'eli45') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'ELI-102 wrong release, scope or bundle fingerprint' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT FROM jsonb_array_elements(p_bundle->'changes') c GROUP BY c->>'id' HAVING count(*) > 1
  ) OR EXISTS (
    SELECT FROM jsonb_array_elements(p_bundle->'changes') c WHERE c->>'successor_id' IS NOT NULL
    GROUP BY c->>'successor_id' HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'ELI-102 duplicate identity in release bundle' USING ERRCODE = '23505';
  END IF;

  current_coverage := v6_coverage();
  expected_coverage := p_bundle->'after_coverage';
  IF v6_catalog_identity() IS DISTINCT FROM p_bundle->>'before_identity'
     OR current_coverage IS DISTINCT FROM p_bundle->'before_coverage'
     OR jsonb_typeof(expected_coverage) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'ELI-102 catalog baseline drift' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    WITH before_counts AS (
      SELECT e->>'concept' AS concept, sum((e->>'total')::int) AS total
      FROM jsonb_array_elements(current_coverage) e GROUP BY 1
    ), after_counts AS (
      SELECT e->>'concept' AS concept, sum((e->>'total')::int) AS total
      FROM jsonb_array_elements(expected_coverage) e GROUP BY 1
    )
    SELECT FROM before_counts b LEFT JOIN after_counts a USING (concept)
    WHERE b.concept IS NULL OR a.total IS NULL OR (b.total >= 6 AND a.total < 6)
  ) THEN
    RAISE EXCEPTION 'ELI-102 concept capacity would regress' USING ERRCODE = '23514';
  END IF;

  -- Verify the original, approved ELI-45 packages including their fingerprints.
  FOR package IN SELECT value FROM jsonb_array_elements(p_bundle->'eli45') LOOP
    IF package->>'mode' IS DISTINCT FROM 'preflight' OR package->>'governance_ref' IS DISTINCT FROM 'ELI-102' THEN
      RAISE EXCEPTION 'ELI-102 requires the approved ELI-45 preflight packages';
    END IF;
    PERFORM execute_auxiliar_question_hardening(package);
  END LOOP;
  SELECT coalesce(jsonb_agg(edit), '[]') INTO eli45_edits
  FROM jsonb_array_elements(p_bundle->'eli45') pkg
  CROSS JOIN LATERAL jsonb_array_elements(pkg->'changes') edit;
  IF jsonb_array_length(eli45_edits) <>
     (SELECT count(*) FROM jsonb_array_elements(p_bundle->'changes') c WHERE c->>'strategy' = 'eli45') THEN
    RAISE EXCEPTION 'ELI-102 ELI-45 coverage mismatch';
  END IF;

  IF p_publish THEN
    INSERT INTO auxiliar_v6_release (fingerprint) VALUES (p_fingerprint);
    PERFORM set_config('opoapp.auxiliar_v6.operation', 'apply', true);
  END IF;
  FOR change IN SELECT value FROM jsonb_array_elements(p_bundle->'changes') ORDER BY value->>'code' LOOP
    change_id := (change->>'id')::uuid;
    successor_id := (change->>'successor_id')::uuid;
    redirect_id := (change->>'redirect_id')::uuid;
    SELECT q.* INTO STRICT original FROM public.questions q WHERE q.id = change_id;

    IF original.opposition_id <> auxiliar OR NOT original.activa
       OR original.codigo IS DISTINCT FROM change->>'code'
       OR original.topic_id IS DISTINCT FROM (change->>'topic_id')::uuid
       OR original.subtopic_id IS DISTINCT FROM (change->>'subtopic_id')::uuid
       OR v6_catalog_fields(original) IS DISTINCT FROM change->'before'
       OR v6_mappings(change_id) IS DISTINCT FROM change->'before_mappings' THEN
      RAISE EXCEPTION 'ELI-102 stale catalog fingerprint for %', original.codigo USING ERRCODE = '55000';
    END IF;
    original_primary := v6_validate_mappings(change->'before_mappings', original.topic_id);
    IF change ? 'valid_answers' AND (
      jsonb_typeof(change->'valid_answers') IS DISTINCT FROM 'array'
      OR NOT (change->'valid_answers') <@ '["A","B","C","D"]'::jsonb
      OR coalesce(btrim(change->>'proof'), '') = ''
    ) THEN
      RAISE EXCEPTION 'ELI-102 incomplete adjudication for %', original.codigo;
    END IF;
    IF change ? 'reviewed_grades' AND (
      jsonb_typeof(change->'reviewed_grades') IS DISTINCT FROM 'object'
      OR coalesce(btrim(change->>'review_reference'), '') = ''
    ) THEN
      RAISE EXCEPTION 'ELI-102 incomplete evidence disposition for %', original.codigo;
    END IF;
    IF change ? 'baseline_grades' AND NOT (change ? 'valid_answers') THEN
      live_grades := v6_grade_counts(change_id);
      IF live_grades IS DISTINCT FROM coalesce(change->'reviewed_grades', change->'baseline_grades') THEN
        IF p_publish THEN
          RAISE EXCEPTION 'ELI-102 new graded evidence needs disposition for %', original.codigo
            USING ERRCODE = '55000';
        END IF;
        pending_grade_checks := pending_grade_checks || jsonb_build_object(original.codigo, live_grades);
      END IF;
    END IF;
    IF v6_exposed(change_id) THEN exposure_count := exposure_count + 1; END IF;
    fields := change->'after';
    mappings := change->'after_mappings';
    target_id := NULL;

    CASE change->>'strategy'
      WHEN 'retire' THEN
        IF successor_id IS NOT NULL OR fields IS NOT NULL OR NOT EXISTS (
          SELECT FROM public.questions q JOIN public.question_concepts m ON m.question_id = q.id
          WHERE q.id = v6_review_target(redirect_id) AND q.id <> change_id AND q.opposition_id = auxiliar AND q.activa
            AND q.topic_id = original.topic_id AND m.role = 'primary' AND m.concept_id = original_primary
        ) THEN
          RAISE EXCEPTION 'ELI-102 duplicate retirement needs its active pedagogical equivalent';
        END IF;
        retired_count := retired_count + 1;
      WHEN 'version' THEN
        target_id := successor_id;
      WHEN 'eli45' THEN
        SELECT edit INTO STRICT approved_edit FROM jsonb_array_elements(eli45_edits) edit
          WHERE (edit->>'id')::uuid = change_id;
        IF (approved_edit - 'id' - 'codigo' - 'expected_fingerprint') IS DISTINCT FROM v6_eli45_fields(fields)
           OR (fields - ARRAY['stem','options','answer','explanation','level','trap'])
             IS DISTINCT FROM ((change->'before') - ARRAY['stem','options','answer','explanation','level','trap'])
           OR mappings IS DISTINCT FROM change->'before_mappings' THEN
          RAISE EXCEPTION 'ELI-102 ELI-45 package differs from the accepted editorial decision';
        END IF;
        IF v6_exposed(change_id) THEN
          target_id := successor_id;
          converted := converted + 1;
        ELSE
          target_id := change_id;
          in_place_ids := array_append(in_place_ids, change_id);
        END IF;
      ELSE
        RAISE EXCEPTION 'ELI-102 unsupported release strategy';
    END CASE;

    IF change->>'strategy' <> 'retire' THEN
      IF redirect_id IS NOT NULL OR successor_id IS NULL OR
         change->>'successor_code' IS DISTINCT FROM original.codigo || '-V6' OR EXISTS (
           SELECT FROM public.questions q WHERE q.id = successor_id
             OR (q.opposition_id = auxiliar AND q.codigo = change->>'successor_code')
         ) THEN
        RAISE EXCEPTION 'ELI-102 successor collision or invalid identity for %', original.codigo USING ERRCODE = '23505';
      END IF;
      target_primary := v6_validate_mappings(mappings, original.topic_id);
      IF jsonb_typeof(fields->'options') IS DISTINCT FROM 'array'
         OR jsonb_array_length(fields->'options') <> 4
         OR coalesce(fields->>'answer', '') NOT IN ('A','B','C','D')
         OR coalesce(fields->>'level', '') NOT IN ('aprendizaje','consolidacion','tribunal')
         OR coalesce(btrim(fields->>'stem'), '') = '' OR coalesce(btrim(fields->>'explanation'), '') = ''
         OR coalesce(btrim(fields->>'source'), '') = ''
         OR coalesce(btrim(fields->>'section'), '') = '' OR coalesce(btrim(fields->>'authored_concept'), '') = ''
         OR EXISTS (SELECT FROM jsonb_array_elements_text(fields->'options') o WHERE coalesce(btrim(o), '') = '') THEN
        RAISE EXCEPTION 'ELI-102 incomplete version for %', original.codigo USING ERRCODE = '23514';
      END IF;
    END IF;
    IF target_id <> change_id THEN new_versions := new_versions + 1; END IF;

    IF NOT p_publish THEN CONTINUE; END IF;
    INSERT INTO auxiliar_v6_item (original_id, original_row, original_mappings)
      VALUES (change_id, v6_row_snapshot(original), change->'before_mappings');
    INSERT INTO auxiliar_v6_version
      (question_id, original_id, primary_id, topic_id, retired, fenced_at, redirect_id, valid_answers, proof)
    VALUES (change_id, change_id, original_primary, original.topic_id, target_id IS DISTINCT FROM change_id,
      clock_timestamp(), redirect_id, change->'valid_answers', change->>'proof');

    IF target_id IS DISTINCT FROM change_id THEN
      UPDATE public.questions SET activa = false WHERE id = change_id;
      IF target_id IS NOT NULL THEN
        INSERT INTO auxiliar_v6_version (question_id, original_id, primary_id, topic_id)
          VALUES (target_id, change_id, target_primary, original.topic_id);
        PERFORM v6_insert_version(to_jsonb(original), target_id, change->>'successor_code', fields, mappings);
      END IF;
    END IF;
    IF target_id IS DISTINCT FROM change_id THEN
      SELECT q.* INTO STRICT original FROM public.questions q WHERE q.id = change_id;
      SELECT q.* INTO target FROM public.questions q WHERE q.id = target_id;
      IF target_id IS NOT NULL AND (
        v6_catalog_fields(target) IS DISTINCT FROM fields OR v6_mappings(target_id) IS DISTINCT FROM mappings
      ) THEN
        RAISE EXCEPTION 'ELI-102 successor postcondition failed for %', change_id;
      END IF;
      UPDATE auxiliar_v6_item SET applied_id = target_id,
        applied_row = CASE WHEN target_id IS NOT NULL THEN v6_row_snapshot(target) END,
        applied_mappings = mappings, archived_row = v6_row_snapshot(original)
      WHERE original_id = change_id;
    END IF;
  END LOOP;

  result := jsonb_build_object('versions', new_versions, 'converted_from_eli45', converted,
    'eli45_in_place', cardinality(in_place_ids), 'retired_duplicate', retired_count,
    'previously_exposed', exposure_count, 'new_grades_requiring_review', pending_grade_checks,
    'fingerprint', p_fingerprint);
  IF NOT p_publish THEN RETURN result || '{"mode":"preflight"}'; END IF;

  FOR package IN SELECT value FROM jsonb_array_elements(p_bundle->'eli45') LOOP
    SELECT jsonb_agg(edit ORDER BY ordinal) INTO approved_edit
    FROM jsonb_array_elements(package->'changes') WITH ORDINALITY AS e(edit, ordinal)
    WHERE (edit->>'id')::uuid = ANY(in_place_ids);
    IF approved_edit IS NOT NULL THEN
      PERFORM v6_run_eli45(package || jsonb_build_object('mode', 'execute', 'changes', approved_edit));
    END IF;
  END LOOP;
  FOR change IN SELECT value FROM jsonb_array_elements(p_bundle->'changes')
    WHERE (value->>'id')::uuid = ANY(in_place_ids) LOOP
    change_id := (change->>'id')::uuid;
    SELECT q.* INTO STRICT target FROM public.questions q WHERE q.id = change_id;
    IF v6_catalog_fields(target) IS DISTINCT FROM change->'after' THEN
      RAISE EXCEPTION 'ELI-102 in-place postcondition failed for %', change_id;
    END IF;
    UPDATE auxiliar_v6_item SET applied_id = change_id, applied_row = v6_row_snapshot(target),
      applied_mappings = change->'after_mappings' WHERE original_id = change_id;
  END LOOP;

  IF v6_coverage() IS DISTINCT FROM expected_coverage THEN
    RAISE EXCEPTION 'ELI-102 published coverage failed its approved postcondition';
  END IF;
  PERFORM v6_sync_review(v.question_id) FROM auxiliar_v6_version v WHERE v.retired;
  result := result || '{"mode":"applied"}';
  UPDATE auxiliar_v6_release SET summary = result WHERE id;
  PERFORM set_config('opoapp.auxiliar_v6.operation', '', true);
  RETURN result;
END;
$$;

CREATE FUNCTION catalog_maintenance_private.auxiliar_v6_revert(p_fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, catalog_maintenance_private, pg_temp AS $$
DECLARE
  auxiliar constant uuid := '00000000-0000-4000-8000-000000000001';
  item auxiliar_v6_item;
  original public.questions;
  applied public.questions;
  restored public.questions;
  rollback_id uuid;
  rollback_code text;
  restored_versions integer := 0;
  reverted_in_place integer := 0;
  reactivated integer := 0;
  result jsonb;
BEGIN
  IF current_user <> 'postgres' OR current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'ELI-102 reversal requires trusted Postgres READ COMMITTED' USING ERRCODE = '42501';
  END IF;
  LOCK TABLE public.test_answers, public.test_question_selection, public.question_statistics,
    public.question_concepts, public.questions, public.concepts, public.topics
    IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF NOT EXISTS (SELECT FROM auxiliar_v6_release r WHERE r.fingerprint = p_fingerprint AND r.reverted_at IS NULL) THEN
    RAISE EXCEPTION 'ELI-102 reversal requires an applied, unreverted matching release' USING ERRCODE = '55000';
  END IF;

  PERFORM set_config('opoapp.auxiliar_v6.operation', 'revert', true);
  FOR item IN SELECT * FROM auxiliar_v6_item ORDER BY original_id LOOP
    SELECT q.* INTO STRICT original FROM public.questions q WHERE q.id = item.original_id;
    SELECT q.* INTO applied FROM public.questions q WHERE q.id = item.applied_id;
    IF original.opposition_id <> auxiliar
       OR v6_mappings(original.id) IS DISTINCT FROM item.original_mappings
       OR (item.archived_row IS NOT NULL AND v6_row_snapshot(original) IS DISTINCT FROM item.archived_row)
       OR (item.applied_id IS NOT NULL AND (applied.id IS NULL OR applied.opposition_id <> auxiliar
         OR v6_row_snapshot(applied) IS DISTINCT FROM item.applied_row
         OR v6_mappings(applied.id) IS DISTINCT FROM item.applied_mappings)) THEN
      RAISE EXCEPTION 'ELI-102 reversal stopped on catalog drift at %', item.original_id USING ERRCODE = '55000';
    END IF;

    IF item.applied_id = item.original_id THEN
      IF v6_exposed(item.original_id) THEN
        rollback_id := md5('ELI-102:rollback:' || item.original_id::text)::uuid;
        rollback_code := original.codigo || '-V6-R';
        UPDATE auxiliar_v6_version SET retired = true, fenced_at = clock_timestamp() WHERE question_id = original.id;
        UPDATE public.questions SET activa = false WHERE id = original.id;
        INSERT INTO auxiliar_v6_version (question_id, original_id, primary_id, topic_id)
          SELECT rollback_id, original.id, v.primary_id, original.topic_id
          FROM auxiliar_v6_version v WHERE v.question_id = original.id;
        restored := jsonb_populate_record(NULL::public.questions, item.original_row);
        PERFORM v6_insert_version(item.original_row, rollback_id, rollback_code,
          v6_catalog_fields(restored), item.original_mappings);
        SELECT q.* INTO STRICT original FROM public.questions q WHERE q.id = rollback_id;
        IF v6_catalog_fields(original) IS DISTINCT FROM v6_catalog_fields(restored)
           OR v6_mappings(rollback_id) IS DISTINCT FROM item.original_mappings THEN
          RAISE EXCEPTION 'ELI-102 restored version failed postconditions';
        END IF;
        restored_versions := restored_versions + 1;
      ELSE
        restored := jsonb_populate_record(NULL::public.questions, item.original_row);
        PERFORM v6_run_eli45(jsonb_build_object(
          'package_id', 'auxiliar_question_hardening_v1', 'governance_ref', 'ELI-102', 'mode', 'execute',
          'opposition_id', auxiliar, 'topic_id', original.topic_id,
          'changes', jsonb_build_array(v6_eli45_fields(v6_catalog_fields(restored)) || jsonb_build_object(
            'id', original.id, 'codigo', original.codigo, 'expected_fingerprint', auxiliar_question_fingerprint(original.id)
          ))));
        UPDATE auxiliar_v6_version SET fenced_at = clock_timestamp() WHERE question_id = original.id;
        SELECT q.* INTO STRICT original FROM public.questions q WHERE q.id = item.original_id;
        IF v6_row_snapshot(original) IS DISTINCT FROM item.original_row THEN
          RAISE EXCEPTION 'ELI-102 in-place reversal failed postconditions';
        END IF;
        rollback_id := item.original_id;
        reverted_in_place := reverted_in_place + 1;
      END IF;
    ELSE
      IF applied.id IS NOT NULL THEN
        UPDATE auxiliar_v6_version SET retired = true, fenced_at = clock_timestamp() WHERE question_id = applied.id;
        UPDATE public.questions SET activa = false WHERE id = applied.id;
      END IF;
      UPDATE auxiliar_v6_version SET retired = false, fenced_at = clock_timestamp() WHERE question_id = original.id;
      UPDATE public.questions SET activa = true WHERE id = original.id;
      rollback_id := original.id;
      reactivated := reactivated + 1;
    END IF;
    UPDATE auxiliar_v6_item SET restored_id = rollback_id WHERE original_id = item.original_id;
  END LOOP;

  PERFORM v6_sync_review(v.question_id) FROM auxiliar_v6_version v WHERE v.retired;
  result := jsonb_build_object('reactivated_originals', reactivated, 'restored_as_new_version', restored_versions,
    'restored_in_place', reverted_in_place, 'fingerprint', p_fingerprint, 'mode', 'reverted');
  UPDATE auxiliar_v6_release SET reverted_at = clock_timestamp(), summary = summary || jsonb_build_object('reversal', result)
    WHERE id;
  PERFORM set_config('opoapp.auxiliar_v6.operation', '', true);
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION
  catalog_maintenance_private.v6_catalog_fields(public.questions),
  catalog_maintenance_private.v6_mappings(uuid), catalog_maintenance_private.v6_exposed(uuid),
  catalog_maintenance_private.v6_row_snapshot(public.questions), catalog_maintenance_private.v6_same_archived_stem(uuid, uuid),
  catalog_maintenance_private.v6_guard_availability(), catalog_maintenance_private.v6_guard_assignment(),
  catalog_maintenance_private.v6_valid_grade(jsonb, text, boolean), catalog_maintenance_private.v6_review_target(uuid),
  catalog_maintenance_private.v6_sync_review(uuid, uuid), catalog_maintenance_private.v6_follow_review(),
  catalog_maintenance_private.v6_coverage(), catalog_maintenance_private.v6_catalog_identity(),
  catalog_maintenance_private.v6_bundle_fingerprint(jsonb), catalog_maintenance_private.v6_eli45_fields(jsonb),
  catalog_maintenance_private.v6_insert_version(jsonb, uuid, text, jsonb, jsonb),
  catalog_maintenance_private.v6_validate_mappings(jsonb, uuid), catalog_maintenance_private.v6_run_eli45(jsonb),
  catalog_maintenance_private.v6_grade_counts(uuid),
  catalog_maintenance_private.auxiliar_v6_apply(jsonb, text, boolean), catalog_maintenance_private.auxiliar_v6_revert(text)
FROM PUBLIC, anon, authenticated, service_role;
