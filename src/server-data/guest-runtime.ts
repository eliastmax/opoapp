import { guestResponse, type GuestGateway } from "./guest-gateway";

function guestConfig(): GuestGateway | null {
  if (process.env.OPONEXUS_GUEST_EVAL !== "enabled") return null;
  try {
    const origin = new URL(process.env.OPONEXUS_GUEST_ORIGIN ?? "");
    const backend = new URL(process.env.SUPABASE_URL ?? "");
    const secret = process.env.OPONEXUS_GUEST_SUPABASE_KEY ?? "";
    const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
    const identityKey = process.env.OPONEXUS_GUEST_IDENTITY_KEY;
    if (
      origin.protocol !== "https:" ||
      origin.href !== origin.origin + "/" ||
      backend.protocol !== "https:" ||
      backend.href !== backend.origin + "/" ||
      !/^[a-z0-9]{20}\.supabase\.co$/.test(backend.hostname) ||
      !/^sb_secret_[A-Za-z0-9_-]+$/.test(secret)
    )
      return null;
    const canTransfer =
      /^sb_publishable_[A-Za-z0-9_-]+$/.test(publicKey) &&
      typeof identityKey === "string" &&
      /^[A-Fa-f0-9]{64}$/.test(identityKey);
    return {
      origin: origin.origin,
      identityKey: canTransfer ? identityKey : undefined,
      async call(op, secretHash, body) {
        const res = await fetch(new URL("/rest/v1/rpc/eli24_guest", backend), {
          method: "POST",
          headers: { apikey: secret, "content-type": "application/json" },
          body: JSON.stringify({ p_op: op, p_secret_hash: secretHash, p_body: body }),
          redirect: "error",
          signal: AbortSignal.timeout(3800),
        });
        if (!res.ok) throw Error("Guest evaluation RPC unavailable");
        return res.json();
      },
      verifiedUser: canTransfer
        ? async (token) => {
            const res = await fetch(new URL("/auth/v1/user", backend), {
              headers: { apikey: publicKey, authorization: `Bearer ${token}` },
              redirect: "error",
              signal: AbortSignal.timeout(2800),
            });
            if (!res.ok) return null;
            const user = (await res.json()) as {
              id?: unknown;
              email?: unknown;
              email_confirmed_at?: unknown;
              is_anonymous?: unknown;
            };
            if (
              typeof user.id !== "string" ||
              typeof user.email !== "string" ||
              typeof user.email_confirmed_at !== "string" ||
              !user.email_confirmed_at ||
              user.is_anonymous === true
            )
              return null;
            return { id: user.id, email: user.email };
          }
        : undefined,
    };
  } catch {
    return null;
  }
}

export function maybeGuestResponse(request: Request) {
  if (new URL(request.url).pathname !== "/api/guest-assessment") return undefined;
  return guestResponse(request, guestConfig());
}
