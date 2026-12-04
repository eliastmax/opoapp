export const PRICE_CENTS = 999;
export const CURRENCY = "eur";
const PRODUCT = "opotest-auxiliar-90d-v1";
const PRODUCTION_BACKEND = "https://kimswvynzehmilqydcgz.supabase.co";
const PRODUCTION_APP = "https://opoapp.lovable.app";
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type Mode = "test" | "live";

type Env = (key: string) => string | undefined;
type Metadata = Record<string, string>;
type Order = { order_id: string; created_at: string; session_id: string | null };
type Session = {
  id: string;
  url?: string;
  livemode: boolean;
  mode: string;
  status: string;
  payment_status: string;
  amount_total: number;
  currency: string;
  client_reference_id: string;
  payment_intent?: string | null;
  metadata?: Metadata;
};
type Intent = {
  id: string;
  livemode: boolean;
  status: string;
  currency: string;
  amount_received: number;
  metadata?: Metadata;
  latest_charge?: { amount_refunded: number; disputed: boolean } | null;
};
type Dispute = { id: string; status: string; payment_intent: string };
type StripeEvent = {
  id: string;
  type: string;
  livemode: boolean;
  data: { object: { id: string; payment_intent?: string | null } };
};

class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

function originFor(env: Env) {
  const appUrl = env("OPOTEST_APP_ORIGIN");
  if (!appUrl) throw new RequestError(503, "El pago todavía no está disponible.");
  const url = new URL(appUrl);
  if (
    appUrl !== url.origin ||
    (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1")
  )
    throw new Error("Invalid configured origin");
  return url.origin;
}

function paymentConfig(env: Env, forCheckout: boolean): { mode: Mode; key: string; secret: string } {
  const mode = env("OPOTEST_PAYMENTS_MODE");
  const unavailable = () => new RequestError(503, "El pago todavía no está disponible.");
  if (mode !== "test" && mode !== "live") throw unavailable();
  const appOrigin = originFor(env);
  const supabase = env("SUPABASE_URL");
  if (!supabase) throw unavailable();
  const backendOrigin = new URL(supabase).origin;
  if (mode === "live") {
    if (appOrigin !== PRODUCTION_APP || backendOrigin !== PRODUCTION_BACKEND) throw unavailable();
    if (forCheckout && env("OPOTEST_STRIPE_LIVE_CHECKOUT_ENABLED") !== "true") throw unavailable();
  } else if (
    appOrigin === PRODUCTION_APP ||
    new URL(supabase).hostname === new URL(PRODUCTION_BACKEND).hostname
  ) {
    throw new RequestError(503, "El pago de prueba requiere un entorno aislado.");
  }
  const prefix = mode === "live" ? "OPOTEST_STRIPE_LIVE" : "OPOTEST_STRIPE_TEST";
  const key = env(prefix + "_KEY");
  const secret = env(prefix + "_WEBHOOK_SECRET");
  if (
    !key ||
    (!key.startsWith(`sk_${mode}_`) && !key.startsWith(`rk_${mode}_`)) ||
    !secret?.startsWith("whsec_")
  )
    throw unavailable();
  if (mode === "live" && secret === env("OPOTEST_STRIPE_TEST_WEBHOOK_SECRET")) throw unavailable();
  if (mode === "test" && secret === env("OPOTEST_STRIPE_LIVE_WEBHOOK_SECRET")) throw unavailable();
  return { mode, key, secret };
}

function stripeClient(key: string, request: typeof fetch) {
  return async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await request("https://api.stripe.com/v1/" + path, {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        "Stripe-Version": "2024-12-18.acacia",
        ...init.headers,
      },
    });
    if (!response.ok) throw new Error(`Stripe response ${response.status}`);
    return await response.json();
  };
}

