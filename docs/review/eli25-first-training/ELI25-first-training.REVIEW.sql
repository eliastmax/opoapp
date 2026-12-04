-- Install after ELI25-trial-contract.REVIEW.sql in the isolated review database only.
BEGIN;

CREATE TABLE oponexus_trial.first_training_rollout (
  singleton boolean PRIMARY KEY CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO oponexus_trial.first_training_rollout(singleton, enabled) VALUES (true, false);
ALTER TABLE oponexus_trial.first_training_rollout ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oponexus_trial.first_training_rollout FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION oponexus_trial.activate_on_first_practice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  learner uuid := auth.uid();
  started timestamptz;
BEGIN
  IF learner IS NULL OR NOT EXISTS (
    SELECT FROM oponexus_trial.first_training_rollout WHERE singleton AND enabled
  ) THEN RETURN NULL; END IF;
  IF NOT oponexus_trial.eligible() THEN RETURN NULL; END IF;

  -- Only a complete, unanswered allocation for a real, user-started training
  -- format. Visiting a page, preparing a session, guest import, and saving an
  -- answer cannot match this batch.
  IF NOT EXISTS (
    SELECT FROM inserted_trial_answers a
    JOIN public.tests t ON t.id = a.test_id AND t.user_id = a.user_id
    JOIN public.questions q ON q.id = a.question_id
    WHERE t.user_id = learner
      AND t.opposition_id = public.current_active_opposition_id()
      AND q.opposition_id = t.opposition_id
      AND q.activa IS TRUE
      AND t.completado IS FALSE
      AND t.numero_preguntas BETWEEN 1 AND CASE WHEN t.tipo = 'simulacro' THEN 200 ELSE 100 END
      AND t.sin_responder = t.numero_preguntas
      AND a.respuesta_usuario IS NULL AND a.correcta IS NULL
      AND (
        t.tipo IN ('mezcladas', 'nuevas', 'falladas', 'dudas', 'simulacro',
          'tests_first_concepts', 'v4_concept_check',
          'nivel_aprendizaje', 'nivel_consolidacion', 'nivel_tribunal')
        OR t.tipo ~ '^(multitema_|niveles_mezclados_|multitema_niveles_mezclados_)(mezcladas|nuevas|falladas|dudas)$'
      )
    GROUP BY t.id, t.numero_preguntas
    HAVING count(*) = t.numero_preguntas AND count(DISTINCT a.question_id) = t.numero_preguntas
      AND count(DISTINCT a.orden) = t.numero_preguntas AND min(a.orden) = 1
      AND max(a.orden) = t.numero_preguntas
      AND (SELECT count(*) FROM public.test_answers existing WHERE existing.test_id = t.id)
        = t.numero_preguntas
  ) THEN RETURN NULL; END IF;

  -- Same lock as the quota guard; trigger order gives the first allocation
  -- the trial before the quota check. Any later failure rolls back both.
  IF EXISTS (SELECT FROM oponexus_trial.activations WHERE user_id = learner) THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(25123456, hashtext(learner::text));
  started := clock_timestamp();
  INSERT INTO oponexus_trial.activations(user_id, started_at, expires_at)
  VALUES (learner, started, started + interval '168 hours')
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION oponexus_trial.activate_on_first_practice()
  FROM PUBLIC, anon, authenticated, service_role;

-- PostgreSQL runs triggers of the same kind in alphabetical order; this one
-- must run before eli25_limit_new_free_assignments when both are installed.
CREATE TRIGGER eli25_activate_on_first_practice
  AFTER INSERT ON public.test_answers
  REFERENCING NEW TABLE AS inserted_trial_answers
  FOR EACH STATEMENT EXECUTE FUNCTION oponexus_trial.activate_on_first_practice();

COMMIT;
