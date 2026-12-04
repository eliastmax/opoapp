import { createHash, createHmac, randomBytes } from "node:crypto";

type Obj = Record<string, unknown>;
type AnonymousOperation =
  | "topics"
  | "state"
  | "start"
  | "answer"
  | "advance"
  | "bind"
  | "claim"
  | "history";
export type GuestGateway = {
  origin: string;
  identityKey?: string;
  call(op: AnonymousOperation, secretHash: string, body: Obj): Promise<unknown>;
  verifiedUser?(token: string): Promise<{ id: string; email: string } | null>;
};

const cookieName = "__Host-oponexus-evaluation";
const sevenDays = 7 * 86400;
const methods = "GET, POST";
const choices = ["A", "B", "C", "D"] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const capability = /^[A-Za-z0-9_-]{43}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function data(x: unknown): Obj {
  return typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Obj) : {};
}
function text(x: unknown, limit: number) {
  return typeof x === "string" ? x.slice(0, limit) : "";
}
function int(x: unknown, lower: number, upper: number): x is number {
  return typeof x === "number" && Number.isInteger(x) && x >= lower && x <= upper;
}
function makeCookie(value: string, maxAge = sevenDays) {
  return `${cookieName}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}
function getCookie(request: Request) {
  const values = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${cookieName}=`));
  if (values.length !== 1) return null;
  const value = values[0].slice(cookieName.length + 1);
  return capability.test(value) ? value : null;
}
function response(body: Obj, status = 200, cookie?: string) {
  const headers = new Headers({
    "cache-control": "private, no-store, max-age=0",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex, nofollow",
    "content-type": "application/json; charset=utf-8",
  });
  if (status === 405) headers.set("allow", methods);
  if (cookie) headers.set("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}
async function requestPayload(request: Request): Promise<Obj | null> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "application/json" ||
    !request.body
  )
    return null;
  const reader = request.body.getReader();
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    decoded = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) {
        void reader.cancel();
        return null;
      }
      decoded += utf8.decode(value, { stream: true });
    }
    const candidate: unknown = JSON.parse(decoded + utf8.decode());
    const body = data(candidate);
    return typeof body.action === "string" ? body : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
function normalizeEmail(x: unknown) {
  const value = typeof x === "string" ? x.trim().toLowerCase() : "";
  return value.length <= 254 && emailPattern.test(value) ? value : "";
}
function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
function identityHash(config: GuestGateway, hash: string, email: string) {
  return createHmac("sha256", config.identityKey!)
    .update(hash)
    .update("\0")
    .update(email)
    .digest("hex");
}
function encodeTopics(input: unknown) {
  const topics = data(input).topics;
  return Array.isArray(topics)
    ? topics
        .slice(0, 60)
        .map(data)
        .filter((t) => typeof t.id === "string" && uuid.test(t.id) && typeof t.name === "string")
        .map((t) => ({ id: t.id, name: text(t.name, 240), available: t.available === true }))
    : [];
}
function optionList(x: unknown) {
  const optionMap = data(x);
  return choices.map((key) => text(optionMap[key], 4000));
}
function choiceIndex(x: unknown) {
  return choices.findIndex((letter) => letter === x);
}
function formatResult(score: unknown, rows: unknown) {
  if (!int(score, 0, 10) || !Array.isArray(rows) || rows.length !== 10) return null;
  const byKnowledge = new Map<string, { name: string; correct: number; incorrect: number }>();
  const corrections = rows.map(data).map((item) => {
    const name = text(item.knowledge, 500);
    if (name) {
      const tally = byKnowledge.get(name) ?? { name, correct: 0, incorrect: 0 };
      if (item.isCorrect === true) tally.correct++;
      else tally.incorrect++;
      byKnowledge.set(name, tally);
    }
    const options = optionList(item.options);
    return {
      position: item.position,
      prompt: text(item.text, 5000),
      correct: item.isCorrect === true,
      selectedAnswer: options[choiceIndex(item.choice)] ?? "",
      correctAnswer: options[choiceIndex(item.correctChoice)] ?? "",
      explanation: text(item.explanation, 8000),
      knowledge: name,
    };
  });
  return { correct: score, knowledge: Array.from(byKnowledge.values()), corrections };
}
function formatSession(raw: unknown) {
  const state = data(raw);
  if (state.status === "question" && int(state.position, 1, 10)) {
    const q = data(state.question);
    const question = {
      position: state.position,
      prompt: text(q.text, 5000),
      options: optionList(q.options),
    };
    if (!question.prompt || question.options.some((option) => !option)) return null;
    const c = data(state.correction);
    const answerIndex = choiceIndex(c.choice);
    const correctChoice = choiceIndex(c.correctChoice);
    const correction =
      answerIndex >= 0 && correctChoice >= 0
        ? {
            choice: answerIndex,
            correctChoice,
            correct: c.isCorrect === true,
            explanation: text(c.explanation, 8000),
            knowledge: text(c.knowledge, 500),
          }
        : undefined;
    return {
      topicId: data(state.topic).id,
      total: 10,
      answered: state.position - (correction ? 0 : 1),
      completed: false,
      question,
      correction,
    };
  }
  if (state.status === "complete") {
    const result = formatResult(state.score, state.items);
    return result
      ? {
          topicId: data(state.topic).id,
          total: 10,
          answered: 10,
          completed: true,
          question: null,
          result,
        }
      : null;
  }
  return null;
}
function formatHistory(input: unknown) {
  const source = data(input).evaluations;
  if (!Array.isArray(source)) return [];
  return source
    .slice(0, 5)
    .map(data)
    .filter((item) => int(item.score, 0, 10))
    .map((item) => {
      const knowledge = Array.isArray(item.items)
        ? item.items
            .slice(0, 10)
            .map(data)
            .filter((x) => x.isCorrect === false)
            .map((x) => text(x.knowledge, 500))
            .filter(Boolean)
        : [];
      const topic = data(item.topic);
      const topicId = text(topic.id, 36);
      return {
        topic: text(topic.name, 240),
        ...(uuid.test(topicId) ? { topicId } : {}),
        score: item.score,
        total: 10,
        reinforce: [...new Set(knowledge)],
      };
    });
}

