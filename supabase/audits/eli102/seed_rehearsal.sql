-- Only for an isolated database at the pre-V6 schema with empty catalogs.
-- Run through psql from the directory containing the private rehearsal.csv.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.questions) OR EXISTS (SELECT FROM auth.users) THEN
    RAISE EXCEPTION 'Rehearsal requires empty questions and users in an isolated database';
  END IF;
END;
$$;

CREATE TEMP TABLE rehearsal_seed (data jsonb);
\copy rehearsal_seed FROM 'rehearsal.csv' WITH (FORMAT csv)
INSERT INTO auth.users (id, email) VALUES
  ('b6e10000-0000-4000-8000-000000000001', 'v6-curator@example.invalid'),
  ('b6e10000-0000-4000-8000-000000000002', 'v6-learner@example.invalid'),
  ('b6e10000-0000-4000-8000-000000000003', 'v6-isolation@example.invalid');
UPDATE public.oppositions SET published = true WHERE id IN (
  '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002');
INSERT INTO public.user_oppositions (user_id, opposition_id) VALUES
  ('b6e10000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('b6e10000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'),
  ('b6e10000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'),
  ('b6e10000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002')
ON CONFLICT DO NOTHING;
UPDATE public.profiles SET active_opposition_id = '00000000-0000-4000-8000-000000000001'
  WHERE id IN ('b6e10000-0000-4000-8000-000000000001', 'b6e10000-0000-4000-8000-000000000002');
UPDATE public.profiles SET active_opposition_id = '00000000-0000-4000-8000-000000000002'
  WHERE id = 'b6e10000-0000-4000-8000-000000000003';
INSERT INTO public.opposition_admins (opposition_id, user_id)
  VALUES ('00000000-0000-4000-8000-000000000001', 'b6e10000-0000-4000-8000-000000000001'),
    ('00000000-0000-4000-8000-000000000002', 'b6e10000-0000-4000-8000-000000000001')
  ON CONFLICT DO NOTHING;
SELECT set_config('request.jwt.claim.sub', 'b6e10000-0000-4000-8000-000000000001', true);

INSERT INTO public.subjects (id, user_id, nombre)
VALUES ('b6e10000-1000-4000-8000-000000000001', 'b6e10000-0000-4000-8000-000000000001', 'Auxiliar rehearse');
INSERT INTO public.topics (id, user_id, subject_id, numero, nombre)
SELECT t.id, 'b6e10000-0000-4000-8000-000000000001', 'b6e10000-1000-4000-8000-000000000001',
       t.number, t.title
FROM rehearsal_seed CROSS JOIN LATERAL jsonb_to_recordset(data->'topics') t(id uuid, number int, title text);
INSERT INTO public.subtopics (id, user_id, topic_id, nombre)
SELECT DISTINCT q.subtopic_id, 'b6e10000-0000-4000-8000-000000000001'::uuid, q.topic_id, q.subtopic_id::text
FROM rehearsal_seed CROSS JOIN LATERAL jsonb_to_recordset(data->'questions') q(subtopic_id uuid, topic_id uuid)
WHERE q.subtopic_id IS NOT NULL;
INSERT INTO public.study_units (id, opposition_id, topic_id, code, title)
SELECT md5(t.id::text)::uuid, '00000000-0000-4000-8000-000000000001', t.id, t.title, t.title
FROM rehearsal_seed CROSS JOIN LATERAL jsonb_to_recordset(data->'topics') t(id uuid, title text);
INSERT INTO public.concepts (id, opposition_id, topic_id, study_unit_id, code, title,
  source_capacity_status, source_supported_ceiling, source_capacity_reason)
SELECT c.id, '00000000-0000-4000-8000-000000000001', c.topic_id, md5(c.topic_id::text)::uuid, c.code, c.code,
  c.source_status, c.source_ceiling,
  CASE WHEN c.source_ceiling IS NOT NULL THEN 'fixture: approved baseline capacity' END
FROM rehearsal_seed CROSS JOIN LATERAL jsonb_to_recordset(data->'concepts')
  c(id uuid, topic_id uuid, code text, source_status text, source_ceiling integer);

-- Restore the pre-V6 bank, including pre-existing legacy stem duplicates.
-- The same production guard is on for all publication and reversal tests.
ALTER TABLE public.questions DISABLE TRIGGER questions_guard_statement_uniqueness;
INSERT INTO public.questions (id, codigo, user_id, subject_id, topic_id, subtopic_id, dificultad, concepto,
  pregunta, opcion_a, opcion_b, opcion_c, opcion_d, respuesta_correcta, explicacion, referencia_fuente,
  nivel_pedagogico, tipo_trampa, documento_referencia, pagina_inicio, pagina_fin, apartado, activa)
SELECT q.id, q.code, 'b6e10000-0000-4000-8000-000000000001', 'b6e10000-1000-4000-8000-000000000001',
  q.topic_id, q.subtopic_id, 'medio', q.fields->>'authored_concept', q.fields->>'stem',
  q.fields->'options'->>0, q.fields->'options'->>1, q.fields->'options'->>2, q.fields->'options'->>3,
  (q.fields->>'answer')::public.respuesta_enum, q.fields->>'explanation', q.fields->>'source',
  q.fields->>'level', q.fields->>'trap', q.fields->>'document', (q.fields->>'page_start')::int,
  (q.fields->>'page_end')::int, q.fields->>'section', true
FROM rehearsal_seed CROSS JOIN LATERAL jsonb_to_recordset(data->'questions')
  q(id uuid, code text, topic_id uuid, subtopic_id uuid, fields jsonb);
ALTER TABLE public.questions ENABLE TRIGGER questions_guard_statement_uniqueness;
INSERT INTO public.question_concepts (opposition_id, topic_id, question_id, concept_id, role)
SELECT '00000000-0000-4000-8000-000000000001', q.topic_id, q.id, m.id, m.role
FROM rehearsal_seed CROSS JOIN LATERAL jsonb_to_recordset(data->'questions') q(id uuid, topic_id uuid, mappings jsonb)
CROSS JOIN LATERAL jsonb_to_recordset(q.mappings) m(id uuid, role text);

UPDATE public.profiles SET active_opposition_id = '00000000-0000-4000-8000-000000000002'
  WHERE id = 'b6e10000-0000-4000-8000-000000000001';
INSERT INTO public.subjects (id, user_id, nombre)
VALUES ('b6e10000-1000-4000-8000-000000000002', 'b6e10000-0000-4000-8000-000000000001', 'Celador rehearse');
INSERT INTO public.topics (id, user_id, subject_id, numero, nombre)
VALUES ('b6e10000-1000-4000-8000-000000000003', 'b6e10000-0000-4000-8000-000000000001',
  'b6e10000-1000-4000-8000-000000000002', 1, 'Celador T01');
INSERT INTO public.questions (user_id, codigo, subject_id, topic_id, dificultad, pregunta,
  opcion_a, opcion_b, opcion_c, opcion_d, respuesta_correcta, nivel_pedagogico)
VALUES ('b6e10000-0000-4000-8000-000000000001', 'CEL-REHEARSAL', 'b6e10000-1000-4000-8000-000000000002',
  'b6e10000-1000-4000-8000-000000000003', 'medio', 'Celador rehearsal control?', 'A', 'B', 'C', 'D', 'A', 'aprendizaje');
UPDATE public.profiles SET active_opposition_id = '00000000-0000-4000-8000-000000000001'
  WHERE id = 'b6e10000-0000-4000-8000-000000000001';
DROP TABLE rehearsal_seed;
COMMIT;
