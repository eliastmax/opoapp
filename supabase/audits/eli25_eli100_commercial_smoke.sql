-- Run only on an isolated, disposable database with the commercial migrations.
BEGIN;

DO $permissions$
BEGIN
  IF has_table_privilege('anon', 'public.questions', 'select')
    OR has_column_privilege('anon', 'public.questions', 'pregunta', 'select')
    OR has_column_privilege('authenticated', 'public.questions', 'pregunta', 'select')
    OR has_column_privilege('authenticated', 'public.questions', 'respuesta_correcta', 'select')
    OR NOT has_column_privilege('authenticated', 'public.questions', 'id', 'select')
    OR has_table_privilege('anon', 'public.test_answers', 'update')
    OR has_table_privilege('authenticated', 'public.test_answers', 'update')
    OR NOT has_column_privilege('authenticated', 'public.test_answers', 'respuesta_usuario', 'update')
    OR has_schema_privilege('authenticated', 'commercial', 'usage')
    OR has_table_privilege('authenticated', 'commercial.payment_config', 'update')
    OR has_function_privilege('authenticated', 'private.create_v4_concept_check(uuid,integer,text)', 'execute')
  THEN RAISE EXCEPTION 'Unexpected ACL on commercial entry points'; END IF;
END
$permissions$;

INSERT INTO auth.users(id, email) VALUES
  ('10000000-0000-4000-8000-000000000001', 'curator@example.test'),
  ('10000000-0000-4000-8000-000000000002', 'free@example.test'),
  ('10000000-0000-4000-8000-000000000003', 'legacy@example.test'),
  ('10000000-0000-4000-8000-000000000004', 'premium@example.test');

INSERT INTO public.user_oppositions(user_id, opposition_id) VALUES
  ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001');

INSERT INTO public.opposition_admins(user_id, opposition_id)
SELECT user_id, opposition_id FROM public.user_oppositions WHERE user_id = '10000000-0000-4000-8000-000000000001';

SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
DO $fixtures$
DECLARE
  aux constant uuid := '00000000-0000-4000-8000-000000000001';
  cel constant uuid := '00000000-0000-4000-8000-000000000002';
  subject uuid;
  topic uuid;
  unit uuid;
  concept uuid;
  opposition uuid;
  i integer;
BEGIN
  FOREACH opposition IN ARRAY ARRAY[aux,cel] LOOP
    PERFORM public.set_active_opposition(opposition);
    FOR i IN 1..2 LOOP
      INSERT INTO public.subjects (user_id,nombre) VALUES (auth.uid(),'QA bloque ' || i || ' ' || opposition) RETURNING id INTO subject;
      INSERT INTO public.topics (user_id,subject_id,numero,nombre) VALUES (auth.uid(),subject,i,'QA tema ' || i || ' ' || opposition) RETURNING id INTO topic;
      INSERT INTO public.study_units(opposition_id,topic_id,code,title)
        VALUES (opposition,topic,'qa-unit-' || i,'Unidad QA') RETURNING id INTO unit;
      INSERT INTO public.concepts(opposition_id,topic_id,study_unit_id,code,title)
        VALUES (opposition,topic,unit,'qa-concept-' || i,'Concepto QA ' || i) RETURNING id INTO concept;
      WITH inserted AS (
        INSERT INTO public.questions (user_id,codigo,subject_id,topic_id,dificultad,nivel_pedagogico,pregunta,
          opcion_a,opcion_b,opcion_c,opcion_d,respuesta_correcta,explicacion,activa)
        SELECT auth.uid(),'QA-' || opposition || '-' || i || '-' || n,subject,topic,'facil',
          CASE WHEN n <= 25 THEN 'aprendizaje' WHEN n <= 30 THEN 'consolidacion' ELSE 'tribunal' END,
          'Enunciado QA ' || i || ' ' || n,'A','B','C','D','A','Explicación QA',true
        FROM generate_series(1,35) AS n RETURNING id
      )
      INSERT INTO public.question_concepts (opposition_id,topic_id,question_id,concept_id)
      SELECT opposition,topic,id,concept FROM inserted;
    END LOOP;
  END LOOP;
  PERFORM public.set_active_opposition(aux);