export async function guestResponse(request: Request, config: GuestGateway | null) {
  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "POST")
    return response({ error: "method" }, 405);
  if (!config || url.origin !== config.origin)
    return response({ topics: [], session: null, transferReady: false, available: false }, 503);
  if (url.search) return response({ error: "invalid" }, 400);
  const transferReady = Boolean(config.verifiedUser && config.identityKey);
  const secret = getCookie(request);
  const hash = secret ? sha256(secret) : "";
  try {
    if (request.method === "GET") {
      const [rawTopics, rawState] = await Promise.all([
        config.call("topics", "", {}),
        hash ? config.call("state", hash, {}) : Promise.resolve(null),
      ]);
      const topics = encodeTopics(rawTopics);
      const session = formatSession(rawState);
      const expired = data(rawState).status === "expired";
      return response(
        {
          topics,
          session,
          transferReady,
          available: topics.some((t) => t.available) || !!session,
          ...(expired ? { expired: true } : {}),
        },
        200,
        expired ? makeCookie("", 0) : undefined,
      );
    }
    if (
      request.headers.get("origin") !== config.origin ||
      (request.headers.has("sec-fetch-site") &&
        request.headers.get("sec-fetch-site") !== "same-origin")
    )
      return response({ error: "origin" }, 403);
    const input = await requestPayload(request);
    if (!input) return response({ error: "invalid" }, 400);
    if (input.action === "claim" || input.action === "history") {
      if (!transferReady || (input.action === "claim" && !hash))
        return response({ status: "none" });
      const bearer = request.headers
        .get("authorization")
        ?.match(/^Bearer ([A-Za-z0-9_.-]{16,8192})$/)?.[1];
      if (!bearer) return response({ status: "denied" }, 401);
      const user = await config.verifiedUser!(bearer);
      const email = normalizeEmail(user?.email);
      if (!user || !email || !uuid.test(user.id)) return response({ status: "denied" }, 401);
      if (input.action === "history") {
        const saved = await config.call("history", "", { userId: user.id });
        return response({ evaluations: formatHistory(saved) });
      }
      const result = data(
        await config.call("claim", hash, {
          userId: user.id,
          identityHash: identityHash(config, hash, email),
        }),
      );
      if (result.status === "expired" || result.status === "none")
        return response({ status: "none" }, 200, makeCookie("", 0));
      if (result.status !== "complete" || result.claimed !== true)
        return response({ status: "not-linked" });
      return response({ status: "claimed" }, 200, makeCookie("", 0));
    }
    if (input.action === "bind") {
      const email = normalizeEmail(input.email);
      if (!transferReady || !hash || !email) return response({ status: "not-linked" }, 409);
      const result = data(
        await config.call("bind", hash, { identityHash: identityHash(config, hash, email) }),
      );
      return response(
        { status: result.status === "bound" ? "bound" : "not-linked" },
        result.status === "bound" ? 200 : 409,
      );
    }
    let raw: unknown;
    let newSecret: string | undefined;
    if (input.action === "start") {
      if (typeof input.topicId !== "string" || !uuid.test(input.topicId))
        return response({ error: "invalid" }, 400);
      newSecret = secret ?? randomBytes(32).toString("base64url");
      const key = sha256(newSecret);
      raw = await config.call("start", key, { topicId: input.topicId, rateKey: key });
    } else if (input.action === "answer" || input.action === "advance") {
      if (
        !hash ||
        !int(input.position, 1, 10) ||
        (input.action === "answer" && !int(input.choice, 0, 3))
      )
        return response({ error: "invalid" }, 400);
      raw = await config.call(input.action, hash, {
        position: input.position,
        ...(input.action === "answer" ? { choice: choices[input.choice as number] } : {}),
      });
    } else return response({ error: "invalid" }, 400);
    const session = formatSession(raw);
    const status = data(raw).status;
    if (!session) {
      const err =
        status === "rate_limited" ? 429 : status === "expired" || status === "none" ? 410 : 409;
      return response(
        { error: err === 429 ? "rate_limited" : err === 410 ? "expired" : "unavailable" },
        err,
        err === 410 ? makeCookie("", 0) : undefined,
      );
    }
    const topics = encodeTopics(await config.call("topics", "", {}));
    return response(
      { topics, session, transferReady, available: true },
      200,
      newSecret && !secret ? makeCookie(newSecret) : undefined,
    );
  } catch {
    // Never echo/log raw authentication material, guest cookies, queries or the payload.
    return response({ error: "unavailable" }, 503);
  }
}
