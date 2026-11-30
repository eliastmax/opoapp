// @ts-expect-error bun:test is provided by the Bun test runtime
import { describe, expect, it } from "bun:test";
import { checkout, signatureValid, webhook } from "../../../supabase/functions/_shared/premium";

const user = "10000000-0000-4000-8000-000000000001";
const order = "10000000-0000-4000-8000-000000000002";
const sessionId = "cs_test_fixture";
const metadata = {
  stripe_mode: "test",
  product: "opotest-auxiliar-90d-v1",
  order_id: order,
  user_id: user,
};
const origin = "http://localhost:4177";
const secret = "whsec_fixture";
const env = (key: string) =>
  ({
    OPOTEST_APP_ORIGIN: origin,
    OPOTEST_PAYMENTS_MODE: "test",
    OPOTEST_STRIPE_TEST_KEY: "sk_test_fixture",
    OPOTEST_STRIPE_TEST_WEBHOOK_SECRET: secret,
    SUPABASE_URL: "http://supabase.test",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-server",
  })[key];
const session = {
  id: sessionId,
  url: "https://checkout.stripe.com/c/pay/cs_test_fixture",
  status: "open",
  livemode: false,
  mode: "payment",
  amount_total: 999,
  currency: "eur",
  client_reference_id: order,
  metadata,
  payment_status: "unpaid",
  payment_intent: null,
};
const paid = {
  ...session,
  status: "complete",
  payment_status: "paid",
  payment_intent: "pi_fixture",
};
const intent = {
  id: "pi_fixture",
  livemode: false,
  status: "succeeded",
  amount_received: 999,
  currency: "eur",
  metadata,
  latest_charge: { amount_refunded: 0, disputed: false },
};

async function sign(body: string, time = Math.floor(Date.now() / 1000), signingSecret = secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(signingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, enc.encode(`${time}.${body}`));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
  return `t=${time},v1=${hex}`;
}

async function eventRequest(
  type: string,
  object: { id: string; payment_intent?: string },
  live = false,
  signingSecret = secret,
) {
  const body = JSON.stringify({ id: "evt_fixture", type, livemode: live, data: { object } });
  return new Request("http://supabase.test/stripe", {
    method: "POST",
    body,
    headers: { "stripe-signature": await sign(body, undefined, signingSecret) },
  });
}

const hostedFetch = (impl: (url: URL, req?: RequestInit) => unknown) =>
  ((url: string | URL, req?: RequestInit) => {
    const result = impl(new URL(url), req);
    return Promise.resolve(result instanceof Response ? result : Response.json(result));
  }) as typeof fetch;

function callbacks(current: unknown, charge = intent, listedRefunds: unknown = null) {
  const writes: Record<string, string>[] = [];
  const fetcher = hostedFetch((url, req) => {
    if (url.pathname.includes("checkout/sessions")) return current;
    if (url.pathname.includes("payment_intents")) return charge;
    if (url.pathname.includes("refunds")) return listedRefunds;
    if (url.pathname.includes("disputes"))
      return { id: "dp_fixture", status: "lost", payment_intent: "pi_fixture" };
    if (url.pathname.endsWith("apply_premium_stripe_event")) {
      writes.push(JSON.parse(String(req?.body)));
      return null;
    }
    throw new Error("Unexpected test request " + url.pathname);
  });
  return { writes, fetcher };
}

