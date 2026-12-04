import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {pathToFileURL} from "node:url";
const testDeps = process.env.ELI25_PG_TEST_DEPS;
const require = createRequire(testDeps ? pathToFileURL(join(testDeps, "package.json")) : import.meta.url);
const packagePath = require.resolve("embedded-postgres");
const {default:EmbeddedPostgres}=await import(pathToFileURL(packagePath));
const tmp=await mkdtemp(join(tmpdir(),"eli25-manual-atomic-"));
const cluster=new EmbeddedPostgres({databaseDir:join(tmp,"pg"),user:"postgres",
  password:randomBytes(24).toString("base64url"),port:17961,persistent:false,autoRehydrateSymlinks:true,
  postgresFlags:["-h","127.0.0.1","-c","unix_socket_directories="],onLog:()=>{},onError:console.error});
const id=(n)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [aux,other,free,mixed,premium,parallel,guest,outsider]=[1,2,11,12,13,14,15,16].map(id);
const ids=(start,count)=>Array.from({length:count},(_,i)=>id(start+i));
let owner,started=false;
const clients=[];
async function user(who) {
  const c=cluster.getPgClient(); await c.connect(); clients.push(c);
  await c.query("SET ROLE authenticated");
  await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[who]);
  return c;
}
async function quota(c){return (await c.query("SELECT * FROM public.eli25_get_free_quota()")).rows[0];}
async function allocate(c,who,questions,op=aux){
  return (await c.query(`WITH t AS (INSERT INTO public.tests(user_id,opposition_id) VALUES ($1,$2) RETURNING id,user_id)
    INSERT INTO public.test_answers(user_id,test_id,orden,question_id)
    SELECT t.user_id,t.id,q.ord,q.question_id FROM t CROSS JOIN unnest($3::uuid[]) WITH ORDINALITY AS q(question_id,ord)
    RETURNING test_id`,[who,op,questions])).rows[0].test_id;
}
try{
  await cluster.initialise();await cluster.start();started=true;
  owner=cluster.getPgClient();await owner.connect();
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
      sin_responder int NOT NULL DEFAULT 0, UNIQUE(id,user_id));
    CREATE TABLE public.questions(id uuid PRIMARY KEY,opposition_id uuid NOT NULL,activa bool NOT NULL);
    CREATE TABLE public.active_failed_questions(user_id uuid,question_id uuid);
    CREATE TABLE public.active_doubt_questions(user_id uuid,question_id uuid);
    GRANT SELECT ON public.questions,public.active_failed_questions,public.active_doubt_questions,public.profiles,public.oppositions TO authenticated;
    CREATE FUNCTION public.current_active_opposition_id() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS
      $$ SELECT active_opposition_id FROM public.profiles WHERE id=auth.uid() $$;
    CREATE TABLE public.test_answers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,
      test_id uuid NOT NULL,question_id uuid NOT NULL,orden integer NOT NULL,respuesta_usuario text,correcta boolean,
      FOREIGN KEY(test_id,user_id) REFERENCES public.tests(id,user_id) ON DELETE CASCADE,
      UNIQUE(test_id,question_id),UNIQUE(test_id,orden));
    ALTER TABLE public.tests ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.test_answers ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tests_own ON public.tests FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    CREATE POLICY answers_own ON public.test_answers FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    GRANT SELECT,INSERT,DELETE ON public.tests TO authenticated;
    GRANT SELECT,INSERT ON public.test_answers TO authenticated;
    GRANT UPDATE(respuesta_usuario,correcta) ON public.test_answers TO authenticated;
    CREATE TABLE public.guest_evaluation_imports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid);
    GRANT INSERT ON public.guest_evaluation_imports TO authenticated;
  `);
  await owner.query("INSERT INTO public.oppositions VALUES($1,'auxiliar-administrativo-sms'),($2,'otra')",[aux,other]);
  for(const who of [free,mixed,premium,parallel,guest,outsider]){
    await owner.query("INSERT INTO auth.users VALUES($1,clock_timestamp(),$2)",[who,who===guest]);
    await owner.query("INSERT INTO public.profiles VALUES($1,$2)",[who,who===outsider?other:aux]);
    await owner.query("INSERT INTO public.user_oppositions SELECT id,active_opposition_id FROM public.profiles WHERE id=$1",[who]);
  }
  for(const file of ["../eli25-free20/trial-schema-fixture.sql","../eli25-free20/ELI25-free20-recuperado.REVIEW.sql","ELI25-manual-atomic.REVIEW.sql"])
    await owner.query(await readFile(new URL(file,import.meta.url),"utf8"));

  const f=await user(free), m=await user(mixed), x=await user(parallel), y=await user(parallel);
  const old=ids(100,15), fresh=ids(300,8), start=ids(400,12), a=ids(600,12), b=ids(700,12);
  for (const q of [...old,...fresh,...start,...a,...b,id(308),id(801),id(802)])
    await owner.query("INSERT INTO public.questions VALUES($1,$2,true)",[q,aux]);
  await owner.query("INSERT INTO public.questions VALUES($1,$2,false)",[id(803),aux]);
  await owner.query("INSERT INTO public.questions VALUES($1,$2,true)",[id(804),other]);
  const manual=async (c,request,questions,mode="nuevas") => (await c.query(
    "SELECT public.eli25_create_manual_practice($1,$2::uuid[],$3,'aprendizaje',false) AS saved",
    [request,questions,mode])).rows[0].saved;
  const legacy=await allocate(m,mixed,old);
  await owner.query("UPDATE oponexus_trial.free_quota_rollout SET enabled=true");
  const existing=await manual(m,id(40),start);
  assert.equal(existing,id(40));
  assert.equal((await quota(m)).remaining,8);

  const rejected=id(41);
  await assert.rejects(manual(m,rejected,[...old,...fresh,id(308)]),/OPONEXUS_FREE_DAILY_LIMIT/);
  assert.equal((await quota(m)).remaining,8);
  assert.equal((await m.query("SELECT count(*)::int AS n FROM public.tests WHERE id=$1",[rejected])).rows[0].n,0);
  assert.equal((await m.query("SELECT count(*)::int AS n FROM public.test_answers WHERE test_id=$1",[rejected])).rows[0].n,0);
  const mixedIds=[...old,...fresh];
  const saved=id(42);
  assert.equal(await manual(m,saved,mixedIds),saved);
  assert.equal((await quota(m)).remaining,0);
  assert.deepEqual((await m.query("SELECT question_id FROM public.test_answers WHERE test_id=$1 ORDER BY orden",[saved])).rows.map(r=>r.question_id),mixedIds);
  assert.deepEqual((await m.query("SELECT id,numero_preguntas,sin_responder FROM public.tests WHERE id=$1",[saved])).rows,
    [{id:saved,numero_preguntas:23,sin_responder:23}]);
  assert.equal((await m.query("SELECT count(*)::int AS n FROM public.test_answers WHERE test_id=$1",[legacy])).rows[0].n,15);
  assert.equal(await manual(m,saved,mixedIds),saved,"lost response or replay returns original test");
  assert.equal((await quota(m)).remaining,0);
  await assert.rejects(manual(m,saved,[...mixedIds].reverse()),/OPONEXUS_MANUAL_REQUEST_MISMATCH/);
  console.log("PASS manual: 23 mixtas con 8 nuevas se guardan en orden, 24 con 9 nuevas no dejan cabecera ni respuestas; historial previo y saldo intactos.");

  const double=id(43);
  const duplicates=await Promise.all([manual(x,double,a),manual(y,double,a)]);
  assert.deepEqual(duplicates,[double,double]);
  assert.equal((await quota(x)).remaining,8);
  const two=await Promise.allSettled([manual(x,id(44),b.slice(0,8)),manual(y,id(45),b.slice(4,12))]);
  assert.equal(two.filter(i=>i.status==="fulfilled").length,1);
  assert.equal((await quota(x)).remaining,0);
  assert.equal((await x.query("SELECT count(*)::int AS n FROM public.tests")).rows[0].n,2);
  assert.equal((await x.query("SELECT count(*)::int AS n FROM public.test_answers")).rows[0].n,20);
  console.log("PASS manual: doble envío mismo ID crea una fila; carreras con solicitudes distintas no superan el presupuesto.");

  await assert.rejects(manual(f,id(46),[id(801),id(801)]),/OPONEXUS_MANUAL_SELECTION_INVALID/);
  await assert.rejects(manual(f,id(46),[id(803)]),/OPONEXUS_MANUAL_SELECTION_INVALID/);
  await assert.rejects(manual(f,id(46),[id(804)]),/OPONEXUS_MANUAL_SELECTION_INVALID/);
  assert.equal((await quota(f)).remaining,20);
  const first=await manual(f,id(47),[id(801),id(802)]);
  await f.query("UPDATE public.test_answers SET correcta=false,respuesta_usuario='B' WHERE test_id=$1",[first]);
  await owner.query("INSERT INTO public.active_failed_questions VALUES ($1,$2)",[free,id(801)]);
  await owner.query("INSERT INTO public.active_doubt_questions VALUES ($1,$2)",[free,id(802)]);
  await assert.rejects(manual(f,id(48),[id(801)],"nuevas"),/OPONEXUS_MANUAL_SELECTION_INVALID/);
  assert.equal(await manual(f,id(48),[id(801)],"falladas"),id(48));
  assert.equal(await manual(f,id(49),[id(802)],"dudas"),id(49));
  await assert.rejects(manual(f,id(50),[id(802)],"falladas"),/OPONEXUS_MANUAL_SELECTION_INVALID/);
  assert.equal((await quota(f)).remaining,18);
  assert.deepEqual((await f.query("SELECT correcta,respuesta_usuario FROM public.test_answers WHERE test_id=$1 ORDER BY orden",[first])).rows,
    [{correcta:false,respuesta_usuario:"B"},{correcta:false,respuesta_usuario:"B"}]);
  console.log("PASS manual: modos gobernados revalidados, repaso no debita, respuestas antiguas se mantienen.");
} finally {
  for(const c of clients)await c.end();
  if(owner)await owner.end();
  if(started)await cluster.stop();
  await rm(tmp,{recursive:true,force:true});
}
