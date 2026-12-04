-- Minimal disposable PostgreSQL base; no rows, no user data, no production deployment.
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA catalog_maintenance_private;
CREATE TYPE public.dificultad_enum AS ENUM('facil','medio','dificil');
CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),is_anonymous bool DEFAULT false);
CREATE TABLE public.oppositions(id uuid PRIMARY KEY,code text NOT NULL,published bool NOT NULL DEFAULT true);
CREATE TABLE public.topics(id uuid PRIMARY KEY,opposition_id uuid NOT NULL REFERENCES public.oppositions(id),numero int NOT NULL,nombre text NOT NULL);
CREATE TABLE public.questions(id uuid PRIMARY KEY,opposition_id uuid NOT NULL,topic_id uuid NOT NULL,subtopic_id uuid,
  activa bool NOT NULL,pregunta text NOT NULL,opcion_a text NOT NULL,opcion_b text NOT NULL,opcion_c text NOT NULL,opcion_d text NOT NULL,
  respuesta_correcta text NOT NULL, explicacion text NOT NULL, dificultad public.dificultad_enum NOT NULL,
  dificultad_examen public.dificultad_enum,dificultad_conceptual public.dificultad_enum);
CREATE TABLE public.concepts(id uuid PRIMARY KEY,study_unit_id uuid NOT NULL,title text NOT NULL,
  active bool NOT NULL DEFAULT true,topic_id uuid NOT NULL,opposition_id uuid NOT NULL);
CREATE TABLE public.question_concepts(question_id uuid,concept_id uuid,topic_id uuid,opposition_id uuid,role text);
CREATE TABLE public.test_answers(unchanged bool NOT NULL DEFAULT true);
CREATE TABLE public.tests(unchanged bool NOT NULL DEFAULT true);
CREATE TABLE public.premium_trial(unchanged bool NOT NULL DEFAULT true);