describe("Stripe test checkout", () => {
  it("binds a server-priced one-time Checkout to the authenticated account", async () => {
    const calls: string[] = [];
    const mock = hostedFetch((url, req) => {
      calls.push(url.pathname);
      if (url.pathname.endsWith("/user")) {
        expect((req?.headers as Record<string, string>).Authorization).toBe("Bearer user-session");
        return { id: user };
      }
      if (url.pathname.endsWith("prepare_premium_checkout")) {
        expect(JSON.parse(String(req?.body))).toEqual({ p_user_id: user, p_mode: "test" });
        return [{ order_id: order, session_id: null, created_at: new Date().toISOString() }];
      }
      if (url.pathname === "/v1/checkout/sessions") {
        const fields = req?.body as URLSearchParams;
        expect(fields.get("mode")).toBe("payment");
        expect(fields.get("line_items[0][price_data][unit_amount]")).toBe("999");
        expect(fields.get("payment_intent_data[metadata][user_id]")).toBe(user);
        expect(fields.get("success_url")).toBe(`${origin}/pago?order=${order}`);
        expect((req?.headers as Record<string, string>)["Idempotency-Key"]).toBe(order);
        return session;
      }
      if (url.pathname.endsWith("bind_premium_checkout")) return null;
      throw new Error("Unexpected test request " + url.pathname);
    });
    const response = await checkout(
      new Request(origin, {
        method: "POST",
        headers: { origin, authorization: "Bearer user-session" },
        body: JSON.stringify({ user_id: "untrusted", amount: 1 }),
      }),
      env,
      mock,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: session.url });
    expect(calls).toHaveLength(4);
  });

  it("rejects missing user credentials and live keys", async () => {
    const mock = hostedFetch(() => {
      throw new Error("Unexpected HTTP call");
    });
    expect(
      (await checkout(new Request(origin, { method: "POST", headers: { origin } }), env, mock))
        .status,
    ).toBe(401);
    const live = (key: string) =>
      key === "OPOTEST_STRIPE_TEST_KEY" ? "sk_live_fixture" : env(key);
    expect(
      (await checkout(new Request(origin, { method: "POST", headers: { origin } }), live, mock))
        .status,
    ).toBe(503);
  });

  it("rejects test checkout against the production database before any requests", async () => {
    const liveDb = (key: string) =>
      key === "SUPABASE_URL" ? "https://kimswvynzehmilqydcgz.supabase.co" : env(key);
    const never = hostedFetch(() => {
      throw new Error("Unexpected HTTP call");
    });
    const request = new Request(origin, {
      method: "POST",
      headers: { origin, authorization: "Bearer user-session" },
    });
    expect((await checkout(request, liveDb, never)).status).toBe(503);
  });

  it("verifies signed raw bodies and rejects live events", async () => {
    const header = await sign('{"value":1}');
    expect(await signatureValid('{"value":1}', header, secret)).toBe(true);
    expect(await signatureValid('{"value":2}', header, secret)).toBe(false);
    expect(await signatureValid('{"value":1}', await sign('{"value":1}', 123), secret)).toBe(false);
    const mock = hostedFetch(() => {
      throw new Error("Unexpected HTTP call");
    });
    expect(
      (
        await webhook(
          await eventRequest("checkout.session.completed", { id: sessionId }, true),
          env,
          mock,
        )
      ).status,
    ).toBe(400);
  });

  it("leaves Checkout off by default and requires disjoint live configuration", async () => {
    const liveOrigin = "https://opoapp.lovable.app";
    const liveEnv = (name: string) =>
      ({
        OPOTEST_PAYMENTS_MODE: "live",
        OPOTEST_APP_ORIGIN: liveOrigin,
        SUPABASE_URL: "https://kimswvynzehmilqydcgz.supabase.co",
        OPOTEST_STRIPE_LIVE_KEY: "rk_live_fixture",
        OPOTEST_STRIPE_LIVE_WEBHOOK_SECRET: "whsec_live_fixture",
      })[name] ?? env(name);
    const blocked = hostedFetch(() => {
      throw new Error("Unexpected HTTP call");
    });
    const request = (origin: string) =>
      new Request(origin, {
        method: "POST",
        headers: { origin, authorization: "Bearer user-session" },
      });
    expect(
      (
        await checkout(
          request(origin),
          (name) => (name === "OPOTEST_PAYMENTS_MODE" ? undefined : env(name)),
          blocked,
        )
      ).status,
    ).toBe(503);
    expect((await checkout(request(liveOrigin), liveEnv, blocked)).status).toBe(503);
    const armed = (name: string) =>
      name === "OPOTEST_STRIPE_LIVE_CHECKOUT_ENABLED" ? "true" : liveEnv(name);
    const localWithLiveKey = (name: string) =>
      name === "OPOTEST_APP_ORIGIN" ? origin : armed(name);
    expect((await checkout(request(origin), localWithLiveKey, blocked)).status).toBe(503);
    const reusedSecret = (name: string) =>
      name === "OPOTEST_STRIPE_LIVE_WEBHOOK_SECRET" ? secret : armed(name);
    expect((await checkout(request(liveOrigin), reusedSecret, blocked)).status).toBe(503);
    const cross = await eventRequest(
      "checkout.session.completed",
      { id: sessionId },
      false,
      "whsec_live_fixture",
    );
    expect((await webhook(cross, liveEnv, blocked)).status).toBe(400);

    // A pause stops new Checkouts while retaining settlement for existing orders.
    const liveMetadata = { ...metadata, stripe_mode: "live" };
    const liveSession = { ...paid, id: "cs_live_fixture", livemode: true, metadata: liveMetadata };
    const valid = callbacks(liveSession, { ...intent, livemode: true, metadata: liveMetadata });
    const receipt = await eventRequest(
      "checkout.session.completed",
      { id: liveSession.id },
      true,
      "whsec_live_fixture",
    );
    expect((await webhook(receipt, liveEnv, valid.fetcher)).status).toBe(200);
    expect(valid.writes[0]?.p_mode).toBe("live");
    const bad = await eventRequest("checkout.session.completed", { id: liveSession.id }, true);
    expect((await webhook(bad, liveEnv, blocked)).status).toBe(400);
  });

  it("only fulfils a confirmed Checkout with a matching Stripe payment", async () => {
    const pending = callbacks({ ...paid, payment_status: "unpaid" });
    expect(
      (
        await webhook(
          await eventRequest("checkout.session.completed", { id: sessionId }),
          env,
          pending.fetcher,
        )
      ).status,
    ).toBe(200);
    expect(pending.writes).toHaveLength(0);
    const valid = callbacks(paid);
    expect(
      (
        await webhook(
          await eventRequest("checkout.session.completed", { id: sessionId }),
          env,
          valid.fetcher,
        )
      ).status,
    ).toBe(200);
    expect(valid.writes).toEqual([
      {
        p_event_id: "evt_fixture",
        p_mode: "test",
        p_signal: "paid",
        p_order_id: order,
        p_user_id: user,
        p_session_id: sessionId,
        p_payment_intent_id: "pi_fixture",
      },
    ]);
  });

  it("records Stripe failures, successful full refunds and lost disputes", async () => {
    const failed = callbacks({ ...paid, payment_status: "unpaid" });
    await webhook(
      await eventRequest("checkout.session.async_payment_failed", { id: sessionId }),
      env,
      failed.fetcher,
    );
    expect(failed.writes[0]?.p_signal).toBe("failed");
    const expired = callbacks({ ...session, status: "expired" });
    await webhook(
      await eventRequest("checkout.session.expired", { id: sessionId }),
      env,
      expired.fetcher,
    );
    expect(expired.writes[0]?.p_signal).toBe("expired");
    const refundedIntent = { ...intent, latest_charge: { amount_refunded: 999, disputed: false } };
    const pending = callbacks(null, refundedIntent, {
      data: [{ amount: 999, status: "pending" }],
      has_more: false,
    });
    await webhook(
      await eventRequest("refund.created", { id: "re_fixture", payment_intent: intent.id }),
      env,
      pending.fetcher,
    );
    expect(pending.writes).toHaveLength(0);
    const refunded = callbacks(null, refundedIntent, {
      data: [{ amount: 999, status: "succeeded" }],
      has_more: false,
    });
    await webhook(
      await eventRequest("refund.updated", { id: "re_fixture", payment_intent: intent.id }),
      env,
      refunded.fetcher,
    );
    expect(refunded.writes[0]?.p_signal).toBe("refunded");
    const dispute = callbacks(null);
    await webhook(
      await eventRequest("charge.dispute.closed", { id: "dp_fixture" }),
      env,
      dispute.fetcher,
    );
    expect(dispute.writes[0]?.p_signal).toBe("dispute_lost");
  });
});
