import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const app = "http://127.0.0.1:4177";
const backend = "http://127.0.0.1:45321";
const require = createRequire(process.env.OPOTEST_PLAYWRIGHT_PACKAGE ?? import.meta.url);
const { chromium } = require("playwright");
const browserArgs = process.env.OPOTEST_PACKED_CHROMIUM
  ? await import(process.env.OPOTEST_PACKED_CHROMIUM).then(async ({ default: bin }) => ({
      executablePath: await bin.executablePath(), args: bin.args,
    }))
  : {};
const browser = await chromium.launch(browserArgs);
const captureDir = new URL("./", import.meta.url).pathname;
await mkdir(captureDir, { recursive: true });

const uid = "10000000-0000-4000-8000-000000000002";
const aid = "00000000-0000-4000-8000-000000000001";
const order = "10000000-0000-4000-8000-000000000003";
const conceptId = "10000000-0000-4000-8000-000000000004";
const test = "10000000-0000-4000-8000-000000000005";
const key = "sb-127-auth-token";
const user = { id: uid, email: "qa@example.test", role: "authenticated", aud: "authenticated",
  user_metadata: { nombre: "Cuenta QA" }, app_metadata: {}, created_at: "2026-11-30T09:00:00Z" };
const timestamp = Math.floor(Date.now() / 1000) + 86400;
const token = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
  Buffer.from(JSON.stringify({ sub: uid, exp: timestamp, aud: "authenticated" })).toString("base64url"), "fixture"].join(".");
const session = { access_token: token, refresh_token: "fixture", expires_at: timestamp, expires_in: 86400, token_type: "bearer", user };
const aux = { id: aid, code: "auxiliar-administrativo-sms", name: "Auxiliar Administrativo SMS", enrollment_open: true };
const topic = { id: "10000000-0000-4000-8000-000000000006", numero: 13, nombre: "Personal estatutario" };

async function open(width, state) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, reducedMotion: "reduce", timezoneId: "Europe/Madrid" });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key, session });
  let orderState = "pending";
  let remaining = state === "free" ? 5 : state === "expired" ? 0 : null;
  let requested = [];
  let pending = false;
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === app) return route.continue();
    if (url.origin !== backend) return route.abort();
    const req = route.request();
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET,POST,HEAD,OPTIONS", "Access-Control-Expose-Headers": "Content-Range" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const respond = (data, status = 200) => route.fulfill({ status, json: data, headers: cors });
    const name = url.pathname.split("/").pop();
    if (name === "user") return respond(user);
    if (name === "product_tour_states") return respond([{ completed_at: "2026-11-29T12:00:00Z", completion_kind: "completed" }]);
    if (name === "profiles") return respond([{ active_opposition_id: aid, nombre: "Cuenta QA" }]);
    if (name === "oppositions") return respond([aux]);
    if (name === "user_oppositions") return respond([{ opposition_id: aid }]);
    if (name === "get_my_commercial_access") return respond([{ plan: state, remaining,
      expires_at: state === "premium" ? "2027-02-28T12:00:00Z" : null, resets_at: "2026-11-30T23:00:00Z", commercial_opposition: true, payment_mode: "test", checkout_enabled: true }]);
    if (name === "get_my_checkout_status") return respond(orderState);
    if (name === "premium-checkout") return respond({ confirmation: `/pago?order=${order}` });
    if (name === "topics" || name === "questions") {
      if (req.method() === "HEAD") return route.fulfill({ status: 200, headers: { ...cors, "Content-Range": "0-99/100" } });
      return respond([topic]);
    }
    if (name === "get_my_tests_first_concept_progress") return respond([{
      concept_id: conceptId, concept_title: "Clases de personal", topic_id: topic.id, topic_number: topic.numero,
      topic_name: topic.nombre, learner_state: "needs_reinforcement", evidence_reason: "safe_accuracy_below_70",
      distinct_test_questions: 6, distinct_completed_test_sessions: state === "premium" ? 3 : null,
      safe_accuracy: state === "premium" ? 60 : null, attention_required: true, doubt_answers: state === "premium" ? 1 : null,
      next_review_on: state === "premium" ? "2026-12-02T12:00:00Z" : null, active_primary_question_count: 10, priority_rank: 1,
    }]);
    if (name === "start_commercial_training") {
      requested.push(req.postDataJSON());
      if (requested.length === 1) return respond({ message: "upstream unavailable" }, 502);
      if (remaining === 0) return respond({ message: "OPOTEST_DAILY_LIMIT", code: "P0001" }, 400);
      remaining = 0;
      pending = true;
      return respond({ test_id: test, selected_count: 1 });
    }
    if (name === "tests") return respond(url.searchParams.get("completado") === "eq.false" && pending
      ? [{ id: test, numero_preguntas: 1 }] : []);
    if (name === "test_answers" && req.method() === "HEAD") return route.fulfill({ status: 200, headers: { ...cors, "Content-Range": "*/0" } });
    if (name === "get_my_test_session") return respond([{
      test_id: test, test_type: "tests_first_concepts", completed: false, started_at: new Date().toISOString(),
      exam_duration_minutes: null, answer_id: conceptId, question_id: conceptId, answer_order: 1,
      selected_answer: null, marked_doubt: false, confirmed: false, confirmed_at: null,
      question_code: "QA", question_text: "Pregunta de entrenamiento QA", option_a: "Primera opción", option_b: "Segunda opción",
      option_c: "Tercera opción", option_d: "Cuarta opción", difficulty: "facil", topic_id: topic.id,
    }]);
    return respond([]);
  });
  return { context, page: await context.newPage(), setOrder: (value) => { orderState = value; }, requested };
}

