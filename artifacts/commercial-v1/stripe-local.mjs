// Disposable Stripe sandbox only. Uses the real OpoTest handlers and SQL,
// with a narrow loopback fixture for Supabase Auth/PostgREST.
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { checkout, webhook } from "../../supabase/functions/_shared/premium.ts";

const require = createRequire(process.env.OPOTEST_QA_DEPENDENCIES ?? import.meta.url);
const modulePath = require.resolve("embedded-postgres");
const { default: EmbeddedPostgres } = await import(modulePath);
const tmp = await mkdtemp(resolve(tmpdir(), "opotest-stripe-"));
const backend = "http://127.0.0.1:45321";
const app = "http://127.0.0.1:4177";
const uid = "10000000-0000-4000-8000-000000000002";
const aux = "00000000-0000-4000-8000-000000000001";
const service = randomBytes(32).toString("base64url");
const localPassword = randomBytes(12).toString("base64url");
const env = (name) =>
  ({
    OPOTEST_APP_ORIGIN: app,
    OPOTEST_PAYMENTS_MODE: "test",
    SUPABASE_URL: backend,
    SUPABASE_SERVICE_ROLE_KEY: service,
    OPOTEST_STRIPE_TEST_KEY: process.env.OPOTEST_STRIPE_TEST_KEY,
    OPOTEST_STRIPE_TEST_WEBHOOK_SECRET: process.env.OPOTEST_STRIPE_TEST_WEBHOOK_SECRET,
  })[name];

const pg = new EmbeddedPostgres({
  databaseDir: tmp,
  user: "postgres",
  password: randomBytes(32).toString("base64url"),
  port: 45439,
  persistent: false,
  autoRehydrateSymlinks: true,
  postgresFlags: ["-h", "127.0.0.1", "-c", "unix_socket_directories="],
  onLog: () => {},
  onError: () => {},
});
await pg.initialise();
await pg.start();
const admin = pg.getPgClient();
let server;

