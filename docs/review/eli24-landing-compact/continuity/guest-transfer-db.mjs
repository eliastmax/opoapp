import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const support = createRequire(pathToFileURL(join(process.env.ELI25_PG_TEST_DEPS, "package.json")));
const {default:EmbeddedPostgres} = await import(pathToFileURL(support.resolve("embedded-postgres")));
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
  if(dirt!=="unversioned") await owner.query("INSERT INTO catalog_maintenance_private.auxiliar_v6_version VALUES($1,$2,$3,$4)",[q,t,k,dirt==="retired"]);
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
  await owner.query(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE SCHEMA catalog_maintenance_private;
    CREATE TYPE public.dificultad_enum AS ENUM('facil','medio','dificil');
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),is_anonymous bool DEFAULT false);
    CREATE TABLE catalog_maintenance_private.auxiliar_v6_release(fingerprint text PRIMARY KEY,reverted_at timestamptz);
    CREATE TABLE catalog_maintenance_private.auxiliar_v6_version(question_id uuid PRIMARY KEY,topic_id uuid NOT NULL,primary_id uuid NOT NULL,retired bool NOT NULL);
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
    INSERT INTO public.oppositions VALUES('${aux}','auxiliar-administrativo-sms'),('${otherCatalog}','other-catalog');
  `);
  await owner.query("INSERT INTO public.topics VALUES($1,$5,1,'Tema ficticio 1'),($2,$5,2,'Tema ficticio 2'),($3,$5,3,'Tema ficticio todavía no habilitado'),($4,$6,1,'Fuera de alcance')",[topic,fallback,notReady,outside,aux,otherCatalog]);
  await owner.query("INSERT INTO catalog_maintenance_private.auxiliar_v6_release VALUES($1,NULL)",[release]);
  const migration = new URL("./fixture-schema.sql",import.meta.url);
  await owner.query(await readFile(migration,"utf8"));
  if (process.argv.includes("--account-isolation")) {
    const {checkAccountIsolation} = await import("./check-account-isolation.mjs");
    await checkAccountIsolation({owner,cluster,aux,topic,users:[user,another],withService,guest});
  } else {
    const levels=["facil","facil","facil","facil","medio","medio","medio","medio","medio","medio","dificil","dificil","dificil"];
    for(let i=0;i<levels.length;i++) await addQuestion(topic,i+1,levels[i],i);
    const fixture=await import("./guest-transfer-server.ts");
    const keyPath = join(tmp, "loopback-key.pem"), certPath = join(tmp, "loopback-cert.pem");
    execFileSync("openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048", "-keyout", keyPath,
      "-out", certPath, "-days", "1", "-subj", "/CN=127.0.0.1"], {stdio: "ignore"});
    await fixture.runBrowserFixture({cluster,owner,topic,keyPath,certPath});
    for (const table of ["public.tests","public.test_answers","public.premium_trial"]) {
      assert.equal((await owner.query("SELECT count(*)::int AS c FROM "+table)).rows[0].c,0);
    }
    console.log("PASS PostgreSQL: la transferencia no creó un test autenticado ni activó Premium.");
  }
} finally {
  if(owner) await owner.end();
  if(started) await cluster.stop();
  await rm(tmp,{recursive:true,force:true});
}