async function shot(page, file) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
  await page.screenshot({ path: resolve(captureDir, file), fullPage: true });
}

try {
  const free = await open(390, "free");
  await free.page.goto(app + "/ajustes#plan");
  await free.page.getByText("Plan Free", { exact: true }).waitFor();
  await free.page.getByText("9,99 €", { exact: true }).waitFor();
  await shot(free.page, "premium-plan-free-390.png");
  await free.page.goto(app + "/simulacro");
  await free.page.getByRole("heading", { name: "Simulacros completos con Premium" }).waitFor();
  assert.equal(free.requested.length, 0);
  await shot(free.page, "premium-simulacro-390.png");
  await free.page.goto(app + "/ajustes");
  await free.page.getByRole("button", { name: "Continuar al pago de prueba" }).click();
  await free.page.getByText(/Esperamos la confirmación/).waitFor();
  free.setOrder("paid");
  await free.page.getByText(/Pago confirmado/).waitFor();
  free.setOrder("pending");
  await free.page.goto(app + `/pago?order=${order}&cancel=1`);
  await free.page.getByText(/Has salido del pago/).waitFor();
  free.setOrder("failed");
  await free.page.reload();
  await free.page.getByText(/El pago no se ha completado/).waitFor();
  await free.page.goto(app + "/inicio");
  const retryable = free.page.waitForResponse((r) => r.url().includes("start_commercial_training") && r.status() === 502);
  await free.page.getByRole("button", { name: "Iniciar entrenamiento" }).click();
  await retryable;
  await free.page.reload();
  await free.page.getByRole("button", { name: "Iniciar entrenamiento" }).click();
  await free.page.getByText("Pregunta de entrenamiento QA").waitFor();
  assert.equal(free.requested[0].p_request_id, free.requested[1].p_request_id);
  await free.page.reload();
  await free.page.getByText("Pregunta de entrenamiento QA").waitFor();
  assert.equal(free.requested.length, 2);
  await free.context.close();

  const premium = await open(430, "premium");
  await premium.page.goto(app + "/ajustes");
  await premium.page.getByText("Premium activo", { exact: true }).waitFor();
  await premium.page.getByText(/Acceso hasta el/).waitFor();
  await shot(premium.page, "premium-activo-430.png");
  await premium.context.close();

  const expired = await open(360, "expired");
  await expired.page.goto(app + "/ajustes");
  await expired.page.getByText("Premium finalizado", { exact: true }).waitFor();
  await expired.page.getByText(/0 de 15 preguntas/).waitFor();
  await shot(expired.page, "premium-expirado-360.png");
  await expired.context.close();
  console.log("Playwright: planes, simulacro, pago simulado, reintento y recarga comprobados en 360/390/430 px.");
} finally {
  await browser.close();
}
