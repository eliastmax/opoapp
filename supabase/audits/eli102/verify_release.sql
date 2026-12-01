-- psql on the disposable full-volume fixture, with bundle.csv in cwd.
\set ON_ERROR_STOP on
\timing on
CREATE TEMP TABLE bundle (payload jsonb);
\copy bundle FROM 'bundle.csv' WITH (FORMAT csv)
SELECT catalog_maintenance_private.v6_bundle_fingerprint(payload) AS fingerprint FROM bundle \gset
CREATE TEMP TABLE before_catalog AS
SELECT q.id, q.opposition_id, to_jsonb(q) AS item
FROM public.questions q WHERE q.activa;
GRANT SELECT ON before_catalog TO authenticated;

CREATE FUNCTION pg_temp.check_v6(condition boolean, check_name text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %', check_name; END IF;
  RAISE NOTICE 'PASS: %', check_name;
END;
$$;

CREATE FUNCTION pg_temp.make_attempt(p_test uuid, p_question uuid, p_wrong boolean DEFAULT NULL,
  p_doubt boolean DEFAULT false, p_user uuid DEFAULT 'b6e10000-0000-4000-8000-000000000002')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.tests (id, user_id, tipo, numero_preguntas, opposition_id)
  SELECT p_test, p_user, 'tests_first_concepts', 1, q.opposition_id FROM public.questions q WHERE q.id = p_question;
  INSERT INTO public.test_question_selection
    (user_id, test_id, question_id, selection_order, selection_group, selection_reason, base_weight, final_weight)
  VALUES (p_user, p_test, p_question, 1, 'variedad', 'rehearsal', 1, 1);
  INSERT INTO public.test_answers (user_id, test_id, question_id, orden, respuesta_usuario, marked_doubt)
  SELECT p_user, p_test, p_question, 1,
    CASE WHEN p_wrong THEN CASE WHEN q.respuesta_correcta = 'A' THEN 'B'::public.respuesta_enum ELSE 'A' END
         WHEN NOT p_wrong THEN q.respuesta_correcta ELSE NULL END, p_doubt
  FROM public.questions q WHERE q.id = p_question;
END;
$$;

SELECT set_config('request.jwt.claim.sub', 'b6e10000-0000-4000-8000-000000000002', false);
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000001', q.id, true, true)
  FROM public.questions q WHERE q.codigo = 'SMS-T01-0003';
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000001');
UPDATE public.tests SET fecha_finalizacion = now() - interval '2 days'
WHERE id = 'b6e10000-2000-4000-8000-000000000001';
UPDATE public.question_statistics s
SET last_answered_at = t.fecha_finalizacion, next_review_at = t.fecha_finalizacion + interval '1 day'
FROM public.tests t, public.questions q
WHERE t.id = 'b6e10000-2000-4000-8000-000000000001' AND s.user_id = t.user_id
  AND s.question_id = q.id AND q.codigo = 'SMS-T01-0003';
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000002', q.id)
  FROM public.questions q WHERE q.codigo = 'SMS-T01-0072';
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000003', q.id, true)
  FROM public.questions q WHERE q.codigo = 'SMS-T10-0071';
UPDATE public.test_answers SET respuesta_usuario = 'A' WHERE test_id = 'b6e10000-2000-4000-8000-000000000003';
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000003');
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000004', q.id, true, true)
  FROM public.questions q WHERE q.codigo = 'SMS-T02-0176';
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000004');
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000005', q.id)
  FROM public.questions q WHERE q.codigo = 'SMS-T19-0162';
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000006', q.id, false)
  FROM public.questions q WHERE q.codigo = 'SMS-T24-0029';
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000006');

SELECT set_config('request.jwt.claim.sub', 'b6e10000-0000-4000-8000-000000000003', false);
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000011', q.id, true, true,
  'b6e10000-0000-4000-8000-000000000003')
