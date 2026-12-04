-- ELI-25 release review candidate. Apply only in an isolated database.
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


COMMIT;