function supabaseClient(env: Env, request: typeof fetch) {
  const url = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Missing server-side Supabase configuration");
  return {
    async user(bearer: string | null) {
      if (!bearer?.startsWith("Bearer "))
        throw new RequestError(401, "Inicia sesión para continuar.");
      const response = await request(url + "/auth/v1/user", {
        headers: { apikey: key, Authorization: bearer },
      });
      if (!response.ok) throw new RequestError(401, "Inicia sesión para continuar.");
      const user: { id: string } = await response.json();
      if (!UUID.test(user.id)) throw new Error("Supabase did not return an authenticated account");
      return user;
    },
    async rpc<T>(name: string, body: Record<string, unknown>): Promise<T> {
      const response = await request(url + "/rest/v1/rpc/" + name, {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        if (error?.message === "OPOTEST_CHECKOUT_DISABLED")
          throw new RequestError(503, "El pago todavía no está disponible.");
        if (error?.message === "OPOTEST_PREMIUM_ACTIVE")
          throw new RequestError(409, "Tu acceso Premium sigue activo.");
        if (error?.message === "OPOTEST_AUXILIAR_REQUIRED")
          throw new RequestError(403, "Activa Auxiliar Administrativo SMS para continuar.");
        if (error?.message === "OPOTEST_DISPUTE_OPEN")
          throw new RequestError(409, "Hay un pago en revisión. Contacta con soporte.");
        throw new Error(`Supabase RPC ${name} returned ${response.status}`);
      }
      const payload = await response.text();
      return (payload ? JSON.parse(payload) : null) as T;
    },
  };
}

function orderLink(mode: Mode, metadata?: Metadata) {
  if (metadata?.product !== PRODUCT) return null;
  if (metadata.stripe_mode !== mode) throw new Error("Invalid order mode");
  if (!UUID.test(metadata.order_id) || !UUID.test(metadata.user_id))
    throw new Error("Invalid order metadata");
  return { p_order_id: metadata.order_id, p_user_id: metadata.user_id };
}

function sessionMatches(mode: Mode, session: Session, order: string, user: string) {
  const link = orderLink(mode, session.metadata);
  return (
    session.livemode === (mode === "live") &&
    session.id.startsWith(`cs_${mode}_`) &&
    session.mode === "payment" &&
    session.amount_total === PRICE_CENTS &&
    session.currency === CURRENCY &&
    session.client_reference_id === order &&
    link?.p_order_id === order &&
    link.p_user_id === user
  );
}

export async function checkout(request: Request, env: Env, fetcher = fetch) {
  let cors: Record<string, string> | undefined;
  try {
    const origin = originFor(env);
    if (request.headers.get("origin") !== origin)
      return json({ error: "Origen no permitido." }, 403);
    cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      Vary: "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json({ error: "Método no permitido." }, 405, cors);
    const { mode, key } = paymentConfig(env, true);
    const stripe = stripeClient(key, fetcher);
    const db = supabaseClient(env, fetcher);
    const user = await db.user(request.headers.get("authorization"));
    const [order] = await db.rpc<Order[]>("prepare_premium_checkout", {
      p_mode: mode,
      p_user_id: user.id,
    });
    if (!order) throw new Error("No checkout order");
    let session: Session;
    if (order.session_id) {
      session = await stripe<Session>("checkout/sessions/" + encodeURIComponent(order.session_id));
    } else {
      // Stripe idempotency keys may be removed after 24h. Never recreate an old
      // unbound checkout automatically when its original outcome is unknown.
      if (Date.now() - Date.parse(order.created_at) >= 23 * 60 * 60 * 1000) {
        throw new RequestError(
          409,
          "Hay un intento de pago pendiente de revisar. Contacta con soporte.",
        );
      }
      const fields = new URLSearchParams({
        mode: "payment",
        "payment_method_types[0]": "card",
        client_reference_id: order.order_id,
        "line_items[0][price_data][currency]": CURRENCY,
        "line_items[0][price_data][unit_amount]": String(PRICE_CENTS),
        "line_items[0][price_data][product_data][name]": "OpoTest Premium · Auxiliar SMS · 90 días",
        "line_items[0][quantity]": "1",
        success_url: `${origin}/pago?order=${order.order_id}`,
        cancel_url: `${origin}/pago?order=${order.order_id}&cancel=1`,
      });
      for (const [key, value] of Object.entries({
        product: PRODUCT,
        stripe_mode: mode,
        order_id: order.order_id,
        user_id: user.id,
      })) {
        fields.set(`metadata[${key}]`, value);
        fields.set(`payment_intent_data[metadata][${key}]`, value);
      }
      session = await stripe<Session>("checkout/sessions", {
        method: "POST",
        headers: {
          "Idempotency-Key": order.order_id,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: fields,
      });
      if (!sessionMatches(mode, session, order.order_id, user.id))
        throw new Error("Checkout mismatch");
      await db.rpc("bind_premium_checkout", {
        p_mode: mode,
        p_user_id: user.id,
        p_order_id: order.order_id,
        p_session_id: session.id,
      });
    }
    if (!sessionMatches(mode, session, order.order_id, user.id))
      throw new Error("Checkout mismatch");
    if (session.status !== "open") {
      return json({ confirmation: `/pago?order=${order.order_id}` }, 200, cors);
    }
    const redirect = session.url && new URL(session.url);
    if (!redirect || redirect.origin !== "https://checkout.stripe.com")
      throw new Error("Invalid Checkout URL");
    return json({ url: redirect.href }, 200, cors);
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status, cors);
    console.error(
      "premium-checkout",
      error instanceof Error ? error.message : "Unexpected failure",
    );
    return json({ error: "No hemos podido abrir el pago. Inténtalo de nuevo." }, 502, cors);
  }
}

export async function signatureValid(
  raw: string,
  header: string,
  secret: string,
  now = Date.now(),
) {
  const values = header.split(",").map((part) => part.trim().split("=", 2));
  const times = values.filter(([key]) => key === "t");
  const time = times[0]?.[1];
  if (
    times.length !== 1 ||
    !time ||
    !/^\d+$/.test(time) ||
    Math.abs(Math.floor(now / 1000) - Number(time)) > 300
  )
    return false;
  const candidates = values.filter(([key, value]) => key === "v1" && /^[0-9a-f]{64}$/.test(value));
  if (candidates.length === 0) return false;
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const checks = await Promise.all(
    candidates.map(([, value]) =>
      crypto.subtle.verify(
        "HMAC",
        key,
        Uint8Array.from(value.match(/../g)!, (part) => parseInt(part, 16)),
        text.encode(`${time}.${raw}`),
      ),
    ),
  );
  return checks.some(Boolean);
}

const SESSION_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
]);
const REFUND_EVENTS = new Set(["charge.refunded", "refund.created", "refund.updated"]);
const DISPUTE_EVENTS = new Set([
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
]);

