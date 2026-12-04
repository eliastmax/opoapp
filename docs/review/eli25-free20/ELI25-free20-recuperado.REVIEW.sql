-- Recovery candidate for isolated review, not a production migration.
-- Requires the trial schema/eligibility and the V6 immutable assignment contract.
BEGIN;
CREATE TABLE oponexus_trial.free_quota_rollout (
  singleton boolean PRIMARY KEY CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO oponexus_trial.free_quota_rollout VALUES (true, false);

CREATE FUNCTION oponexus_trial.free_quota_is_enabled()
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE((SELECT enabled FROM oponexus_trial.free_quota_rollout WHERE singleton), false)
$$;

CREATE FUNCTION oponexus_trial.free_quota_daily_limit()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$ SELECT 20 $$;

CREATE TABLE oponexus_trial.free_seen_questions (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  PRIMARY KEY (user_id, question_id)
);
CREATE TABLE oponexus_trial.free_daily_assignments (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  madrid_day date NOT NULL,
  assigned integer NOT NULL CHECK (assigned BETWEEN 1 AND oponexus_trial.free_quota_daily_limit()),
  PRIMARY KEY (user_id, madrid_day)
);
ALTER TABLE oponexus_trial.free_quota_rollout ENABLE ROW LEVEL SECURITY;
ALTER TABLE oponexus_trial.free_seen_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE oponexus_trial.free_daily_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oponexus_trial.free_quota_rollout, oponexus_trial.free_seen_questions,
  oponexus_trial.free_daily_assignments FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION oponexus_trial.free_quota_madrid_day(p_now timestamptz)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT (p_now AT TIME ZONE 'Europe/Madrid')::date
$$;

CREATE FUNCTION oponexus_trial.limit_new_free_assignments()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  allocation record;
  moment timestamptz;
  local_day date;
  quantity integer;
BEGIN
  IF NOT oponexus_trial.free_quota_is_enabled() THEN RETURN NULL; END IF;
  FOR allocation IN
    SELECT DISTINCT t.user_id, t.opposition_id
    FROM inserted_answers a
    JOIN public.tests t ON t.id = a.test_id AND t.user_id = a.user_id
    JOIN public.oppositions p ON p.id = t.opposition_id
    WHERE p.code = 'auxiliar-administrativo-sms'
    ORDER BY t.user_id, t.opposition_id
  LOOP
    PERFORM pg_advisory_xact_lock(25123456, hashtext(allocation.user_id::text));
    WITH recorded AS (
      INSERT INTO oponexus_trial.free_seen_questions(user_id, question_id)
      SELECT DISTINCT allocation.user_id, a.question_id
      FROM inserted_answers a
      JOIN public.tests t ON t.id = a.test_id AND t.user_id = a.user_id
      WHERE a.user_id = allocation.user_id AND t.opposition_id = allocation.opposition_id
      ON CONFLICT DO NOTHING
      RETURNING question_id
    )
    SELECT count(*)::integer INTO quantity
    FROM recorded r
    WHERE NOT EXISTS (
      SELECT FROM public.test_answers prior_answer
      JOIN public.tests previous ON previous.id = prior_answer.test_id AND previous.user_id = prior_answer.user_id
      WHERE prior_answer.user_id = allocation.user_id AND prior_answer.question_id = r.question_id
        AND previous.opposition_id = allocation.opposition_id
        AND NOT EXISTS (SELECT FROM inserted_answers fresh WHERE fresh.id = prior_answer.id)
    );
    IF quantity = 0 THEN CONTINUE; END IF;

    moment := clock_timestamp();
    IF EXISTS (
      SELECT FROM oponexus_trial.activations a
      WHERE a.user_id = allocation.user_id AND a.started_at <= moment AND moment < a.expires_at
    ) THEN CONTINUE; END IF;
    IF quantity > oponexus_trial.free_quota_daily_limit() THEN
      RAISE EXCEPTION 'OPONEXUS_FREE_DAILY_LIMIT' USING ERRCODE = 'P0001';
    END IF;
    local_day := oponexus_trial.free_quota_madrid_day(moment);
    INSERT INTO oponexus_trial.free_daily_assignments AS usage(user_id, madrid_day, assigned)
    VALUES (allocation.user_id, local_day, quantity)
    ON CONFLICT (user_id, madrid_day) DO UPDATE SET assigned = usage.assigned + EXCLUDED.assigned
      WHERE usage.assigned + EXCLUDED.assigned <= oponexus_trial.free_quota_daily_limit();
    IF NOT FOUND THEN RAISE EXCEPTION 'OPONEXUS_FREE_DAILY_LIMIT' USING ERRCODE = 'P0001'; END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE FUNCTION public.eli25_get_free_quota()
RETURNS TABLE (remaining integer, resets_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH current_day AS (
    SELECT oponexus_trial.free_quota_madrid_day(statement_timestamp()) AS day
  )
  SELECT CASE WHEN EXISTS (
    SELECT FROM oponexus_trial.activations a
    WHERE a.user_id = auth.uid() AND a.started_at <= statement_timestamp() AND statement_timestamp() < a.expires_at
  ) THEN NULL::integer ELSE oponexus_trial.free_quota_daily_limit() - COALESCE(d.assigned, 0) END,
  ((c.day + 1)::timestamp AT TIME ZONE 'Europe/Madrid')
  FROM current_day c LEFT JOIN oponexus_trial.free_daily_assignments d
    ON d.user_id = auth.uid() AND d.madrid_day = c.day
  WHERE oponexus_trial.free_quota_is_enabled() AND oponexus_trial.eligible();
$$;
REVOKE ALL ON FUNCTION oponexus_trial.free_quota_is_enabled(), oponexus_trial.free_quota_daily_limit(),
  oponexus_trial.free_quota_madrid_day(timestamptz), oponexus_trial.limit_new_free_assignments(),
  public.eli25_get_free_quota() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.eli25_get_free_quota() TO authenticated;

CREATE TRIGGER eli25_limit_new_free_assignments
  AFTER INSERT ON public.test_answers
  REFERENCING NEW TABLE AS inserted_answers
  FOR EACH STATEMENT EXECUTE FUNCTION oponexus_trial.limit_new_free_assignments();
COMMIT;