END
$fixtures$;

SET LOCAL ROLE authenticated;
-- Existing editor uses the direct UPDATE path with the protected stem.
UPDATE public.questions SET pregunta = 'Enunciado QA editado' WHERE codigo = 'QA-00000000-0000-4000-8000-000000000001-1-1'
  AND opposition_id = '00000000-0000-4000-8000-000000000001';

SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
DO $free$
DECLARE
  aux constant uuid := '00000000-0000-4000-8000-000000000001';
  cel constant uuid := '00000000-0000-4000-8000-000000000002';
  concept uuid;
  topic uuid;
  first_result jsonb;
  second_result jsonb;
  test uuid;
  answer uuid;
  request uuid := gen_random_uuid();
  args jsonb;
BEGIN
  INSERT INTO public.user_oppositions(user_id,opposition_id) VALUES (auth.uid(),aux);
  BEGIN
    INSERT INTO public.user_oppositions(user_id,opposition_id) VALUES (auth.uid(),cel);
    RAISE EXCEPTION 'A new Celador enrollment was allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.save_preparation_profile(cel,NULL,NULL,'{}'::smallint[],NULL,'opposition',NULL,'{}',false);
    RAISE EXCEPTION 'The preparation RPC allowed a new Celador enrollment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM public.set_active_opposition(aux);
  SELECT p.concept_id,p.topic_id INTO STRICT concept,topic FROM public.get_my_tests_first_concept_progress() p
    WHERE p.concept_title = 'Concepto QA 1' AND p.distinct_completed_test_sessions IS NULL;
  IF (SELECT plan FROM public.get_my_commercial_access()) <> 'free' THEN RAISE EXCEPTION 'Expected Free'; END IF;

  BEGIN
    PERFORM public.start_commercial_training(gen_random_uuid(),'simulation','{"question_count":50,"duration_minutes":60}');
    RAISE EXCEPTION 'Free simulation allowed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'OPOTEST_PREMIUM_SIMULATION' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM pregunta FROM public.questions LIMIT 1;
    RAISE EXCEPTION 'Bulk stem access allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.tests(user_id,tipo,numero_preguntas,sin_responder) VALUES(auth.uid(),'simulacro',30,30);
    RAISE EXCEPTION 'Direct test insertion allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.create_tests_first_concept_test(ARRAY[concept],3);
    RAISE EXCEPTION 'Legacy creator still callable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.apply_premium_stripe_event('test','evt_direct',gen_random_uuid(),auth.uid(),'paid');
    RAISE EXCEPTION 'Self-activation allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  args := jsonb_build_object('concept_ids',ARRAY[concept],'question_count',10);
  first_result := public.start_commercial_training(request,'concept',args);
  test := (first_result->>'test_id')::uuid;
  IF first_result <> public.start_commercial_training(request,'concept',args)
    OR (SELECT remaining FROM public.get_my_commercial_access()) <> 5
    OR (SELECT count(*) FROM public.get_my_test_session(test)) <> 10 THEN
    RAISE EXCEPTION 'Retry, session or allowance is inconsistent';
  END IF;
  BEGIN
    PERFORM public.start_commercial_training(request,'concept',args || '{"question_count":3}');
    RAISE EXCEPTION 'A request ID accepted a new payload';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    UPDATE public.tests SET numero_preguntas = 99 WHERE id = test;
    RAISE EXCEPTION 'Direct attempt mutation allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.test_answers(user_id,test_id,question_id,orden)
      SELECT auth.uid(),test,id,99 FROM public.questions WHERE topic_id = topic LIMIT 1;
    RAISE EXCEPTION 'Direct assignment allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  SELECT s.answer_id INTO answer FROM public.get_my_test_session(test) s ORDER BY s.answer_order LIMIT 1;
  UPDATE public.test_answers SET respuesta_usuario = 'B' WHERE id = answer;
  PERFORM public.confirm_test_answer(test,answer,'B');
  PERFORM public.complete_test(test);
  IF (SELECT remaining FROM public.get_my_commercial_access()) <> 5
    OR public.get_my_completed_test_result(test) IS NULL THEN RAISE EXCEPTION 'Completion/correction changed allowance'; END IF;

  second_result := public.start_commercial_training(gen_random_uuid(),'review',jsonb_build_object('test_id',test,'mode','falladas'));
  IF (second_result->>'selected_count')::integer <> 1 THEN RAISE EXCEPTION 'Wrong-answer review was not assigned'; END IF;
  second_result := public.start_commercial_training(gen_random_uuid(),'filtered',
    jsonb_build_object('topic_id',topic,'learning_stage','tribunal','mode','nuevas','question_count',12,'free_mode',true));
  IF (second_result->>'selected_count')::integer <> 4 THEN RAISE EXCEPTION 'Free limit was not capped to the remainder'; END IF;
  BEGIN
    PERFORM public.start_commercial_training(gen_random_uuid(),'concept',args);
    RAISE EXCEPTION 'Free cap not enforced';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'OPOTEST_DAILY_LIMIT' THEN RAISE; END IF;
  END;

  PERFORM set_config('qa.other_test',test::text,true);
  PERFORM public.reset_learning_progress();
  IF (SELECT remaining FROM public.get_my_commercial_access()) <> 0 THEN RAISE EXCEPTION 'Reset refunded quota'; END IF;