FROM public.questions q WHERE q.codigo = 'CEL-REHEARSAL';
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000011');
CREATE TEMP TABLE cel_control AS
SELECT get_my_completed_test_result('b6e10000-2000-4000-8000-000000000011') AS result,
  (SELECT jsonb_agg(to_jsonb(f)) FROM public.active_failed_questions f) AS failures,
  (SELECT jsonb_agg(to_jsonb(d)) FROM public.active_doubt_questions d) AS doubts;
GRANT SELECT ON cel_control TO authenticated;
SELECT set_config('request.jwt.claim.sub', 'b6e10000-0000-4000-8000-000000000002', false);

SET ROLE authenticated;
SELECT pg_temp.check_v6(NOT has_schema_privilege('authenticated', 'catalog_maintenance_private', 'USAGE'),
  'learner has no maintenance schema access');
SELECT pg_temp.check_v6(NOT has_function_privilege('authenticated',
  (SELECT p.oid FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'catalog_maintenance_private' AND p.proname = 'auxiliar_v6_apply'), 'EXECUTE'),
  'learner cannot apply V6');
RESET ROLE;

CREATE TEMP TABLE historical_results AS
SELECT id, public.get_my_completed_test_result(id) AS result FROM public.tests WHERE completado AND user_id = auth.uid();
CREATE TEMP TABLE open_attempt AS
SELECT * FROM get_my_test_session('b6e10000-2000-4000-8000-000000000002');
CREATE TEMP TABLE historical_stats AS
SELECT to_jsonb(s) AS row FROM public.question_statistics s;
CREATE TEMP TABLE preflight AS
SELECT catalog_maintenance_private.auxiliar_v6_apply(payload, :'fingerprint') AS result FROM bundle;
TABLE preflight;
SELECT pg_temp.check_v6(
  (SELECT result @> '{"versions":830,"converted_from_eli45":1,"eli45_in_place":50,"retired_duplicate":1}' FROM preflight),
  '4 original ELI-45 packages and new open exposure');
SELECT pg_temp.check_v6((SELECT count(*) = 0 FROM catalog_maintenance_private.auxiliar_v6_release),
  'read-only preflight writes no release journal');
SELECT pg_temp.check_v6(
  (SELECT result->'new_grades_requiring_review' ? 'SMS-T24-0029' FROM preflight),
  'preflight reports a newly graded material item for targeted reconciliation');
DO $$
BEGIN
  BEGIN
    PERFORM catalog_maintenance_private.auxiliar_v6_apply(payload,
      catalog_maintenance_private.v6_bundle_fingerprint(payload), true) FROM bundle;
    RAISE EXCEPTION 'a new material grade was accepted without a disposition';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'ELI-102 new graded evidence needs disposition for SMS-T24-0029' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: new material grade fails closed until an approved disposition';
  END;
END;
$$;
-- Test-only reconciliation: the original answer is valid for the original question.
UPDATE bundle
SET payload = jsonb_set(payload, '{changes}', (
  SELECT jsonb_agg(CASE WHEN c->>'code' = 'SMS-T24-0029' THEN c || jsonb_build_object(
    'review_reference', 'Synthetic answer adjudicated against the original question',
    'reviewed_grades', catalog_maintenance_private.v6_grade_counts((c->>'id')::uuid)
  ) ELSE c END ORDER BY ordinal)
  FROM jsonb_array_elements(payload->'changes') WITH ORDINALITY AS entries(c, ordinal)
));
SELECT catalog_maintenance_private.v6_bundle_fingerprint(payload) AS fingerprint FROM bundle \gset

DO $$
DECLARE
  invalid jsonb;
