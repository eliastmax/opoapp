-- ELI-25 trial read contract recovered from the approved test package. Isolated review only.
BEGIN;

CREATE SCHEMA oponexus_trial;
REVOKE ALL ON SCHEMA oponexus_trial FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA oponexus_trial TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA oponexus_trial
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE oponexus_trial.activations (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (expires_at = started_at + interval '168 hours')
);
ALTER TABLE oponexus_trial.activations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oponexus_trial.activations FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION oponexus_trial.eligible()
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users AS account
    JOIN public.profiles AS profile ON profile.id = account.id
    JOIN public.user_oppositions AS membership
      ON membership.user_id = account.id
      AND membership.opposition_id = profile.active_opposition_id
    JOIN public.oppositions AS opposition ON opposition.id = membership.opposition_id
    WHERE account.id = auth.uid()
      AND account.is_anonymous IS FALSE
      AND account.email_confirmed_at IS NOT NULL
      AND opposition.code = 'auxiliar-administrativo-sms'
      AND opposition.published IS TRUE
  );
$function$;

CREATE TABLE oponexus_trial.first_training_rollout (
  singleton boolean PRIMARY KEY CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO oponexus_trial.first_training_rollout(singleton, enabled) VALUES (true, false);
ALTER TABLE oponexus_trial.first_training_rollout ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oponexus_trial.first_training_rollout FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION oponexus_trial.first_training_is_enabled()
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE((SELECT enabled FROM oponexus_trial.first_training_rollout WHERE singleton), false)
$$;
REVOKE ALL ON FUNCTION oponexus_trial.first_training_is_enabled()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION oponexus_trial.read_state()
RETURNS TABLE (started_at timestamptz, expires_at timestamptz, is_active boolean, can_start boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT activation.started_at, activation.expires_at,
    COALESCE(activation.started_at <= statement_timestamp() AND statement_timestamp() < activation.expires_at, false),
    activation.user_id IS NULL AND oponexus_trial.first_training_is_enabled()
  FROM (SELECT auth.uid() AS user_id) AS caller
  LEFT JOIN oponexus_trial.activations AS activation ON activation.user_id = caller.user_id
  WHERE caller.user_id IS NOT NULL AND oponexus_trial.eligible();
$function$;

REVOKE ALL ON FUNCTION oponexus_trial.eligible(), oponexus_trial.read_state()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION oponexus_trial.read_state() TO authenticated;

CREATE FUNCTION public.eli25_get_premium_trial()
RETURNS TABLE (started_at timestamptz, expires_at timestamptz, is_active boolean, can_start boolean)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
  SELECT * FROM oponexus_trial.read_state();
$function$;

REVOKE ALL ON FUNCTION public.eli25_get_premium_trial()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.eli25_get_premium_trial() TO authenticated;

CREATE FUNCTION public.eli25_trial_simulation_analysis()
RETURNS TABLE (topic_number integer, answered integer, mistakes integer)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_opposition_id uuid := public.current_active_opposition_id();
BEGIN
  IF v_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.oppositions AS opposition
    WHERE opposition.id = v_opposition_id
      AND opposition.code = 'auxiliar-administrativo-sms'
      AND opposition.published
  ) OR NOT EXISTS (
    SELECT 1 FROM public.eli25_get_premium_trial() AS trial WHERE trial.is_active
  ) THEN
    RAISE EXCEPTION 'An active trial for Auxiliar SMS is required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH recent AS MATERIALIZED (
    SELECT simulation.id
    FROM public.tests AS simulation
    WHERE simulation.user_id = v_user_id
      AND simulation.opposition_id = v_opposition_id
      AND simulation.tipo = 'simulacro'
      AND simulation.completado IS TRUE
      AND simulation.fecha_finalizacion IS NOT NULL
    ORDER BY simulation.fecha_finalizacion DESC, simulation.id DESC
    LIMIT 5
  )
  SELECT topic.numero::integer, count(*)::integer,
      count(*) FILTER (WHERE answer.correcta IS FALSE)::integer
    FROM recent
    JOIN public.test_answers AS answer ON answer.test_id = recent.id
    JOIN public.questions AS question ON question.id = answer.question_id
    JOIN public.topics AS topic ON topic.id = question.topic_id
    WHERE answer.user_id = v_user_id
      AND question.opposition_id = v_opposition_id
      AND topic.opposition_id = v_opposition_id
      AND answer.respuesta_usuario IS NOT NULL
      AND answer.correcta IS NOT NULL
    GROUP BY topic.numero
    ORDER BY count(*) FILTER (WHERE answer.correcta IS FALSE) DESC, topic.numero;
END;
$function$;

REVOKE ALL ON FUNCTION public.eli25_trial_simulation_analysis() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.eli25_trial_simulation_analysis() TO authenticated;

COMMIT;