END
$free$;

-- Simulate the end of the PostgREST transaction for the pre-existing selector.
RESET ROLE;
DROP TABLE pg_temp.eli98_selection;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
DO $legacy$
DECLARE
  aux constant uuid := '00000000-0000-4000-8000-000000000001';
  cel constant uuid := '00000000-0000-4000-8000-000000000002';
  concept uuid;
BEGIN
  PERFORM public.set_active_opposition(cel);
  INSERT INTO public.user_oppositions (user_id,opposition_id) VALUES (auth.uid(),aux);
  PERFORM public.set_active_opposition(aux);
  PERFORM public.save_preparation_profile(cel,NULL,NULL,'{}'::smallint[],NULL,'opposition',NULL,'{}',false);
  IF public.current_active_opposition_id() <> cel THEN RAISE EXCEPTION 'Legacy Celador activation lost'; END IF;
  SELECT p.concept_id INTO STRICT concept FROM public.get_my_tests_first_concept_progress() p
    WHERE p.concept_title = 'Concepto QA 1';
  PERFORM public.start_commercial_training(gen_random_uuid(),'concept',
    jsonb_build_object('concept_ids',ARRAY[concept],'question_count',3));
  IF (SELECT commercial_opposition OR remaining <> 15 FROM public.get_my_commercial_access()) THEN
    RAISE EXCEPTION 'Legacy Celador charged the Auxiliar allowance';
  END IF;
END
$legacy$;

RESET ROLE;
-- Reversal uses the admission flag and leaves enrollments/published content intact.
UPDATE public.oppositions SET enrollment_open = true WHERE code = 'celador-sms';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
INSERT INTO public.user_oppositions (user_id,opposition_id) VALUES (auth.uid(),'00000000-0000-4000-8000-000000000002');
RESET ROLE;
UPDATE public.oppositions SET enrollment_open = false WHERE code = 'celador-sms';

DO $payments$
DECLARE
  buyer constant uuid := '10000000-0000-4000-8000-000000000004';
  order_id uuid;
  original_expiry timestamptz;