BEGIN
  SELECT jsonb_set(payload, '{changes,0,before,stem}', '"stale fixture"') INTO invalid FROM bundle;
  BEGIN
    PERFORM catalog_maintenance_private.auxiliar_v6_apply(invalid,
      catalog_maintenance_private.v6_bundle_fingerprint(invalid), true);
    RAISE EXCEPTION 'stale publication unexpectedly succeeded';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    RAISE NOTICE 'PASS: stale fingerprint aborts the transaction';
  END;
  SELECT jsonb_set(payload, '{changes,0,successor_id}', to_jsonb((SELECT id FROM public.questions WHERE codigo = 'CEL-REHEARSAL')))
  INTO invalid FROM bundle;
  BEGIN
    PERFORM catalog_maintenance_private.auxiliar_v6_apply(invalid,
      catalog_maintenance_private.v6_bundle_fingerprint(invalid), true);
    RAISE EXCEPTION 'colliding publication unexpectedly succeeded';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS: collision with a different opposition aborts the transaction';
  END;
  SELECT jsonb_set(payload, '{after_coverage,0,total}', to_jsonb(999)) INTO invalid FROM bundle;
  BEGIN
    PERFORM catalog_maintenance_private.auxiliar_v6_apply(invalid,
      catalog_maintenance_private.v6_bundle_fingerprint(invalid), true);
    RAISE EXCEPTION 'coverage corruption unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ELI-102 published coverage failed its approved postcondition' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: late coverage failure rolls back questions, mappings and journal atomically';
  END;
END;
$$;
SELECT pg_temp.check_v6((SELECT count(*) = 0 FROM catalog_maintenance_private.auxiliar_v6_item)
  AND (SELECT count(*) = 4438 FROM public.questions), 'failed publications leave zero residue');

BEGIN;
SELECT catalog_maintenance_private.auxiliar_v6_apply(payload, :'fingerprint', true) FROM bundle;
COMMIT;
SELECT pg_temp.check_v6(
  (SELECT count(*) = 4436 AND count(DISTINCT topic_id) = 24 FROM public.questions
   WHERE opposition_id = '00000000-0000-4000-8000-000000000001' AND activa),
  '4,436 active Auxiliar questions across 24 topics');
SELECT pg_temp.check_v6((SELECT count(*) = 645 FROM public.concepts WHERE active), '645 active Auxiliar concepts');
SELECT pg_temp.check_v6(
  (SELECT catalog_maintenance_private.v6_coverage() = payload->'after_coverage' FROM bundle),
  'exact coverage by topic, primary knowledge and level including six-question floor');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT FROM public.questions q WHERE q.activa AND q.codigo LIKE 'SMS-%'
  GROUP BY lower(regexp_replace(btrim(q.pregunta), '\s+', ' ', 'g')) HAVING count(*) > 1),
  'no duplicate active statements');
SELECT pg_temp.check_v6((SELECT count(*) = 881 FROM catalog_maintenance_private.auxiliar_v6_item),
  '881 approved interventions journaled');
SELECT pg_temp.check_v6((SELECT count(*) = 50 FROM catalog_maintenance_private.auxiliar_v6_item WHERE applied_id = original_id),
  '50 approved ELI-45 changes applied in place');
SELECT pg_temp.check_v6((SELECT count(*) = 830 FROM catalog_maintenance_private.auxiliar_v6_item WHERE applied_id <> original_id),
  '829 planned versions plus one newly exposed ELI-45 edit');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT FROM before_catalog b JOIN public.questions q ON q.id = b.id
  WHERE b.opposition_id = '00000000-0000-4000-8000-000000000002' AND b.item IS DISTINCT FROM to_jsonb(q)),
  'Celador catalog unchanged');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT FROM historical_results saved WHERE saved.result IS DISTINCT FROM get_my_completed_test_result(saved.id)),
  'completed history and original keys preserved');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT * FROM open_attempt EXCEPT ALL
  SELECT * FROM get_my_test_session('b6e10000-2000-4000-8000-000000000002')),
  'open attempt displays the original ID, wording and options');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT row FROM historical_stats EXCEPT SELECT to_jsonb(s) FROM public.question_statistics s),
  'historical statistics retained as recorded');

SET ROLE authenticated;
SELECT pg_temp.check_v6(EXISTS (
  SELECT FROM public.active_failed_questions f JOIN public.questions q ON q.id = f.question_id
  WHERE q.codigo = 'SMS-T01-0003-V6'), 'failures route to the active same-concept successor');
SELECT pg_temp.check_v6(EXISTS (
  SELECT FROM public.active_doubt_questions f JOIN public.questions q ON q.id = f.question_id
  WHERE q.codigo = 'SMS-T02-0110'), 'doubts route to the equivalent question after duplicate retirement');
