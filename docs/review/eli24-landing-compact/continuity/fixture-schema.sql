-- ELI-24 candidate. No production data, no pool seed, scheduling or grants to browser roles.
BEGIN;
CREATE SCHEMA eli24_guest_private;
REVOKE ALL ON SCHEMA eli24_guest_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE eli24_guest_private.pool (
  question_id uuid PRIMARY KEY REFERENCES public.questions(id),
  release_fingerprint text NOT NULL CHECK (release_fingerprint ~ '^[0-9a-f]{64}$'),
  topic_id uuid NOT NULL REFERENCES public.topics(id),
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 40),
  payload_fingerprint text NOT NULL CHECK (payload_fingerprint ~ '^[0-9a-f]{64}$'),
  UNIQUE(topic_id,slot)
);
CREATE TABLE eli24_guest_private.sessions (
  secret_hash text PRIMARY KEY CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
  topic_id uuid NOT NULL REFERENCES public.topics(id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  completed_at timestamptz,
  identity_hash text CHECK (identity_hash ~ '^[0-9a-f]{64}$'),
  claimed_user uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  position smallint NOT NULL DEFAULT 1 CHECK (position BETWEEN 1 AND 10),
  calls smallint NOT NULL DEFAULT 0 CHECK (calls BETWEEN 0 AND 120),
  CHECK (expires_at = created_at + interval '168 hours'),
  CHECK (claimed_user IS NULL OR (completed_at IS NOT NULL AND identity_hash IS NOT NULL))
);
CREATE INDEX eli24_guest_expiration ON eli24_guest_private.sessions(expires_at);
CREATE TABLE eli24_guest_private.items (
  secret_hash text NOT NULL REFERENCES eli24_guest_private.sessions(secret_hash) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 10),
  question_id uuid NOT NULL REFERENCES public.questions(id),
  payload_fingerprint text NOT NULL CHECK (payload_fingerprint ~ '^[0-9a-f]{64}$'),
  choice text CHECK (choice IN ('A','B','C','D')),
  PRIMARY KEY (secret_hash,position),
  UNIQUE (secret_hash,question_id)
);
CREATE TABLE eli24_guest_private.rates (
  bucket timestamptz NOT NULL,
  rate_key text NOT NULL CHECK (rate_key = 'global' OR rate_key ~ '^[0-9a-f]{64}$'),
  count smallint NOT NULL CHECK (count BETWEEN 1 AND 60),
  PRIMARY KEY (bucket,rate_key)
);
CREATE TABLE eli24_guest_private.history (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  -- No guest cookie hash or identity hash crosses into retained history.
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL,
  summary jsonb NOT NULL
);
CREATE INDEX eli24_guest_history_user ON eli24_guest_private.history(user_id,claimed_at DESC);
ALTER TABLE eli24_guest_private.pool ENABLE ROW LEVEL SECURITY;
ALTER TABLE eli24_guest_private.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE eli24_guest_private.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE eli24_guest_private.rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE eli24_guest_private.history ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION eli24_guest_private.question_fingerprint(q public.questions, c public.concepts)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    q.id,q.opposition_id,q.topic_id,q.subtopic_id,q.pregunta,
    q.opcion_a,q.opcion_b,q.opcion_c,q.opcion_d,q.respuesta_correcta,q.explicacion,
    q.dificultad,q.dificultad_examen,q.dificultad_conceptual,c.id,c.study_unit_id,c.title
  )::text,'UTF8')),'hex')
$$;