BEGIN
  IF commercial.madrid_day('2026-07-01 21:59:59Z') <> date '2026-07-01'
    OR commercial.madrid_day('2026-07-01 22:00:00Z') <> date '2026-07-02'
    OR commercial.madrid_day('2026-11-01 22:59:59Z') <> date '2026-11-01'
    OR commercial.madrid_day('2026-11-01 23:00:00Z') <> date '2026-11-02' THEN
    RAISE EXCEPTION 'Madrid day boundary failed';
  END IF;
  INSERT INTO commercial.access_grants(source,reference,user_id,starts_at,expires_at,revoked_at) VALUES ('temporary','qa-grant',buyer,now()-interval '1 hour',now()+interval '1 hour',NULL);
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
  IF (SELECT plan FROM public.get_my_commercial_access()) <> 'temporary' THEN RAISE EXCEPTION 'Temporary access missing'; END IF;
  BEGIN
    PERFORM public.prepare_premium_checkout('test',buyer);
    RAISE EXCEPTION 'Checkout should be disabled by default';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE commercial.payment_config SET mode = 'test', checkout_enabled = true;
  SELECT p.order_id INTO order_id FROM public.prepare_premium_checkout('test',buyer) p;
  IF order_id <> (SELECT p.order_id FROM public.prepare_premium_checkout('test',buyer) p) THEN RAISE EXCEPTION 'Checkout reused incorrectly'; END IF;
  PERFORM public.bind_premium_checkout('test',buyer,order_id,'cs_test_failed');
  PERFORM public.apply_premium_stripe_event('test','evt_failed',order_id,buyer,'failed','cs_test_failed');
  IF public.get_my_checkout_status(order_id) <> 'failed' THEN RAISE EXCEPTION 'Failed state missing'; END IF;
  SELECT p.order_id INTO order_id FROM public.prepare_premium_checkout('test',buyer) p;
  BEGIN
    PERFORM public.bind_premium_checkout('test',buyer,order_id,'cs_live_fixture');
    RAISE EXCEPTION 'A live session was accepted for a test order';
  EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM <> 'Checkout mode mismatch' THEN RAISE; END IF;
  END;
  PERFORM public.bind_premium_checkout('test',buyer,order_id,'cs_test_paid');
  IF public.get_my_checkout_status(order_id) <> 'pending' THEN RAISE EXCEPTION 'New checkout not pending'; END IF;
  UPDATE commercial.payment_config SET checkout_enabled = false;
  BEGIN
    PERFORM public.apply_premium_stripe_event('live','evt_cross_mode',order_id,buyer,'paid','cs_live_fixture','pi_test_paid');
    RAISE EXCEPTION 'Cross-mode event was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM public.apply_premium_stripe_event('test','evt_paid',order_id,buyer,'paid','cs_test_paid','pi_test_paid');
  UPDATE commercial.payment_config SET mode = 'live';
  IF public.get_my_checkout_status(order_id) IS NOT NULL OR (SELECT plan FROM public.get_my_commercial_access()) = 'premium'
    THEN RAISE EXCEPTION 'A test payment carried into live'; END IF;
  UPDATE commercial.payment_config SET mode = 'test';

  original_expiry := (SELECT expires_at FROM public.get_my_commercial_access());
  PERFORM public.apply_premium_stripe_event('test','evt_paid',order_id,buyer,'paid','cs_test_paid','pi_test_paid');
  PERFORM public.apply_premium_stripe_event('test','evt_late_failed',order_id,buyer,'failed','cs_test_paid');
  IF public.get_my_checkout_status(order_id) <> 'paid'
    OR original_expiry <> (SELECT expires_at FROM public.get_my_commercial_access())
    OR original_expiry < now()+interval '90 days' THEN RAISE EXCEPTION 'Paid receipt/idempotency failed'; END IF;
  PERFORM public.apply_premium_stripe_event('test','evt_dispute',order_id,buyer,'dispute_open',NULL,'pi_test_paid','dp_test');
  IF public.get_my_checkout_status(order_id) <> 'disputed' THEN RAISE EXCEPTION 'Dispute not applied'; END IF;
  PERFORM public.apply_premium_stripe_event('test','evt_won',order_id,buyer,'dispute_won',NULL,'pi_test_paid','dp_test');
  IF original_expiry <> (SELECT expires_at FROM public.get_my_commercial_access()) THEN RAISE EXCEPTION 'Won dispute changed expiry'; END IF;
  PERFORM set_config('qa.order',order_id::text,true);