SELECT pg_temp.check_v6(EXISTS (
  SELECT FROM public.get_my_v4_concept_evidence(NULL) e CROSS JOIN LATERAL jsonb_array_elements(e.question_evidence) a
  JOIN public.questions q ON q.id = (a->>'questionId')::uuid WHERE q.codigo = 'SMS-T01-0003'),
  'V4 retains valid historical evidence');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT FROM public.get_my_v4_concept_evidence(NULL) e CROSS JOIN LATERAL jsonb_array_elements(e.question_evidence) a
  WHERE a->>'sessionId' = 'b6e10000-2000-4000-8000-000000000003'),
  'V4 excludes a demonstrated inaccurate grade while history remains');
SELECT pg_temp.check_v6(EXISTS (
  SELECT FROM public.get_my_v4_concept_evidence(NULL) e CROSS JOIN LATERAL jsonb_array_elements(e.question_evidence) a
  JOIN public.question_concepts m ON m.question_id = (a->>'questionId')::uuid AND m.concept_id = e.concept_id
  WHERE a->>'sessionId' = 'b6e10000-2000-4000-8000-000000000006'),
  'remapped predecessor evidence stays with the original knowledge');
SELECT pg_temp.check_v6(EXISTS (
  SELECT FROM public.get_retention_review_summary() r JOIN public.topics t ON t.id = r.topic_id
  WHERE t.numero = 1 AND r.due_count = 1 AND r.next_review_at <= now()),
  'retention summary preserves the overdue T01 review without counting the archived ID');
SELECT pg_temp.check_v6(EXISTS (
  SELECT FROM public.question_statistics s JOIN public.questions q ON q.id = s.question_id
  WHERE q.codigo = 'SMS-T01-0003-V6' AND s.answered_count = 0 AND s.next_review_at IS NOT NULL),
  'successor inherits a pending schedule without historical counters');
SELECT test_id AS new_test FROM public.create_tests_first_concept_test(
  ARRAY[(SELECT id FROM public.concepts WHERE code = 'SMS-T01-C01')], 10) \gset
SELECT pg_temp.check_v6(
  EXISTS (SELECT FROM public.get_my_test_session(:'new_test') s WHERE s.question_code = 'SMS-T01-0003-V6')
    AND NOT EXISTS (SELECT FROM public.get_my_test_session(:'new_test') s
      JOIN public.questions q ON q.id = s.question_id WHERE NOT q.activa),
  'actual test selector uses the successor and excludes retired variants');
SELECT pg_temp.check_v6(
  (SELECT c.correct_answer = (SELECT (item->>'respuesta_correcta')::public.respuesta_enum
    FROM before_catalog WHERE id = c.question_id)
  FROM public.confirm_test_answer('b6e10000-2000-4000-8000-000000000002',
    (SELECT a.id FROM public.test_answers a WHERE a.test_id = 'b6e10000-2000-4000-8000-000000000002'),
    (SELECT (item->>'respuesta_correcta')::public.respuesta_enum FROM before_catalog
      WHERE item->>'codigo' = 'SMS-T01-0072')) c),
  'open attempt still confirms against the original key');
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000002');
RESET ROLE;

SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000007', q.id, false)
  FROM public.questions q WHERE q.codigo = 'SMS-T02-0124';
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000007');
SELECT pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000008', q.id, false)
  FROM public.questions q WHERE q.codigo = 'SMS-T01-0003-V6';
SELECT * FROM public.complete_test('b6e10000-2000-4000-8000-000000000008');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT FROM public.active_failed_questions f JOIN public.questions q ON q.id = f.question_id
  WHERE q.codigo = 'SMS-T01-0003-V6'), 'a newer correct successor answer clears the imported failure');
SET ROLE authenticated;
SELECT pg_temp.check_v6(EXISTS (
  SELECT FROM public.get_my_tests_first_concept_progress() p JOIN public.concepts c ON c.id = p.concept_id
  WHERE c.code = 'SMS-T01-C01' AND p.distinct_test_questions = 1 AND p.distinct_completed_test_sessions = 2),
  'tests-first progress retains both sessions and counts the lineage once');
