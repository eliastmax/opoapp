import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const support = createRequire(pathToFileURL(join(process.env.ELI25_PG_TEST_DEPS, "package.json")));
const useWindowsDocker = process.env.ELI24_WINDOWS_DOCKER === "1";
if (useWindowsDocker && (process.platform !== "win32" || process.env.ELI24_FULLLOCAL !== "1")) {
  throw Error("El adaptador Docker solo admite la revisión integrada local en Windows.");
}
const {default:EmbeddedPostgres} = await (useWindowsDocker
  ? import("./docker-review-fixture.mjs")
  : import(pathToFileURL(support.resolve("embedded-postgres"))));
const tmp = await mkdtemp(join(tmpdir(),"eli24-guest-db-"));
const cluster = new EmbeddedPostgres({databaseDir:join(tmp,"pg"),user:"postgres",
  password:randomBytes(24).toString("base64url"), port:17942, persistent:false, autoRehydrateSymlinks:true,
  postgresFlags:["-h","127.0.0.1","-c","unix_socket_directories="],onLog:()=>{},onError:console.error});
const hash = n=> n.toString(16).padStart(64,"0");
const aux = "00000000-0000-4000-8000-000000000001";
const otherCatalog = "00000000-0000-4000-8000-000000000002";
const topic = "10000000-0000-4000-8000-000000000001";
const fallback = "10000000-0000-4000-8000-000000000002";
const notReady = "10000000-0000-4000-8000-000000000003";
const outside = "10000000-0000-4000-8000-000000000004";
const user = "20000000-0000-4000-8000-000000000001";
const another = "20000000-0000-4000-8000-000000000002";
const unconfirmed = "20000000-0000-4000-8000-000000000003";
const anon = "20000000-0000-4000-8000-000000000004";
const old = "20000000-0000-4000-8000-000000000005";
const release = hash(99);
let started=false,owner;
async function withService() {
  const c=cluster.getPgClient(); await c.connect(); await c.query("SET ROLE service_role"); return c;
}
async function guest(c,op,s,b={}) {
  const res = await c.query("SELECT public.eli24_guest($1,$2,$3) AS res",[op,s,b]);
  return res.rows[0].res;
}
async function addQuestion(t,n,level,id,dirt="") {
  const q = "40000000-0000-4000-8000-" + (id+1).toString().padStart(12,"0");
  const k = "30000000-0000-4000-8000-" + (id+1).toString().padStart(12,"0");
  const u = "50000000-0000-4000-8000-" + ((id%4)+1).toString().padStart(12,"0");
  await owner.query("INSERT INTO public.concepts (id,study_unit_id,title,topic_id,opposition_id) SELECT $1,$2,$3,id,opposition_id FROM public.topics WHERE id=$4",[k,u,"Concepto sintético "+id,t]);
  await owner.query(`INSERT INTO public.questions (id,opposition_id,topic_id,activa,pregunta,opcion_a,opcion_b,opcion_c,opcion_d,respuesta_correcta,explicacion,dificultad)
    SELECT $1,opposition_id,id,$6,$2,'Primera','Segunda','Tercera','Cuarta','A','Explicación sintética.',$3::public.dificultad_enum
    FROM public.topics WHERE id=$4 AND $5::text IS NOT NULL`,[q,dirt==="duplicate"?"  ¡Enunciado ficticio: 20!  ":"Enunciado ficticio "+id,level,t,id.toString(),dirt!=="inactive"]);
  await owner.query("INSERT INTO public.question_concepts SELECT id,$1,topic_id,opposition_id,'primary' FROM public.questions WHERE id=$2",[k,q]);
  if(dirt!=="unversioned") {
    await owner.query("INSERT INTO catalog_maintenance_private.auxiliar_v6_item(original_id,original_row,original_mappings) VALUES($1,'{}','[]')",[q]);
    await owner.query("INSERT INTO catalog_maintenance_private.auxiliar_v6_version(question_id,topic_id,primary_id,retired,original_id) VALUES($1,$2,$3,$4,$1)",[q,t,k,dirt==="retired"]);
  }
  await owner.query(`INSERT INTO eli24_guest_private.pool
    SELECT q.id,$1,q.topic_id,$2,
    CASE WHEN $4='stale' THEN repeat('0',64) ELSE eli24_guest_private.question_fingerprint(q,c) END
    FROM public.questions q JOIN public.question_concepts qc ON qc.question_id=q.id JOIN public.concepts c ON c.id=qc.concept_id WHERE q.id=$3`,[release,n,q,dirt]);
}
try {
  await cluster.initialise(); await cluster.start(); started=true;
  owner=cluster.getPgClient(); await owner.connect();
  const version=await owner.query("SHOW server_version");
  console.log("PostgreSQL "+version.rows[0].server_version);
  await owner.query(await readFile(new URL("./fixture-base.sql",import.meta.url),"utf8"));
  const v6 = await readFile(new URL("../../../../supabase/migrations/20261201161814_eli102_auxiliar_v6_catalog_release.sql",import.meta.url),"utf8");
  const v6Ddl = v6.replace(/\r\n/g,"\n").match(/CREATE TABLE catalog_maintenance_private\.auxiliar_v6_release \([\s\S]*?(?=\nCREATE FUNCTION catalog_maintenance_private\.v6_catalog_fields)/)?.[0];
  assert.ok(v6Ddl,"Exact V6 table definitions and grants from the migration required");
  await owner.query(v6Ddl);
  await owner.query("INSERT INTO public.oppositions(id,code) VALUES($1,'auxiliar-administrativo-sms'),($2,'other-catalog')",[aux,otherCatalog]);
  await owner.query("INSERT INTO public.topics VALUES($1,$5,1,'Tema ficticio 1'),($2,$5,2,'Tema ficticio 2'),($3,$5,3,'Tema ficticio todavía no habilitado'),($4,$6,1,'Fuera de alcance')",[topic,fallback,notReady,outside,aux,otherCatalog]);
  await owner.query("INSERT INTO catalog_maintenance_private.auxiliar_v6_release(fingerprint) VALUES($1)",[release]);
  const migration = new URL("./fixture-schema.sql",import.meta.url);
  await owner.query(await readFile(migration,"utf8"));
  if (process.argv.includes("--guest-retention")) {
    const permissions = await owner.query(`SELECT
      has_function_privilege('anon','public.eli24_guest(text,text,jsonb)','EXECUTE') AS anonymous,
      has_function_privilege('authenticated','public.eli24_guest(text,text,jsonb)','EXECUTE') AS authenticated,
      has_function_privilege('service_role','public.eli24_guest(text,text,jsonb)','EXECUTE') AS service`);
    assert.deepEqual(permissions.rows[0],{anonymous:false,authenticated:false,service:true});
    await owner.query("INSERT INTO auth.users(id,email_confirmed_at) VALUES($1,now())",[user]);
    await addQuestion(topic,1,"medio",0);
    await owner.query(`INSERT INTO eli24_guest_private.sessions
      (secret_hash,topic_id,created_at,expires_at,completed_at,identity_hash,claimed_user)
      SELECT lpad(to_hex(n),64,'0'),$1,now()-interval '170 hours',
        now()-interval '2 hours',now()-interval '169 hours',
        CASE WHEN n=1 THEN $2::text END,CASE WHEN n=1 THEN $3::uuid END
      FROM generate_series(1,1001) AS n`,[topic,hash(7000),user]);
    await owner.query(`INSERT INTO eli24_guest_private.sessions
      (secret_hash,topic_id,created_at,expires_at) VALUES ($1,$2,now(),now()+interval '168 hours')`,[hash(9000),topic]);
    await owner.query(`INSERT INTO eli24_guest_private.items(secret_hash,position,question_id,payload_fingerprint)
      SELECT $1,1,question_id,payload_fingerprint FROM eli24_guest_private.pool
      UNION ALL SELECT $2,1,question_id,payload_fingerprint FROM eli24_guest_private.pool`,[hash(1),hash(9000)]);
    await owner.query(`INSERT INTO eli24_guest_private.history(user_id,claimed_at,summary)
      VALUES($1,now(),'{"score":7,"total":10}')`,[user]);
    await owner.query(`INSERT INTO eli24_guest_private.rates VALUES
      (date_trunc('hour',now())-interval '2 hours','global',1),
      (date_trunc('hour',now()),'global',1)`);
    const service=await withService();
    const counts=async()=> (await owner.query(`SELECT
      (SELECT count(*)::int FROM eli24_guest_private.sessions) AS sessions,
      (SELECT count(*)::int FROM eli24_guest_private.items) AS items,
      (SELECT count(*)::int FROM eli24_guest_private.rates) AS rates`)).rows[0];
    try {
      assert.equal((await guest(service,"purge","")).status,"purged");
      assert.equal((await counts()).sessions,2,"Only a batch of 1000 expired sessions");
      for(let i=0;i<2;i++) assert.equal((await guest(service,"purge","")).status,"purged");
      assert.deepEqual(await counts(),{sessions:1,items:1,rates:1});
      assert.equal((await owner.query("SELECT secret_hash FROM eli24_guest_private.sessions")).rows[0].secret_hash,hash(9000));
      assert.equal((await owner.query("SELECT secret_hash FROM eli24_guest_private.items")).rows[0].secret_hash,hash(9000));
      const history=await guest(service,"history","",{userId:user});
      assert.deepEqual(history.evaluations,[{score:7,total:10}]);
      console.log("PASS: bounded guest cleanup, active session and imported result intact; repeated purge is safe");
    } finally { await service.end(); }
  } else if (process.argv.includes("--pool-coverage")) {
    let topics;
    const service=await withService();
    const available=(key)=>topics.find(t=>t.id===key)?.available;
    const sessionId=hash(7001);
    try {
      topics=(await guest(service,"topics","")).topics;
      assert.equal(topics.filter(t=>t.available).length,0,"Schema alone must not enable an evaluation");
      for(let i=0;i<10;i++) await addQuestion(topic,i+1,["facil","medio","dificil"][i%3],i);
      for(let i=0;i<9;i++) await addQuestion(fallback,i+1,"medio",20+i);
      await addQuestion(fallback,10,"medio",29,"unversioned");
      await addQuestion(fallback,11,"medio",30,"retired");
      await addQuestion(fallback,12,"medio",31,"stale");
      for(let i=0;i<10;i++) await addQuestion(outside,i+1,"medio",50+i);
      topics=(await guest(service,"topics","")).topics;
      assert.equal(available(topic),true);
      assert.equal(available(fallback),false);
      assert.equal(available(notReady),false);
      assert.equal(available(outside),undefined);
      assert.equal((await guest(service,"start",sessionId,{topicId:fallback,rateKey:hash(9001)})).status,"unavailable");
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM eli24_guest_private.sessions")).rows[0].c,0);
      assert.equal((await guest(service,"start",sessionId,{topicId:topic,rateKey:hash(9001)})).status,"question");
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM eli24_guest_private.items")).rows[0].c,10);
      await owner.query("UPDATE catalog_maintenance_private.auxiliar_v6_release SET reverted_at=now()");
      topics=(await guest(service,"topics","")).topics;
      assert.equal(topics.filter(t=>t.available).length,0);
      console.log("PASS PostgreSQL: empty pool closed, valid sample has ten, unversioned/retired/stale do not fill a short sample, other catalog excluded, revoked release closed.");
    } finally { await service.end(); }
  } else if (process.argv.includes("--account-isolation")) {
    const {checkAccountIsolation} = await import("./check-account-isolation.mjs");
    await checkAccountIsolation({owner,cluster,aux,topic,users:[user,another],withService,guest});
  } else {
    const levels=["facil","facil","facil","facil","medio","medio","medio","medio","medio","medio","dificil","dificil","dificil"];
    for(let i=0;i<levels.length;i++) await addQuestion(topic,i+1,levels[i],i);
    const fixture=await import("./guest-transfer-server.ts");
    const keyPath = join(tmp, "loopback-key.pem"), certPath = join(tmp, "loopback-cert.pem");
    execFileSync("openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048", "-keyout", keyPath,
      "-out", certPath, "-days", "1", "-subj", "/CN=127.0.0.1"], {stdio: "ignore"});
    const selectorOnly=process.argv.includes("--selector-browser");
    if (selectorOnly) {
      for(let i=0;i<9;i++) await addQuestion(fallback,i+1,"medio",20+i);
      await addQuestion(fallback,10,"medio",29,"unversioned");
    }
    await fixture.runBrowserFixture({cluster,owner,topic,keyPath,certPath,selectorOnly});
    for (const table of ["public.tests","public.test_answers","public.premium_trial"]) {
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM "+table)).rows[0].c,0);
    }
    console.log(selectorOnly
      ? "PASS PostgreSQL: el selector no creó tests autenticados ni activó Premium."
      : "PASS PostgreSQL: la transferencia no creó un test autenticado ni activó Premium.");
  }
} finally {
  if(owner) await owner.end();
  if(started) await cluster.stop();
  await rm(tmp,{recursive:true,force:true});
}