async function migrate() {
  await admin.query(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE SCHEMA extensions;
    CREATE SCHEMA storage;
    CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY, statements text[], name text);
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE
    AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),current_user) $$;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  `);
  const names = (await readdir("supabase/migrations")).sort();
  // Historic incident ACL predates its table in filenames. Align the fixture
  // with its dependency order. Editorial migrations need their real old corpus.
  const incident = names.findIndex((name) => name.includes("tighten_question_incident_privileges"));
  names.splice(incident + 1, 0, ...names.splice(incident, 1));
  for (const name of names) {
    if (/celador_topic_identity_sections|eli94_|eli95_|eli96_/.test(name)) continue;
    if (name.includes("eli25_commercial_access")) {
      // Explicitly recreate the effective production anon ACL before testing revocation.
      await admin.query("GRANT ALL ON public.questions, public.tests, public.test_answers TO anon");
    }
    const sql = await readFile("supabase/migrations/" + name, "utf8");
    try {
      await admin.query(sql);
      await admin.query(
        "INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES ($1,$2,ARRAY[$3]::text[])",
        [name.split("_")[0], name, sql],
      );
    } catch (error) {
      throw new Error(name + ": " + error.message);
    }
  }
}

async function run(sql, args = [], role = "authenticated") {
  const db = pg.getPgClient();
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query(
      role === "service_role" ? "SET LOCAL ROLE service_role" : "SET LOCAL ROLE authenticated",
    );
    if (role === "authenticated")
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [uid]);
    const { rows } = await db.query(sql, args);
    await db.query("COMMIT");
    return rows;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.end();
  }
}

const audit = await readFile("supabase/audits/eli25_eli100_commercial_smoke.sql", "utf8");

async function seed() {
  await admin.query(audit.split("SET LOCAL ROLE authenticated;", 1)[0] + "COMMIT;");
  await admin.query("INSERT INTO public.user_oppositions(user_id, opposition_id) VALUES ($1,$2)", [
    uid,
    aux,
  ]);
  await run("SELECT public.set_active_opposition($1)", [aux]);
  await admin.query("UPDATE commercial.payment_config SET mode = 'test', checkout_enabled = true");
  const [{ concept_id }] = await run(
    "SELECT concept_id FROM public.get_my_tests_first_concept_progress() LIMIT 1",
  );
  const [{ test }] = await run(
    "SELECT public.start_commercial_training(gen_random_uuid(), 'concept', $1) AS test",
    [{ concept_ids: [concept_id], question_count: 3 }],
  );
  const [{ answer_id }] = await run(
    "SELECT answer_id FROM public.get_my_test_session($1) LIMIT 1",
    [test.test_id],
  );
  await run("SELECT public.confirm_test_answer($1,$2,'A')", [test.test_id, answer_id]);
  await run("SELECT public.complete_test($1)", [test.test_id]);
}

const user = {
  id: uid,
  email: "stripe-qa@example.test",
  app_metadata: {},
  user_metadata: { nombre: "QA Stripe" },
  aud: "authenticated",
  role: "authenticated",
  created_at: new Date().toISOString(),
};
const expiry = Math.floor(Date.now() / 1000) + 86400;
const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const claims =
  encode({ alg: "HS256", typ: "JWT" }) +
  "." +
  encode({ sub: uid, exp: expiry, aud: "authenticated" });
const accessToken = claims + "." + createHmac("sha256", service).update(claims).digest("base64url");
const session = {
  user,
  access_token: accessToken,
  refresh_token: "local-fixture",
  expires_at: expiry,
  expires_in: 86400,
  token_type: "bearer",
};

const svc = {
  prepare_premium_checkout: [
    "SELECT * FROM public.prepare_premium_checkout($1,$2)",
    ["p_mode", "p_user_id"],
    "list",
  ],
  bind_premium_checkout: [
    "SELECT public.bind_premium_checkout($1,$2,$3)",
    ["p_mode", "p_user_id", "p_order_id", "p_session_id"],
  ],
  apply_premium_stripe_event: [
    "SELECT public.apply_premium_stripe_event($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      "p_mode",
      "p_event_id",
      "p_order_id",
      "p_user_id",
      "p_signal",
      "p_session_id",
      "p_payment_intent_id",
      "p_dispute_id",
    ],
  ],
};
const learner = {
  get_my_commercial_access: ["SELECT * FROM public.get_my_commercial_access()", [], "list"],
  get_my_tests_first_concept_progress: [
    "SELECT * FROM public.get_my_tests_first_concept_progress()",
    [],
    "list",
  ],
  get_my_checkout_status: ["SELECT public.get_my_checkout_status($1) AS value", ["p_order_id"]],
  get_my_completed_test_result: [
    "SELECT public.get_my_completed_test_result($1) AS value",
    ["p_test_id"],
  ],
  get_my_completed_test_concepts: [
    "SELECT * FROM public.get_my_completed_test_concepts($1)",
    ["p_test_id"],
    "list",
  ],
};
const json = (value, status = 200) => Response.json(value, { status });
let lastPaidEvent;

async function route(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const bearer = request.headers.get("authorization");
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (path === "/functions/v1/premium-checkout") return checkout(request, env);
  if (path === "/functions/v1/stripe-webhook") {
    const copy = request.clone();
    const response = await webhook(request, env);
    if (response.ok) {
      const body = await copy.text();
      const event = JSON.parse(body);
      const orderId = event.data?.object?.metadata?.order_id;
      const [order] = orderId
        ? (
            await admin.query(
              "SELECT id FROM commercial.orders WHERE id::text = $1 AND stripe_mode = 'test' AND checkout_state = 'paid'",
              [orderId],
            )
          ).rows
        : [];
      if (event.type === "checkout.session.completed" && order) {
        lastPaidEvent = { body, signature: copy.headers.get("stripe-signature") };
      }
    }
    return response;
  }
  if (path === "/__qa/replay" && request.method === "POST") {
    if (!lastPaidEvent) return json({ error: "No Stripe completion received yet" }, 409);
    return webhook(
      new Request(backend + "/functions/v1/stripe-webhook", {
        method: "POST",
        body: lastPaidEvent.body,
        headers: { "stripe-signature": lastPaidEvent.signature },
      }),
      env,
    );
  }
  if (path === "/__qa/state" && request.method === "GET") {
    const [{ plan }] = await run("SELECT plan FROM public.get_my_commercial_access()");
    const { rows: orders } = await admin.query(
      `
      SELECT o.id, o.session_id, o.payment_intent_id, o.checkout_state, o.fully_refunded,
        g.starts_at, g.expires_at, g.revoked_at,
        (SELECT count(*)::int FROM commercial.stripe_events e WHERE e.order_id = o.id) AS events,
        (SELECT count(*)::int FROM commercial.access_grants a WHERE a.source = 'stripe' AND a.reference = o.id::text) AS grants
      FROM commercial.orders o LEFT JOIN commercial.access_grants g ON g.source = 'stripe' AND g.reference = o.id::text
      WHERE o.user_id = $1 ORDER BY o.created_at`,
      [uid],
    );
    const history = await run(
      "SELECT id, aciertos, fallos FROM public.tests WHERE completado ORDER BY created_at",
    );
    return json({ plan, orders, history });
  }

  if (
    path === "/auth/v1/token" &&
    request.method === "POST" &&
    url.searchParams.get("grant_type") === "password"
  ) {
    const data = await request.json();
    return data.email === user.email && data.password === localPassword
      ? json(session)
      : json({ code: "invalid_credentials", msg: "Invalid credentials" }, 400);
  }
  if (path === "/auth/v1/user")
    return bearer === "Bearer " + accessToken ? json(user) : json({ msg: "Unauthorized" }, 401);
  if (path.startsWith("/rest/v1/rpc/") && request.method === "POST") {
    const name = path.split("/").at(-1);
    const isService = bearer === "Bearer " + service;
    const contract = (isService ? svc : learner)[name];
    if (!contract || (!isService && bearer !== "Bearer " + accessToken))
      return json({ message: "Forbidden" }, 403);
    const [sql, names, shape] = contract;
    const args = await request.json();
    const rows = await run(
      sql,
      names.map((name) => args[name] ?? null),
      isService ? "service_role" : "authenticated",
    );
    return json(shape === "list" ? rows : (rows[0]?.value ?? null));
  }
  if (bearer !== "Bearer " + accessToken) return json({ message: "Unauthorized" }, 401);
  const table = path.split("/").at(-1);
  const reads = {
    profiles: "SELECT * FROM public.profiles",
    oppositions: "SELECT * FROM public.oppositions WHERE published",
    user_oppositions: "SELECT opposition_id FROM public.user_oppositions",
    topics: "SELECT id, numero, nombre, subject_id FROM public.topics ORDER BY numero",
    tests: "SELECT * FROM public.tests ORDER BY created_at DESC",
    opposition_admins: "SELECT opposition_id FROM public.opposition_admins",
    product_tour_states:
      "SELECT statement_timestamp() AS completed_at, 'completed' AS completion_kind",
  };
  if (!reads[table] || request.method !== "GET") return json([]);
  let rows = await run(reads[table]);
  if (table === "oppositions" && url.searchParams.has("id")) {
    rows = rows.filter((row) => url.searchParams.get("id") === "eq." + row.id);
  }
  if (table === "tests") {
    const completed = url.searchParams.get("completado");
    if (completed) rows = rows.filter((row) => row.completado === (completed === "eq.true"));
  }
  if (request.headers.get("accept")?.includes("vnd.pgrst.object")) return json(rows[0] ?? null);
  return json(rows);
}

try {
  await admin.connect();
  await migrate();
  if (process.argv.includes("--check")) {
    await admin.query(audit);
    console.log("PostgreSQL 17 · permissions and mode-isolation checks passed.");
  } else {
    await seed();
    server = createServer(async (incoming, outgoing) => {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const request = new Request(backend + incoming.url, {
        method: incoming.method,
        headers: incoming.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      let response;
      try {
        response = await route(request);
      } catch (error) {
        response = json(
          { message: error.message, code: error.code },
          error.code === "42501" ? 403 : 500,
        );
      }
      const headers = new Headers(response.headers);
      headers.set("Access-Control-Allow-Origin", app);
      headers.set(
        "Access-Control-Allow-Headers",
        "authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, range, x-region",
      );
      headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      outgoing.writeHead(response.status, Object.fromEntries(headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    });
    await new Promise((done, reject) =>
      server.listen(45321, "127.0.0.1", done).once("error", reject),
    );
    const state = await fetch(backend + "/__qa/state");
    const initial = await state.json();
    assert.equal(initial.plan, "free");
    assert.equal(initial.history.length, 1);
    console.log(
      "Fixture local: " +
        backend +
        " · usuario " +
        user.email +
        " · contraseña local " +
        localPassword,
    );
    console.log("App: " + app + "/auth?mode=login · estado: " + backend + "/__qa/state");
    if (!env("OPOTEST_STRIPE_TEST_KEY") || !env("OPOTEST_STRIPE_TEST_WEBHOOK_SECRET")) {
      console.log(
        "Stripe en espera: cargar las dos variables de prueba en el terminal privado y reiniciar.",
      );
    }
    await new Promise((done) => {
      process.once("SIGINT", done);
      process.once("SIGTERM", done);
    });
  }
} finally {
  if (server) await new Promise((done) => server.close(done));
  await admin.end();
  await pg.stop();
}
