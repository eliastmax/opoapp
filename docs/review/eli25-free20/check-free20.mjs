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
const tmp=await mkdtemp(join(tmpdir(),"eli25-free20-"));
const cluster=new EmbeddedPostgres({databaseDir:join(tmp,"pg"),user:"postgres",
  password:randomBytes(24).toString("base64url"),port:17960,persistent:false,autoRehydrateSymlinks:true,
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
      opposition_id uuid NOT NULL REFERENCES public.oppositions, UNIQUE(id,user_id));
    CREATE TABLE public.test_answers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,
      test_id uuid NOT NULL,question_id uuid NOT NULL,orden integer NOT NULL,respuesta_usuario text,
      FOREIGN KEY(test_id,user_id) REFERENCES public.tests(id,user_id) ON DELETE CASCADE,
      UNIQUE(test_id,question_id),UNIQUE(test_id,orden));
    ALTER TABLE public.tests ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.test_answers ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tests_own ON public.tests FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    CREATE POLICY answers_own ON public.test_answers FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    GRANT SELECT,INSERT,DELETE ON public.tests TO authenticated;
    GRANT SELECT,INSERT ON public.test_answers TO authenticated;
    GRANT UPDATE(respuesta_usuario) ON public.test_answers TO authenticated;
    CREATE TABLE public.guest_evaluation_imports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid);
    GRANT INSERT ON public.guest_evaluation_imports TO authenticated;
  `);
  await owner.query("INSERT INTO public.oppositions VALUES($1,'auxiliar-administrativo-sms'),($2,'otra')",[aux,other]);
  for(const who of [free,mixed,premium,parallel,guest,outsider]){
    await owner.query("INSERT INTO auth.users VALUES($1,clock_timestamp(),$2)",[who,who===guest]);
    await owner.query("INSERT INTO public.profiles VALUES($1,$2)",[who,who===outsider?other:aux]);
    await owner.query("INSERT INTO public.user_oppositions SELECT id,active_opposition_id FROM public.profiles WHERE id=$1",[who]);
  }
  for(const file of ["trial-schema-fixture.sql","ELI25-free20-recuperado.REVIEW.sql"])
    await owner.query(await readFile(new URL(file,import.meta.url),"utf8"));
  const f=await user(free), m=await user(mixed), p=await user(premium), x=await user(parallel), y=await user(parallel),
      g=await user(guest), otherSession=await user(outsider);
  const old=ids(100,15), fresh=ids(300,8);
  assert.equal(await quota(m),undefined);
  await allocate(m,mixed,old);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM oponexus_trial.free_seen_questions")).rows[0].n,0);
  await owner.query("UPDATE oponexus_trial.free_quota_rollout SET enabled=true");
  assert.equal((await quota(f)).remaining,20);
  assert.equal(await quota(g),undefined);
  assert.equal(await quota(otherSession),undefined);
  await allocate(otherSession,outsider,ids(500,25),other);
  await f.query("INSERT INTO public.guest_evaluation_imports(user_id) VALUES ($1)",[free]);
  assert.equal((await quota(f)).remaining,20);
  await assert.rejects(allocate(f,free,ids(200,21)),/OPONEXUS_FREE_DAILY_LIMIT/);
  assert.equal((await f.query("SELECT count(*)::int AS n FROM public.tests")).rows[0].n,0);
  const initial=ids(200,20);
  const first=await allocate(f,free,initial);
  await f.query("UPDATE public.test_answers SET respuesta_usuario='A' WHERE test_id=$1",[first]);
  await allocate(f,free,initial);
  assert.equal((await quota(f)).remaining,0);
  await f.query("DELETE FROM public.tests WHERE user_id=$1",[free]);
  await allocate(f,free,initial);
  assert.equal((await quota(f)).remaining,0);
  await assert.rejects(f.query("SELECT * FROM oponexus_trial.free_seen_questions"),{code:"42501"});
  console.log("PASS: instalado apagado, 20/21, respuestas y repetición no debitan; evaluación y otra oposición separadas.");

  await allocate(m,mixed,ids(400,12));
  assert.equal((await quota(m)).remaining,8);
  await assert.rejects(allocate(m,mixed,[...old,...fresh,id(308)]),/OPONEXUS_FREE_DAILY_LIMIT/);
  assert.equal((await quota(m)).remaining,8);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM oponexus_trial.free_seen_questions WHERE user_id=$1 AND question_id=ANY($2::uuid[])",[mixed,fresh])).rows[0].n,0);
  await allocate(m,mixed,[...old,...fresh]);
  assert.equal((await quota(m)).remaining,0);
  const races=await Promise.allSettled([allocate(x,parallel,ids(600,12)),allocate(y,parallel,ids(700,12))]);
  assert.equal(races.filter(r=>r.status==="fulfilled").length,1);
  assert.equal((await quota(x)).remaining,8);
  await Promise.all([allocate(x,parallel,[id(800)]),allocate(y,parallel,[id(800)])]);
  assert.equal((await quota(x)).remaining,7);
  console.log("PASS: mezcla 23/24 con saldo 8, reversión sin huella y dos carreras concurrentes.");

  await owner.query("INSERT INTO oponexus_trial.activations SELECT $1,t,t+interval '168 hours' FROM (SELECT clock_timestamp() AS t) q",[premium]);
  assert.equal((await quota(p)).remaining,null);
  await allocate(p,premium,ids(900,24));
  await owner.query("UPDATE oponexus_trial.activations SET started_at=started_at-interval '8 days',expires_at=expires_at-interval '8 days' WHERE user_id=$1",[premium]);
  assert.equal((await quota(p)).remaining,20);
  await allocate(p,premium,ids(900,24));
  assert.equal((await quota(p)).remaining,20);
  await owner.query("UPDATE oponexus_trial.free_daily_assignments SET madrid_day=madrid_day-1 WHERE user_id=$1",[free]);
  assert.equal((await quota(f)).remaining,20);
  const when=await owner.query(`SELECT oponexus_trial.free_quota_madrid_day(t)::text AS day
    FROM unnest($1::timestamptz[]) WITH ORDINALITY AS s(t,ord) ORDER BY ord`,[["2026-03-29T21:59:59Z","2026-03-29T22:00:00Z","2026-12-03T22:59:59Z","2026-12-03T23:00:00Z"]]);
  assert.deepEqual(when.rows.map(r=>r.day),["2026-03-29","2026-03-30","2026-12-03","2026-12-04"]);
  assert.ok((await quota(f)).resets_at instanceof Date);
  await owner.query("DELETE FROM auth.users WHERE id=$1",[mixed]);
  for(const t of ["free_seen_questions","free_daily_assignments"]){
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM oponexus_trial."+t+" WHERE user_id=$1",[mixed])).rows[0].n,0);
  }
  console.log("PASS: prueba vigente y vencida, medianoche Madrid en invierno y verano, borrado de cuenta limpia ambos registros.");
} finally {
  for(const c of clients)await c.end();
  if(owner)await owner.end();
  if(started)await cluster.stop();
  await rm(tmp,{recursive:true,force:true});
}
