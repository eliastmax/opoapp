import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
const testDeps = process.env.ELI25_PG_TEST_DEPS;
const require = createRequire(
  testDeps ? pathToFileURL(join(testDeps, "package.json")) : import.meta.url,
);
const packagePath = require.resolve("embedded-postgres");
const { default: EmbeddedPostgres } = await import(pathToFileURL(packagePath));
const tmp = await mkdtemp(join(tmpdir(), "eli25-first-training-"));
const cluster = new EmbeddedPostgres({
  databaseDir: join(tmp, "pg"),
  user: "postgres",
  password: randomBytes(24).toString("base64url"),
  port: 17963,
  persistent: false,
  autoRehydrateSymlinks: true,
  postgresFlags: ["-h", "127.0.0.1", "-c", "unix_socket_directories="],
  onLog: () => {},
  onError: console.error,
});
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [
  aux,
  other,
  off,
  guest,
  unconfirmed,
  outsider,
  mixed,
  parallel,
  downgraded,
  conceptLearner,
  examLearner,
] = [1, 2, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(id);
const ids = (start, count) => Array.from({ length: count }, (_, i) => id(start + i));
const expiryOnly = process.argv.includes("--expiry-during-training");
let owner,
  started = false;
const clients = [];
async function user(who) {
  const c = cluster.getPgClient();
  await c.connect();
  clients.push(c);
  await c.query("SET ROLE authenticated");
  await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [who]);
  return c;
}
async function quota(c) {
  return (await c.query("SELECT * FROM public.eli25_get_free_quota()")).rows[0];
}
fixture: try {
  await cluster.initialise();
  await cluster.start();
  started = true;
  owner = cluster.getPgClient();
  await owner.connect();
  await owner.query(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz,is_anonymous bool NOT NULL);
    CREATE TABLE public.oppositions(id uuid PRIMARY KEY, code text NOT NULL,published bool NOT NULL DEFAULT true);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,active_opposition_id uuid);
    CREATE TABLE public.user_oppositions(user_id uuid,opposition_id uuid);
    CREATE TABLE public.tests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
      opposition_id uuid NOT NULL REFERENCES public.oppositions, tipo text NOT NULL DEFAULT 'normal',
      learning_stage text, stage_free_mode boolean NOT NULL DEFAULT false, numero_preguntas int NOT NULL DEFAULT 0,
      sin_responder int NOT NULL DEFAULT 0, completado bool NOT NULL DEFAULT false,
      fecha_finalizacion timestamptz, exam_duration_minutes int, UNIQUE(id,user_id));
    CREATE TABLE public.topics(id uuid PRIMARY KEY,opposition_id uuid NOT NULL,numero int NOT NULL);
    CREATE TYPE public.dificultad_enum AS ENUM ('facil', 'medio', 'dificil');
    CREATE TABLE public.subtopics(id uuid PRIMARY KEY,opposition_id uuid NOT NULL,topic_id uuid NOT NULL);
    GRANT SELECT ON public.subtopics TO authenticated;
    CREATE TABLE public.questions(id uuid PRIMARY KEY,opposition_id uuid NOT NULL,activa bool NOT NULL,topic_id uuid,
      frecuencia_historica text DEFAULT 'media',nivel_pedagogico text DEFAULT 'aprendizaje',
      subtopic_id uuid,dificultad public.dificultad_enum DEFAULT 'medio');
    CREATE TABLE public.concepts(id uuid PRIMARY KEY,opposition_id uuid NOT NULL,active bool NOT NULL,
      code text DEFAULT 'REVIEW',title text DEFAULT 'Synthetic concept',source_capacity_status text,source_supported_ceiling int);
    CREATE TABLE public.user_concept_mastery(user_id uuid,opposition_id uuid,concept_id uuid,state text,
      needs_attention bool,next_review_on date,retention_checks_passed int);
    CREATE SCHEMA private;
    GRANT USAGE ON SCHEMA private TO authenticated;
    CREATE FUNCTION private.refresh_my_v4_concept_mastery(uuid) RETURNS integer
      LANGUAGE sql STABLE SET search_path=pg_catalog AS $$SELECT 1$$;
    CREATE TABLE public.question_concepts(concept_id uuid,question_id uuid,opposition_id uuid,role text);
    CREATE TABLE public.question_statistics(user_id uuid,question_id uuid,last_answered_at timestamptz,
      answered_count int,appearances_count int,correct_count int,last_seen_at timestamptz,next_review_at timestamptz);
    GRANT SELECT ON public.question_statistics TO authenticated;
    CREATE FUNCTION public.get_learning_stage_progress() RETURNS TABLE(topic_id uuid,consolidation_unlocked boolean,tribunal_unlocked boolean)
      LANGUAGE sql STABLE SET search_path=pg_catalog AS $$SELECT id,true,true FROM public.topics$$;
    CREATE TABLE public.test_question_selection(user_id uuid,test_id uuid,question_id uuid,selection_order int,
      selection_group text,selection_reason text,base_weight numeric,final_weight numeric,
      was_in_previous_test bool,overlap_exception bool,algorithm_version text,selection_concept_id uuid,retention_checkpoint_days int);
    GRANT SELECT, INSERT ON public.test_question_selection TO authenticated;
    GRANT SELECT ON public.topics TO authenticated;
    CREATE TABLE public.active_failed_questions(user_id uuid,question_id uuid);
    CREATE TABLE public.active_doubt_questions(user_id uuid,question_id uuid);
    GRANT SELECT ON public.questions,public.active_failed_questions,public.active_doubt_questions,public.profiles,public.oppositions TO authenticated;
    CREATE FUNCTION public.current_active_opposition_id() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS
      $$ SELECT active_opposition_id FROM public.profiles WHERE id=auth.uid() $$;
    ALTER TABLE public.tests ALTER COLUMN opposition_id SET DEFAULT public.current_active_opposition_id();
    CREATE TABLE public.test_answers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,
      test_id uuid NOT NULL,question_id uuid NOT NULL,orden integer NOT NULL,respuesta_usuario text,correcta boolean,
      FOREIGN KEY(test_id,user_id) REFERENCES public.tests(id,user_id) ON DELETE CASCADE,
      UNIQUE(test_id,question_id),UNIQUE(test_id,orden));
    ALTER TABLE public.tests ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.test_answers ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tests_own ON public.tests FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    CREATE POLICY answers_own ON public.test_answers FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.tests TO authenticated;
    GRANT SELECT,INSERT ON public.test_answers TO authenticated;
    GRANT UPDATE(respuesta_usuario,correcta) ON public.test_answers TO authenticated;
    CREATE TABLE public.guest_evaluation_imports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid);
    GRANT INSERT ON public.guest_evaluation_imports TO authenticated;
  `);
  await owner.query(
    "INSERT INTO public.oppositions VALUES($1,'auxiliar-administrativo-sms'),($2,'otra')",
    [aux, other],
  );
  const modes = [
    "mezcladas",
    "nivel_consolidacion",
    "multitema_nuevas",
    "niveles_mezclados_mezcladas",
    "multitema_niveles_mezclados_falladas",
    "tests_first_concepts",
    "v4_concept_check",
    "simulacro",
  ];
  const formatLearners = modes.map((_, i) => id(30 + i));
  const realConstructorLearners = [70, 71, 72, 73, 74, 75, 76].map(id);
  for (const who of [
    off,
    guest,
    unconfirmed,
    outsider,
    mixed,
    parallel,
    downgraded,
    conceptLearner,
    examLearner,
    ...formatLearners,
    ...realConstructorLearners,
  ]) {
    await owner.query(
      "INSERT INTO auth.users VALUES($1,CASE WHEN $2 THEN NULL ELSE clock_timestamp() END,$3)",
      [who, who === unconfirmed, who === guest],
    );
    await owner.query("INSERT INTO public.profiles VALUES($1,$2)", [
      who,
      who === outsider ? other : aux,
    ]);
    await owner.query(
      "INSERT INTO public.user_oppositions SELECT id,active_opposition_id FROM public.profiles WHERE id=$1",
      [who],
    );
  }
  for (const file of [
    "ELI25-trial-contract.REVIEW.sql",
    "../eli25-free20/ELI25-free20-recuperado.REVIEW.sql",
    "../eli25-manual-atomic/ELI25-manual-atomic.REVIEW.sql",
    "ELI25-first-training.REVIEW.sql",
  ])
    await owner.query(await readFile(new URL(file, import.meta.url), "utf8"));
  await owner.query("INSERT INTO public.topics VALUES($1,$2,1),($3,$4,1)", [
    id(900),
    aux,
    id(901),
    other,
  ]);
  const qs = ids(1000, 220);
  async function readConstructor(filename, name, end) {
    const source = await readFile(
      new URL("../../../supabase/migrations/" + filename, import.meta.url),
      "utf8",
    );
    const start = source.indexOf("CREATE OR REPLACE FUNCTION " + name + "(");
    assert.ok(start >= 0, name);
    const stop = source.indexOf(end, start);
    assert.ok(stop > start, name);
    return source.slice(start, stop + end.length);
  }
  async function loadConstructor(filename, name, end, signature) {
    const qualified = "public." + name;
    await owner.query(await readConstructor(filename, qualified, end));
    await owner.query("REVOKE ALL ON FUNCTION " + qualified + signature + " FROM PUBLIC,anon");
    await owner.query("GRANT EXECUTE ON FUNCTION " + qualified + signature + " TO authenticated");
  }
  const shared = "20260822103000_shared_catalog_v2_rpc_fix.sql";
  for (const [name, signature] of [
    ["create_exam_simulation", "(integer,integer)"],
    ["create_smart_test", "(uuid,uuid[],public.dificultad_enum[],integer)"],
    ["create_level_test", "(uuid,text,integer,boolean,uuid[],public.dificultad_enum[])"],
    ["create_multi_topic_test", "(uuid[],text,text,integer,boolean)"],
    ["create_mixed_stage_test", "(uuid[],text,integer,uuid[])"],
  ])
    await loadConstructor(shared, name, "$$;", signature);
  await loadConstructor(
    "20260911103000_eli98_tests_first_results_weak_points.sql",
    "create_tests_first_concept_test",
    "$function$;",
    "(uuid[],integer)",
  );

  const guided = "20260819011500_v4_concept_check_creator.sql";
  const standard = await readConstructor(guided, "private.create_v4_concept_check", "$$;");
  await owner.query(
    standard.replace(
      "FUNCTION private.create_v4_concept_check(",
      "FUNCTION private.create_v4_concept_check_standard(",
    ),
  );
  await owner.query(
    await readConstructor(
      "20260820004519_v4_source_limited_checks.sql",
      "private.create_v4_source_limited_concept_check",
      "$$;",
    ),
  );
  await owner.query(
    await readConstructor(
      "20260820133006_v4_standard_concept_check_router_fix.sql",
      "private.create_v4_concept_check",
      "$$;",
    ),
  );
  await loadConstructor(guided, "create_v4_concept_check", "$$;", "(uuid,integer,text)");

  await owner.query(
    "INSERT INTO public.questions(id,opposition_id,activa,topic_id) SELECT q,$1,true,$3 FROM unnest($2::uuid[]) q",
    [aux, qs, id(900)],
  );
  await owner.query(
    "INSERT INTO public.questions(id,opposition_id,activa,topic_id) VALUES($1,$2,true,$3)",
    [id(950), other, id(901)],
  );
  const state = async (c) =>
    (await c.query("SELECT * FROM public.eli25_get_premium_trial()")).rows[0];
  const manual = async (c, request, questions) =>
    (
      await c.query(
        "SELECT public.eli25_create_manual_practice($1,$2,'nuevas','aprendizaje',false) AS saved",
        [request, questions],
      )
    ).rows[0].saved;
  const header = async (c, who, test, mode, count, op = aux) =>
    c.query(
      "INSERT INTO public.tests(id,user_id,opposition_id,tipo,numero_preguntas,sin_responder) VALUES($1,$2,$3,$4,$5,$5)",
      [test, who, op, mode, count],
    );
  const allocate = async (c, who, test, questions) =>
    c.query(
      `INSERT INTO public.test_answers(user_id,test_id,orden,question_id)
      SELECT $1,$2,ord,q FROM unnest($3::uuid[]) WITH ORDINALITY AS x(q,ord)`,
      [who, test, questions],
    );
  async function checkExpiryDuringTraining() {
    await owner.query(`
      ALTER TABLE public.tests ADD COLUMN aciertos int, ADD COLUMN fallos int,
        ADD COLUMN porcentaje numeric;
      ALTER TABLE public.questions ADD COLUMN respuesta_correcta text NOT NULL DEFAULT 'a';
      ALTER TABLE public.test_answers ADD COLUMN marked_doubt bool NOT NULL DEFAULT false;
      ALTER TABLE public.question_statistics ADD COLUMN incorrect_count int,
        ADD COLUMN doubt_count int, ADD COLUMN current_correct_streak int,
        ADD COLUMN current_incorrect_streak int, ADD COLUMN last_correct_at timestamptz,
        ADD COLUMN last_incorrect_at timestamptz, ADD COLUMN last_doubted_at timestamptz,
        ADD COLUMN updated_at timestamptz, ADD COLUMN retention_level smallint NOT NULL DEFAULT 0,
        ADD UNIQUE(user_id, question_id);
      UPDATE oponexus_trial.first_training_rollout SET enabled=true;
      UPDATE oponexus_trial.free_quota_rollout SET enabled=true;
    `);
    await loadConstructor(
      "20260723181139_retention_v1.sql", "calculate_retention_state", "$$;",
      "(smallint,timestamptz,boolean,boolean,timestamptz)",
    );
    await loadConstructor(
      "20260802130000_v3_2_initial_recommendation.sql", "complete_test", "$$;", "(uuid)",
    );
    await owner.query(`
      ALTER FUNCTION public.complete_test(uuid) SECURITY DEFINER;
      ALTER FUNCTION public.complete_test(uuid) SET search_path = public, pg_temp;
    `);
    const current = await user(examLearner);
    const anotherSession = await user(examLearner);
    const otherLearner = await user(conceptLearner);
    const initialTest = id(305);
    const training = id(306);
    await manual(current, initialTest, qs.slice(0, 3));
    const finalize = async (client, test) =>
      (await client.query("SELECT * FROM public.complete_test($1)", [test])).rows[0];
    const answer = (test, order) => current.query(
      "UPDATE public.test_answers SET respuesta_usuario='a' WHERE test_id=$1 AND orden=$2",
      [test, order],
    );
    await answer(initialTest, 1);
    // Keep an old completed record and a test already running on the same connection.
    const old = await finalize(current, initialTest);
    await manual(current, training, qs.slice(3, 34));
    await answer(training, 1);
    assert.equal((await state(current)).is_active, true);
    assert.equal((await quota(current)).remaining, null);
    assert.equal(
      (await current.query("SELECT completado FROM public.tests WHERE id=$1", [training])).rows[0].completado,
      false,
    );
    // Move the fixture clock boundary rather than waiting seven days. The account,
    // database connection, draft answers, and already allocated questions stay put.
    await owner.query(`
      UPDATE oponexus_trial.activations
      SET started_at=statement_timestamp()-interval '168 hours 1 minute',
          expires_at=statement_timestamp()-interval '1 minute'
      WHERE user_id=$1
    `, [examLearner]);
    assert.equal((await state(current)).is_active, false);
    assert.equal((await quota(current)).remaining, 20);
    await answer(training, 2);
    const results = await Promise.all([finalize(current, training), finalize(anotherSession, training)]);
    assert.deepEqual(results[0], results[1]);
    assert.equal(results[0].aciertos, 2);
    assert.equal(results[0].sin_responder, 29);
    assert.deepEqual(await finalize(current, initialTest), old);
    await assert.rejects(finalize(otherLearner, training), /Test not found/);
    const stats = (await owner.query(`
      SELECT count(*)::int AS questions, sum(appearances_count)::int AS appearances,
             sum(answered_count)::int AS answered
      FROM public.question_statistics WHERE user_id=$1
    `, [examLearner])).rows[0];
    assert.deepEqual(stats, { questions: 34, appearances: 34, answered: 3 });
    assert.equal((await quota(current)).remaining, 20);
    await assert.rejects(current.query("SELECT * FROM public.eli25_trial_simulation_analysis()"), { code: "42501" });
    await assert.rejects(manual(current, id(307), qs.slice(34, 55)), /OPONEXUS_FREE_DAILY_LIMIT/);
    assert.equal((await quota(current)).remaining, 20);
    assert.equal((await current.query("SELECT count(*)::int AS n FROM public.tests WHERE id=$1", [id(307)])).rows[0].n, 0);
    await manual(current, id(308), qs.slice(34, 54));
    assert.equal((await quota(current)).remaining, 0);
    assert.equal((await state(current)).is_active, false);
    console.log("PASS expiry during open practice: two answers survive; completion retried concurrently counts once; prior result unchanged; no retrocharge; analysis locked; next Free test limited");
  }
  if (expiryOnly) {
    await checkExpiryDuringTraining();
    break fixture;
  }
  const disabled = await user(off),
    g = await user(guest),
    u = await user(unconfirmed),
    o = await user(outsider);
  const c = await user(mixed),
    x = await user(parallel),
    y = await user(parallel),
    d = await user(downgraded);
  assert.deepEqual(await state(disabled), {
    started_at: null,
    expires_at: null,
    is_active: false,
    can_start: false,
  });
  await manual(disabled, id(200), qs.slice(0, 3));
  assert.equal((await state(disabled)).started_at, null);
  assert.equal(
    (await owner.query("SELECT enabled FROM oponexus_trial.free_quota_rollout")).rows[0].enabled,
    false,
  );
  assert.equal(
    (await owner.query("SELECT to_regprocedure('public.eli25_start_premium_trial()') AS manual"))
      .rows[0].manual,
    null,
  );
  const a = cluster.getPgClient();
  await a.connect();
  clients.push(a);
  await a.query("SET ROLE anon");
  await assert.rejects(a.query("SELECT * FROM public.eli25_get_premium_trial()"), {
    code: "42501",
  });
  await assert.rejects(c.query("SELECT * FROM oponexus_trial.activations"), { code: "42501" });
  await assert.rejects(c.query("UPDATE oponexus_trial.first_training_rollout SET enabled=true"), {
    code: "42501",
  });
  await assert.rejects(
    c.query("INSERT INTO oponexus_trial.activations VALUES($1,now(),now()+interval '168 hours')", [
      mixed,
    ]),
    { code: "42501" },
  );
  await assert.rejects(c.query("SELECT * FROM public.eli25_trial_simulation_analysis()"), {
    code: "42501",
  });
  console.log(
    "PASS installation disabled; read only for authenticated account; no standalone activation",
  );

  await owner.query("UPDATE oponexus_trial.first_training_rollout SET enabled=true");
  assert.equal((await state(c)).can_start, true);
  await c.query("INSERT INTO public.guest_evaluation_imports(user_id) VALUES($1)", [mixed]);
  await header(c, mixed, id(204), "nuevas", 2); // header alone
  assert.equal((await state(c)).started_at, null);
  await allocate(c, mixed, id(204), qs.slice(0, 1)); // incomplete
  await header(c, mixed, id(205), "guest_diagnostic", 1);
  await allocate(c, mixed, id(205), qs.slice(0, 1));
  assert.equal((await state(c)).started_at, null);
  for (const [client, who, tid, op, q] of [
    [g, guest, 206, aux, qs[0]],
    [u, unconfirmed, 207, aux, qs[0]],
    [o, outsider, 208, other, id(950)],
  ]) {
    await header(client, who, id(tid), "nuevas", 1, op);
    await allocate(client, who, id(tid), [q]);
    assert.equal(await state(client), undefined);
  }
  await assert.rejects(manual(c, id(210), [qs[1], qs[1]]), /OPONEXUS_MANUAL_SELECTION_INVALID/);
  assert.equal((await state(c)).started_at, null);
  await c.query("BEGIN");
  await manual(c, id(211), qs.slice(1, 5));
  assert.equal((await state(c)).is_active, true);
  await c.query("ROLLBACK");
  assert.equal((await state(c)).started_at, null);
  assert.equal(
    (await c.query("SELECT count(*)::int AS n FROM public.tests WHERE id=$1", [id(211)])).rows[0].n,
    0,
  );
  console.log(
    "PASS no start on guest import, invalid/incomplete practice, excluded catalog or rollback",
  );

  // Test composition with the cap, only in the disposable database.
  await owner.query("UPDATE oponexus_trial.free_quota_rollout SET enabled=true");
  assert.equal((await quota(c)).remaining, 20);
  assert.equal(await manual(c, id(212), qs.slice(1, 32)), id(212));
  let initial = await state(c);
  assert.equal(initial.is_active, true);
  assert.equal(initial.expires_at - initial.started_at, 168 * 60 * 60 * 1000);
  assert.equal((await quota(c)).remaining, null);
  assert.equal(await manual(c, id(212), qs.slice(1, 32)), id(212));
  assert.deepEqual(await state(c), initial);
  console.log(
    "PASS actual manual RPC with 31 new questions: activation before quota, retry preserves the deadline",
  );

  await Promise.all([manual(x, id(213), qs.slice(0, 10)), manual(y, id(214), qs.slice(10, 20))]);
  const timestamps = await Promise.all([state(x), state(y)]);
  assert.deepEqual(timestamps[0], timestamps[1]);
  assert.equal(
    (
      await owner.query(
        "SELECT count(*)::int AS n FROM oponexus_trial.activations WHERE user_id=$1",
        [parallel],
      )
    ).rows[0].n,
    1,
  );
  console.log("PASS concurrent first allocations produce one 168-hour trial");

  for (const [i, mode] of modes.entries()) {
    const client = await user(formatLearners[i]),
      tid = id(220 + i);
    await client.query("BEGIN");
    await header(client, formatLearners[i], tid, mode, 2);
    assert.equal((await state(client)).started_at, null);
    await allocate(client, formatLearners[i], tid, qs.slice(0, 2));
    await client.query("COMMIT");
    assert.equal((await state(client)).is_active, true, mode);
    if (mode === "simulacro") {
      await client.query(
        "UPDATE public.test_answers SET correcta=false,respuesta_usuario='B' WHERE test_id=$1 AND orden=1",
        [tid],
      );
      await owner.query(
        "UPDATE public.tests SET completado=true,fecha_finalizacion=clock_timestamp() WHERE id=$1",
        [tid],
      );
      assert.deepEqual(
        (await client.query("SELECT * FROM public.eli25_trial_simulation_analysis()")).rows,
        [{ topic_number: 1, answered: 1, mistakes: 1 }],
      );
      assert.deepEqual(
        (await c.query("SELECT * FROM public.eli25_trial_simulation_analysis()")).rows,
        [],
      );
    }
  }
  console.log(
    "PASS complete allocation batches in all audited formats + same-account simulation analysis",
  );

  const exam = await user(examLearner),
    concept = await user(conceptLearner),
    conceptId = id(777);
  await owner.query("INSERT INTO public.concepts(id,opposition_id,active) VALUES($1,$2,true)", [
    conceptId,
    aux,
  ]);
  await owner.query(
    "INSERT INTO public.question_concepts SELECT $1,id,$2,'primary' FROM public.questions WHERE opposition_id=$2",
    [conceptId, aux],
  );
  const conceptTest = (
    await concept.query("SELECT * FROM public.create_tests_first_concept_test(ARRAY[$1::uuid],5)", [
      conceptId,
    ])
  ).rows[0];
  assert.equal(conceptTest.selected_count, 5);
  assert.equal((await state(concept)).is_active, true);
  const examTest = (await exam.query("SELECT * FROM public.create_exam_simulation(120,90)"))
    .rows[0];
  assert.equal(examTest.selected_count, 120);
  assert.equal((await state(exam)).is_active, true);
  assert.equal((await quota(exam)).remaining, null);
  console.log(
    "PASS real Hoy concept constructor and real 120-question simulation from repository SQL",
  );

  await owner.query("INSERT INTO public.topics VALUES($1,$2,2)", [id(902), aux]);
  await owner.query("UPDATE public.questions SET topic_id=$1 WHERE id=ANY($2)", [
    id(902),
    qs.slice(110),
  ]);
  const starts = [
    ["SELECT * FROM public.create_smart_test($1,p_question_count=>5)", [id(900)]],
    ["SELECT * FROM public.create_level_test($1,'aprendizaje',5)", [id(900)]],
    [
      "SELECT * FROM public.create_multi_topic_test($1,'aprendizaje','nuevas',6)",
      [[id(900), id(902)]],
    ],
    ["SELECT * FROM public.create_mixed_stage_test($1,'mezcladas',5)", [[id(900)]]],
    ["SELECT * FROM public.create_mixed_stage_test($1,'nuevas',6)", [[id(900), id(902)]]],
  ];
  for (const [i, [sql, params]] of starts.entries()) {
    const client = await user(realConstructorLearners[i]);
    const training = (await client.query(sql, params)).rows[0];
    assert.ok(training.selected_count >= 5);
    assert.equal((await state(client)).is_active, true, sql);
  }
  console.log(
    "PASS exact repository SQL: smart, level, multi-topic, mixed single and mixed multi-topic",
  );

  const sourceLimited = id(778);
  await owner.query(
    "INSERT INTO public.concepts(id,opposition_id,active,source_capacity_status,source_supported_ceiling) VALUES($1,$2,true,'source_limited',2)",
    [sourceLimited, aux],
  );
  await owner.query(
    "INSERT INTO public.question_concepts SELECT $1,id,$2,'primary' FROM public.questions WHERE id=ANY($3)",
    [sourceLimited, aux, qs.slice(0, 2)],
  );
  for (const [i, guidedConcept] of [conceptId, sourceLimited].entries()) {
    const who = realConstructorLearners[i + 5];
    const client = await user(who);
    await owner.query(
      "INSERT INTO public.user_concept_mastery VALUES($1,$2,$3,'seen',false,NULL,0)",
      [who, aux, guidedConcept],
    );
    const training = (
      await client.query("SELECT * FROM public.create_v4_concept_check($1,2,'verify')", [
        guidedConcept,
      ])
    ).rows[0];
    assert.equal(training.selected_count, 2);
    assert.equal((await state(client)).is_active, true);
  }
  console.log(
    "PASS exact guided check routes for standard and source-limited concepts with fixture mastery",
  );

  await owner.query(
    "INSERT INTO oponexus_trial.activations VALUES($1,statement_timestamp()-interval '169 hours',statement_timestamp()-interval '1 hour')",
    [downgraded],
  );
  const before = await state(d);
  assert.equal(before.is_active, false);
  assert.equal((await quota(d)).remaining, 20);
  await assert.rejects(manual(d, id(240), qs.slice(1, 22)), /OPONEXUS_FREE_DAILY_LIMIT/);
  await manual(d, id(241), qs.slice(1, 21));
  assert.equal((await quota(d)).remaining, 0);
  assert.deepEqual(await state(d), before);
  await assert.rejects(d.query("SELECT * FROM public.eli25_trial_simulation_analysis()"), {
    code: "42501",
  });
  assert.deepEqual(await state(c), initial);
  console.log(
    "PASS expired trial cannot restart; Free applies while preserving prior trial and account isolation",
  );
} finally {
  for (const c of clients) await c.end();
  if (owner) await owner.end();
  if (started) await cluster.stop();
  await rm(tmp, { recursive: true, force: true });
}