-- An operator-selected pool only. No pool table or view is exposed to the Data API.
-- Limit the externally observable pool to at most 40 reviewed questions per topic.
CREATE VIEW eli24_guest_private.eligible AS
  SELECT q.id, q.topic_id, c.id AS concept_id, c.study_unit_id AS unit_id, c.title AS knowledge,
    q.pregunta AS text,
    jsonb_build_object('A',q.opcion_a,'B',q.opcion_b,'C',q.opcion_c,'D',q.opcion_d) AS options,
    q.respuesta_correcta::text AS correct_choice, q.explicacion AS explanation,
    coalesce(q.dificultad_examen,q.dificultad_conceptual,q.dificultad)::text AS difficulty,
    p.payload_fingerprint, lower(regexp_replace(normalize(q.pregunta),'[[:space:][:punct:]]+','','g')) AS stem
  FROM eli24_guest_private.pool p
  JOIN catalog_maintenance_private.auxiliar_v6_release v ON v.fingerprint=p.release_fingerprint AND v.reverted_at IS NULL
  JOIN public.questions q ON q.id=p.question_id AND q.topic_id=p.topic_id
  JOIN public.oppositions o ON o.id=q.opposition_id AND o.id='00000000-0000-4000-8000-000000000001'::uuid AND o.published AND o.code='auxiliar-administrativo-sms'
  JOIN public.question_concepts qc ON qc.question_id=q.id AND qc.topic_id=q.topic_id
      AND qc.opposition_id=q.opposition_id AND qc.role='primary'
  JOIN public.concepts c ON c.id=qc.concept_id AND c.active AND c.topic_id=q.topic_id
      AND c.opposition_id=q.opposition_id
  JOIN catalog_maintenance_private.auxiliar_v6_version version ON version.question_id=q.id
      AND version.topic_id=q.topic_id AND version.primary_id=c.id AND NOT version.retired
  WHERE q.activa
    AND nullif(btrim(q.pregunta),'') IS NOT NULL AND nullif(btrim(q.explicacion),'') IS NOT NULL
    AND nullif(btrim(q.opcion_a),'') IS NOT NULL AND nullif(btrim(q.opcion_b),'') IS NOT NULL
    AND nullif(btrim(q.opcion_c),'') IS NOT NULL AND nullif(btrim(q.opcion_d),'') IS NOT NULL
    AND q.respuesta_correcta::text IN ('A','B','C','D')
    AND 4=(SELECT count(DISTINCT lower(btrim(opt))) FROM unnest(ARRAY[q.opcion_a,q.opcion_b,q.opcion_c,q.opcion_d]) opt)
    AND p.payload_fingerprint=eli24_guest_private.question_fingerprint(q,c)
    -- Normally exactly one primary mapping. Fail closed if data does not honor it.
    AND 1=(SELECT count(*) FROM public.question_concepts m WHERE m.question_id=q.id AND m.role='primary');

CREATE FUNCTION eli24_guest_private.result(p_hash text,p_topic jsonb,p_claimed boolean)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN count(*)=10 THEN jsonb_build_object('status','complete','topic',p_topic,
    'total',10,'score',count(*) FILTER(WHERE i.choice=q.correct_choice),'claimed',p_claimed,
    'items',jsonb_agg(jsonb_build_object('position',i.position,'text',q.text,'options',q.options,
      'knowledge',q.knowledge,'choice',i.choice,'correctChoice',q.correct_choice,
      'isCorrect',i.choice=q.correct_choice,'explanation',q.explanation) ORDER BY i.position))
    ELSE '{"status":"unavailable"}'::jsonb END
  FROM eli24_guest_private.items i
  JOIN eli24_guest_private.eligible q ON q.id=i.question_id AND q.payload_fingerprint=i.payload_fingerprint
  WHERE i.secret_hash=p_hash AND i.choice IS NOT NULL
$$;