export async function webhook(request: Request, env: Env, fetcher = fetch) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let config: ReturnType<typeof paymentConfig>;
  try {
    config = paymentConfig(env, false);
  } catch {
    return json({ error: "Webhook unavailable" }, 503);
  }
  const { mode, key, secret } = config;
  const raw = await request.text();
  if (!(await signatureValid(raw, request.headers.get("stripe-signature") ?? "", secret))) {
    return json({ error: "Invalid signature" }, 400);
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(raw);
    if (
      event.livemode !== (mode === "live") ||
      !event.id?.startsWith("evt_") ||
      !event.data?.object?.id
    ) {
      return json({ error: "Unexpected Stripe event mode" }, 400);
    }
  } catch {
    return json({ error: "Invalid event" }, 400);
  }

  try {
    const stripe = stripeClient(key, fetcher);
    const db = supabaseClient(env, fetcher);
    const currentIntent = (id: string) =>
      stripe<Intent>("payment_intents/" + encodeURIComponent(id) + "?expand%5B%5D=latest_charge");
    const persist = (
      link: NonNullable<ReturnType<typeof orderLink>>,
      signal: string,
      args: Record<string, string> = {},
      id = event.id,
    ) =>
      db.rpc("apply_premium_stripe_event", {
        ...link,
        p_mode: mode,
        p_event_id: id,
        p_signal: signal,
        ...args,
      });
    const disputeSignal = (status: string) =>
      status === "won" || status === "warning_closed"
        ? "dispute_won"
        : status === "lost"
          ? "dispute_lost"
          : "dispute_open";
    const applyDispute = (
      link: NonNullable<ReturnType<typeof orderLink>>,
      dispute: Dispute,
      intent: string,
      id?: string,
    ) =>
      persist(
        link,
        disputeSignal(dispute.status),
        {
          p_payment_intent_id: intent,
          p_dispute_id: dispute.id,
        },
        id,
      );

    async function confirmFullRefund(intent: Intent) {
      if ((intent.latest_charge?.amount_refunded ?? 0) < PRICE_CENTS) return false;
      let sum = 0;
      let after = "";
      for (;;) {
        const params = new URLSearchParams({ payment_intent: intent.id, limit: "100" });
        if (after) params.set("starting_after", after);
        const refunds = await stripe<{
          data: { id: string; status: string; amount: number }[];
          has_more: boolean;
        }>("refunds?" + params);
        sum += refunds.data
          .filter((refund) => refund.status === "succeeded")
          .reduce((total, refund) => total + refund.amount, 0);
        if (sum >= PRICE_CENTS) return true;
        if (!refunds.has_more) return false;
        const next = refunds.data.at(-1)?.id;
        if (!next || next === after) throw new Error("Invalid refund pagination");
        after = next;
      }
    }

    if (SESSION_EVENTS.has(event.type)) {
      const session = await stripe<Session>(
        "checkout/sessions/" + encodeURIComponent(event.data.object.id),
      );
      const link = orderLink(mode, session.metadata);
      if (!link) return json({ received: true });
      if (!sessionMatches(mode, session, link.p_order_id, link.p_user_id))
        throw new Error("Stripe session does not match the order");
      const sessionArgs = { p_session_id: session.id };
      if (
        session.payment_status === "paid" &&
        session.status === "complete" &&
        session.payment_intent
      ) {
        const intent = await currentIntent(session.payment_intent);
        const intentLink = orderLink(mode, intent.metadata);
        if (
          intent.id !== session.payment_intent ||
          intent.livemode !== (mode === "live") ||
          intent.status !== "succeeded" ||
          intent.amount_received !== PRICE_CENTS ||
          intent.currency !== CURRENCY ||
          intentLink?.p_user_id !== link.p_user_id ||
          intentLink.p_order_id !== link.p_order_id
        ) {
          throw new Error("Stripe intent does not confirm this purchase");
        }
        if (await confirmFullRefund(intent)) {
          await persist(link, "refunded", { p_payment_intent_id: intent.id }, event.id + ":refund");
        }
        if (intent.latest_charge?.disputed) {
          const disputes = await stripe<{ data: Dispute[]; has_more: boolean }>(
            "disputes?" + new URLSearchParams({ payment_intent: intent.id, limit: "100" }),
          );
          if (!disputes.data.length || disputes.has_more)
            throw new Error("Unable to reconcile Stripe disputes");
          for (const dispute of disputes.data) {
            await applyDispute(link, dispute, intent.id, event.id + ":" + dispute.id);
          }
        }
        await persist(link, "paid", { ...sessionArgs, p_payment_intent_id: intent.id });
      } else if (session.status === "expired") {
        await persist(link, "expired", sessionArgs);
      } else if (event.type === "checkout.session.async_payment_failed") {
        await persist(link, "failed", sessionArgs);
      } else if (event.type === "checkout.session.async_payment_succeeded") {
        throw new Error("Stripe has not confirmed the payment yet");
      }
    } else if (REFUND_EVENTS.has(event.type) && event.data.object.payment_intent) {
      const intent = await currentIntent(event.data.object.payment_intent);
      const link = orderLink(mode, intent.metadata);
      if (link && intent.livemode === (mode === "live") && (await confirmFullRefund(intent))) {
        await persist(link, "refunded", { p_payment_intent_id: intent.id });
      }
    } else if (DISPUTE_EVENTS.has(event.type)) {
      const dispute = await stripe<Dispute>("disputes/" + encodeURIComponent(event.data.object.id));
      const intent = await currentIntent(dispute.payment_intent);
      const link = orderLink(mode, intent.metadata);
      if (link && intent.livemode === (mode === "live"))
        await applyDispute(link, dispute, intent.id);
    }
    return json({ received: true });
  } catch (error) {
    console.error("stripe-webhook", error instanceof Error ? error.message : "Unexpected failure");
    return json({ error: "Event processing failed" }, 502);
  }
}