RESET ROLE;

CREATE TEMP TABLE prerevert_results AS
SELECT id, public.get_my_completed_test_result(id) AS result FROM public.tests WHERE completado AND user_id = auth.uid();
CREATE TEMP TABLE prerevert_open AS
SELECT * FROM public.get_my_test_session(:'new_test');
DO $$
BEGIN
  BEGIN
    PERFORM catalog_maintenance_private.auxiliar_v6_apply(payload,
      catalog_maintenance_private.v6_bundle_fingerprint(payload), true) FROM bundle;
    RAISE EXCEPTION 'second publication unexpectedly succeeded';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS: duplicate application is rejected';
  END;
  BEGIN
    PERFORM pg_temp.make_attempt('b6e10000-2000-4000-8000-000000000010',
      (SELECT id FROM public.questions WHERE codigo = 'SMS-T01-0003'));
    RAISE EXCEPTION 'stale assignment unexpectedly succeeded';
  EXCEPTION WHEN serialization_failure THEN
    RAISE NOTICE 'PASS: no fresh assignment can use an archived predecessor';
  END;
END;
$$;

BEGIN;
SELECT catalog_maintenance_private.auxiliar_v6_revert(:'fingerprint');
COMMIT;
SELECT pg_temp.check_v6(
  (SELECT catalog_maintenance_private.v6_coverage() = payload->'before_coverage' FROM bundle),
  'reversal restores the exact active coverage');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT FROM before_catalog b
  LEFT JOIN catalog_maintenance_private.auxiliar_v6_item j ON j.original_id = b.id
  LEFT JOIN public.questions q ON q.id = coalesce(j.restored_id, b.id)
  WHERE q.id IS NULL OR NOT q.activa OR (to_jsonb(q) - ARRAY['id','codigo','created_at','updated_at'])
    IS DISTINCT FROM (b.item - ARRAY['id','codigo','created_at','updated_at'])),
  'reversal restores all original academic content, with an identity split only where necessary');
SELECT pg_temp.check_v6(
  EXISTS (SELECT FROM public.questions WHERE codigo = 'SMS-T02-0124-V6-R' AND activa)
  AND EXISTS (SELECT FROM public.questions WHERE codigo = 'SMS-T02-0124' AND NOT activa)
  AND NOT EXISTS (SELECT FROM public.questions WHERE codigo LIKE '%-V6' AND activa),
  'reversal keeps the used V6 IDs and reactivates the correct baseline versions');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT FROM prerevert_results saved WHERE saved.result IS DISTINCT FROM get_my_completed_test_result(saved.id)),
  'completed results from both sides of publication survive reversal');
SELECT pg_temp.check_v6(NOT EXISTS (
  SELECT * FROM prerevert_open EXCEPT ALL SELECT * FROM get_my_test_session(:'new_test')),
  'an open test created under V6 survives reversal');
SELECT * FROM public.complete_test(:'new_test');
SELECT pg_temp.check_v6((SELECT completado FROM public.tests WHERE id = :'new_test'),
  'the V6 test can still complete after reversal');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b6e10000-0000-4000-8000-000000000003', false);
SELECT pg_temp.check_v6(
  NOT EXISTS (SELECT FROM public.get_my_v4_concept_evidence(NULL))
  AND NOT EXISTS (SELECT FROM public.get_my_tests_first_concept_progress())
  AND (SELECT result = get_my_completed_test_result('b6e10000-2000-4000-8000-000000000011')
    AND failures = (SELECT jsonb_agg(to_jsonb(f)) FROM public.active_failed_questions f)
    AND doubts = (SELECT jsonb_agg(to_jsonb(d)) FROM public.active_doubt_questions d)
    AND jsonb_array_length(failures) = 1 AND jsonb_array_length(doubts) = 1
    FROM cel_control),
  'Celador history, doubts and failures remain intact and see no Auxiliar progress');
RESET ROLE;