CREATE FUNCTION public.eli24_guest(p_op text,p_secret_hash text,p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  now_at timestamptz := clock_timestamp();
  bucket_at timestamptz := date_trunc('hour',now_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  s eli24_guest_private.sessions%ROWTYPE;
  it eli24_guest_private.items%ROWTYPE;
  q eli24_guest_private.eligible%ROWTYPE;
  topic uuid;
  topic_json jsonb;
  requested text;
  picked_ids uuid[] := '{}';
  picked_concepts uuid[] := '{}';
  picked_units uuid[] := '{}';
  picked_stems text[] := '{}';
  pos smallint;
  v_user uuid;
  created_user_at timestamptz;
  identity_fingerprint text;
  key_hash text;
  choice_text text;
  payload jsonb;
  stats jsonb;
  valid_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR length(p_body::text) > 1024 THEN
    RETURN '{"status":"invalid"}';
  END IF;
  IF p_op='topics' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'number',t.numero,'name',t.nombre,'available',
      coalesce(x.enough,false)) ORDER BY t.numero,t.id),'[]') INTO payload
    FROM public.topics t
    JOIN public.oppositions o ON o.id=t.opposition_id AND o.id='00000000-0000-4000-8000-000000000001'::uuid AND o.published AND o.code='auxiliar-administrativo-sms'
    LEFT JOIN (SELECT topic_id,count(DISTINCT stem)>=10 AS enough FROM eli24_guest_private.eligible GROUP BY topic_id) x
      ON x.topic_id=t.id;
    RETURN jsonb_build_object('status','topics','topics',payload);
  ELSIF p_op IN ('claim','history') THEN
    IF coalesce(p_body->>'userId','') !~ valid_uuid THEN RETURN '{"status":"invalid"}'; END IF;
    v_user := (p_body->>'userId')::uuid;
    SELECT u.created_at INTO created_user_at FROM auth.users u
      WHERE u.id=v_user AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false);
    IF NOT FOUND THEN RETURN '{"status":"denied"}'; END IF;
    IF p_op='history' THEN
      SELECT coalesce(jsonb_agg(h.summary ORDER BY h.claimed_at DESC,h.id),'[]') INTO payload
      FROM (SELECT * FROM eli24_guest_private.history WHERE user_id=v_user ORDER BY claimed_at DESC,id LIMIT 5) h;
      RETURN jsonb_build_object('status','history','evaluations',payload);
    END IF;
  ELSIF p_op='purge' THEN
    -- Bounded and idempotent. Validate/schedule separately in the deployment process.
    WITH expired AS (
      SELECT secret_hash FROM eli24_guest_private.sessions WHERE expires_at<=now_at
      ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM eli24_guest_private.sessions g USING expired e WHERE g.secret_hash=e.secret_hash;
    WITH expired_rates AS (
      SELECT bucket,rate_key FROM eli24_guest_private.rates WHERE bucket < bucket_at - interval '1 hour'
      ORDER BY bucket,rate_key LIMIT 1000 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM eli24_guest_private.rates r USING expired_rates e
    WHERE r.bucket=e.bucket AND r.rate_key=e.rate_key;
    RETURN '{"status":"purged"}';
  END IF;

  IF p_op IS NULL OR p_op NOT IN ('start','state','answer','advance','bind','claim')
     OR coalesce(p_secret_hash,'') !~ '^[0-9a-f]{64}$' THEN RETURN '{"status":"invalid"}'; END IF;
  IF p_op='start' THEN
    IF coalesce(p_body->>'topicId','') !~ valid_uuid
      OR coalesce(p_body->>'rateKey','') !~ '^[0-9a-f]{64}$' THEN RETURN '{"status":"invalid"}'; END IF;
    key_hash := p_body->>'rateKey';
    topic := (p_body->>'topicId')::uuid;
    -- Serialize only issuance; prevents TOCTOU over the global and per-cookie limits.
    PERFORM pg_advisory_xact_lock(2400312001::bigint);
  END IF;

  SELECT * INTO s FROM eli24_guest_private.sessions g WHERE g.secret_hash=p_secret_hash FOR UPDATE;
  IF NOT FOUND THEN
    IF p_op <> 'start' THEN RETURN '{"status":"none"}'; END IF;
    IF (SELECT count(DISTINCT e.stem) FROM eli24_guest_private.eligible e WHERE e.topic_id=topic)<10 THEN
      RETURN '{"status":"unavailable"}';
    END IF;
    IF coalesce((SELECT r.count FROM eli24_guest_private.rates r WHERE r.bucket=bucket_at AND r.rate_key='global'),0)>=60
      OR coalesce((SELECT r.count FROM eli24_guest_private.rates r WHERE r.bucket=bucket_at AND r.rate_key=key_hash),0)>=4 THEN
      RETURN '{"status":"rate_limited"}';
    END IF;
    -- Round-robin exact allocation if available; fall back only after reserving
    -- all other requested levels, with knowledge/unit diversity inside each pass.
    FOREACH requested IN ARRAY ARRAY['facil','medio','dificil','medio','facil','medio','dificil','medio','facil','medio',
      NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL]::text[] LOOP
      SELECT e.* INTO q FROM eli24_guest_private.eligible e
      WHERE e.topic_id=topic AND (requested IS NULL OR e.difficulty=requested)
        AND NOT e.id=ANY(picked_ids) AND NOT e.stem=ANY(picked_stems)
      ORDER BY (e.concept_id=ANY(picked_concepts)),(e.unit_id=ANY(picked_units)),random()
      LIMIT 1;
      IF FOUND THEN
        picked_ids := array_append(picked_ids,q.id);
        picked_concepts := array_append(picked_concepts,q.concept_id);
        picked_units := array_append(picked_units,q.unit_id);
        picked_stems := array_append(picked_stems,q.stem);
        EXIT WHEN cardinality(picked_ids)=10;
      END IF;
    END LOOP;
    IF cardinality(picked_ids)<>10 THEN RETURN '{"status":"unavailable"}'; END IF;
    INSERT INTO eli24_guest_private.sessions AS g(secret_hash,topic_id,created_at,expires_at)
      VALUES (p_secret_hash,topic,now_at,now_at+interval '168 hours') RETURNING g.* INTO s;
    INSERT INTO eli24_guest_private.items(secret_hash,position,question_id,payload_fingerprint)
      SELECT p_secret_hash,sel.ord,e.id,e.payload_fingerprint
      FROM unnest(picked_ids) WITH ORDINALITY AS sel(id,ord)
      JOIN eli24_guest_private.eligible e ON e.id=sel.id;
    IF (SELECT count(*) FROM eli24_guest_private.items i WHERE i.secret_hash=p_secret_hash)<>10 THEN
      -- A simultaneous withdrawal fails and rolls back the incomplete assignment.
      RAISE EXCEPTION 'ELI-24 sample changed while assigning' USING ERRCODE='40001';
    END IF;
    INSERT INTO eli24_guest_private.rates AS r(bucket,rate_key,count)
      VALUES(bucket_at,'global',1),(bucket_at,key_hash,1)
      ON CONFLICT (bucket,rate_key) DO UPDATE SET count=r.count+1;
  ELSIF s.expires_at <= now_at THEN
    RETURN '{"status":"expired"}';
  ELSIF s.claimed_user IS NOT NULL AND p_op<>'claim' THEN
    RETURN '{"status":"none"}';
  ELSIF p_op='start' AND s.topic_id<>topic THEN
    RETURN '{"status":"conflict"}';
  END IF;

  IF s.calls>=120 THEN RETURN '{"status":"rate_limited"}'; END IF;
  UPDATE eli24_guest_private.sessions SET calls=calls+1 WHERE secret_hash=p_secret_hash;

  SELECT jsonb_build_object('id',t.id,'number',t.numero,'name',t.nombre) INTO topic_json
  FROM public.topics t JOIN public.oppositions o ON o.id=t.opposition_id
    AND o.id='00000000-0000-4000-8000-000000000001'::uuid AND o.published AND o.code='auxiliar-administrativo-sms' WHERE t.id=s.topic_id;
  IF topic_json IS NULL THEN RETURN '{"status":"unavailable"}'; END IF;

  IF p_op IN ('bind','claim') THEN
    identity_fingerprint := coalesce(p_body->>'identityHash','');
    IF identity_fingerprint !~ '^[0-9a-f]{64}$' THEN RETURN '{"status":"invalid"}'; END IF;
    IF s.completed_at IS NULL THEN RETURN '{"status":"conflict"}'; END IF;
    IF p_op='bind' THEN
      IF s.identity_hash IS NOT NULL AND s.identity_hash<>identity_fingerprint THEN RETURN '{"status":"conflict"}'; END IF;
      UPDATE eli24_guest_private.sessions SET identity_hash=identity_fingerprint WHERE secret_hash=p_secret_hash;
      RETURN '{"status":"bound"}';
    END IF;
    IF s.identity_hash IS DISTINCT FROM identity_fingerprint OR created_user_at<s.completed_at
       OR (s.claimed_user IS NOT NULL AND s.claimed_user<>v_user) THEN RETURN '{"status":"denied"}'; END IF;
    payload := eli24_guest_private.result(p_secret_hash,topic_json,true);
    IF payload->>'status' <> 'complete' THEN RETURN payload; END IF;
    IF s.claimed_user IS NULL THEN
      SELECT jsonb_agg(jsonb_build_object('knowledge',x->>'knowledge','isCorrect',x->'isCorrect')) INTO stats
      FROM jsonb_array_elements(payload->'items') x;
      INSERT INTO eli24_guest_private.history(user_id,claimed_at,summary)
        VALUES(v_user,now_at,jsonb_build_object('topic',topic_json,'total',10,'score',payload->'score','items',stats));
      UPDATE eli24_guest_private.sessions SET claimed_user=v_user WHERE secret_hash=p_secret_hash;
    END IF;
    RETURN payload;
  END IF;

  IF p_op IN ('answer','advance') THEN
    IF coalesce(p_body->>'position','') !~ '^(10|[1-9])$' THEN RETURN '{"status":"invalid"}'; END IF;
    pos := (p_body->>'position')::smallint;
    IF pos>s.position THEN RETURN '{"status":"conflict"}'; END IF;
    SELECT * INTO it FROM eli24_guest_private.items i WHERE i.secret_hash=p_secret_hash AND i.position=pos;
    SELECT * INTO q FROM eli24_guest_private.eligible e WHERE e.id=it.question_id AND e.payload_fingerprint=it.payload_fingerprint;
    IF NOT FOUND THEN RETURN '{"status":"unavailable"}'; END IF;
    IF p_op='answer' THEN
      choice_text := coalesce(p_body->>'choice','');
      IF choice_text NOT IN ('A','B','C','D') THEN RETURN '{"status":"invalid"}'; END IF;
      IF it.choice IS NOT NULL AND it.choice<>choice_text THEN RETURN '{"status":"conflict"}'; END IF;
      IF it.choice IS NULL THEN
        IF pos<>s.position OR s.completed_at IS NOT NULL THEN RETURN '{"status":"conflict"}'; END IF;
        UPDATE eli24_guest_private.items SET choice=choice_text WHERE secret_hash=p_secret_hash AND position=pos;
      END IF;
    ELSIF it.choice IS NULL THEN
      RETURN '{"status":"conflict"}';
    ELSIF pos=s.position AND s.completed_at IS NULL THEN
      IF pos=10 THEN
        payload := eli24_guest_private.result(p_secret_hash,topic_json,false);
        IF payload->>'status' <> 'complete' THEN RETURN payload; END IF;
        UPDATE eli24_guest_private.sessions SET completed_at=now_at WHERE secret_hash=p_secret_hash;
        RETURN payload;
      END IF;
      s.position := s.position+1;
      UPDATE eli24_guest_private.sessions SET position=s.position WHERE secret_hash=p_secret_hash;
    END IF;
  END IF;

  IF s.completed_at IS NOT NULL THEN RETURN eli24_guest_private.result(p_secret_hash,topic_json,false); END IF;
  SELECT * INTO it FROM eli24_guest_private.items i WHERE i.secret_hash=p_secret_hash AND i.position=s.position;
  SELECT * INTO q FROM eli24_guest_private.eligible e WHERE e.id=it.question_id AND e.payload_fingerprint=it.payload_fingerprint;
  IF NOT FOUND THEN RETURN '{"status":"unavailable"}'; END IF;
  payload := jsonb_build_object('status','question','topic',topic_json,'position',s.position,'total',10,
    'question',jsonb_build_object('text',q.text,'options',q.options,'knowledge',q.knowledge));
  IF it.choice IS NOT NULL THEN
    payload := payload || jsonb_build_object('correction',jsonb_build_object(
      'choice',it.choice,'correctChoice',q.correct_choice,'isCorrect',it.choice=q.correct_choice,
      'explanation',q.explanation,'knowledge',q.knowledge));
  END IF;
  RETURN payload;
END;
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA eli24_guest_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA eli24_guest_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.eli24_guest(text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.eli24_guest(text,text,jsonb) TO service_role;
COMMIT;