END
$payments$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',true);
SELECT public.set_active_opposition('00000000-0000-4000-8000-000000000001');
DO $premium$
DECLARE
  result jsonb;
  test uuid;
  topics uuid[];
BEGIN
  IF (SELECT plan FROM public.get_my_commercial_access()) <> 'premium' THEN RAISE EXCEPTION 'Expected Premium'; END IF;
  SELECT array_agg(id ORDER BY numero) INTO topics FROM public.topics;
  result := public.start_commercial_training(gen_random_uuid(),'level',
    jsonb_build_object('topic_id',topics[1],'learning_stage','consolidacion','question_count',5,'free_mode',true));
  IF (result->>'selected_count')::integer <> 5 THEN RAISE EXCEPTION 'Single topic training changed'; END IF;
  result := public.start_commercial_training(gen_random_uuid(),'multi',
    jsonb_build_object('topic_ids',topics,'learning_stage','aprendizaje','mode','mezcladas','question_count',20));
  IF (result->>'selected_count')::integer <> 20 THEN RAISE EXCEPTION 'Multi-topic training changed'; END IF;
  result := public.start_commercial_training(gen_random_uuid(),'simulation','{"question_count":30,"duration_minutes":60}');
  test := (result->>'test_id')::uuid;
  IF (result->>'selected_count')::integer <> 30 THEN RAISE EXCEPTION 'Premium simulation capped'; END IF;
  IF EXISTS (SELECT FROM public.get_my_tests_first_concept_progress() WHERE distinct_completed_test_sessions IS NULL) THEN
    RAISE EXCEPTION 'Premium evidence missing';
  END IF;
  PERFORM set_config('qa.premium_test',test::text,true);
END
$premium$;

RESET ROLE;
UPDATE commercial.access_grants SET starts_at = now()-interval '91 days', expires_at = now()-interval '1 day' WHERE source = 'stripe';
DELETE FROM commercial.access_grants WHERE source = 'temporary';
SET LOCAL ROLE authenticated;
DO $expired$
DECLARE
  test uuid := current_setting('qa.premium_test')::uuid;
BEGIN
  IF (SELECT plan FROM public.get_my_commercial_access()) <> 'expired'
    OR (SELECT count(*) FROM public.get_my_test_session(test)) <> 30 THEN
    RAISE EXCEPTION 'Expiry affected the valid attempt';
  END IF;
  PERFORM public.complete_test(test);
  IF public.get_my_completed_test_result(test) IS NULL THEN RAISE EXCEPTION 'Expiry hid correction'; END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
  IF (SELECT count(*) FROM public.get_my_test_session(test)) <> 0
    OR public.get_my_checkout_status(current_setting('qa.order')::uuid) IS NOT NULL THEN
    RAISE EXCEPTION 'Cross-account access leaked';
  END IF;
END
$expired$;

RESET ROLE;
DO $refund$
DECLARE
  buyer constant uuid := '10000000-0000-4000-8000-000000000004';
  purchase uuid := current_setting('qa.order')::uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
  UPDATE commercial.access_grants AS g SET starts_at = o.paid_at, expires_at = o.paid_at + interval '2160 hours'
    FROM commercial.orders o WHERE o.id = purchase AND g.source = 'stripe' AND g.reference = o.id::text;
  IF NOT EXISTS (SELECT 1 FROM commercial.active_access(buyer,now())) THEN RAISE EXCEPTION 'Refund fixture has no paid access'; END IF;
  PERFORM public.apply_premium_stripe_event('test','evt_refund',purchase,buyer,'refunded',NULL,'pi_test_paid');
  PERFORM public.apply_premium_stripe_event('test','evt_paid_again',purchase,buyer,'paid','cs_test_paid','pi_test_paid');
  IF public.get_my_checkout_status(purchase) <> 'refunded'
    OR EXISTS (SELECT 1 FROM commercial.active_access(buyer,now())) THEN
    RAISE EXCEPTION 'Refund or out-of-order event reinstated access';
  END IF;
END
$refund$;

ROLLBACK;
