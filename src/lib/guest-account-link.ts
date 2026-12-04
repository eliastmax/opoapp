type History = { topic: string; topicId?: string; score: number; total: number; reinforce: string[] };
const endpoint = "/api/guest-assessment";
const pending = "oponexus:pending-guest-transfer";

function pendingInBrowser() {
  try {
    return window.localStorage.getItem(pending) === "1";
  } catch {
    return false;
  }
}
function markPending(value: boolean) {
  try {
    if (value) window.localStorage.setItem(pending, "1");
    else window.localStorage.removeItem(pending);
  } catch {
    /* Optional UX hint only; never used for authorization. */
  }
}

async function action(
  op: "bind" | "claim" | "history",
  body: { email?: string } = {},
  token?: string,
) {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action: op, ...body }),
      signal: AbortSignal.timeout(5500),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function bindGuestEvaluation(email: string) {
  const result = await action("bind", { email });
  if (result?.status !== "bound") return false;
  markPending(true);
  return true;
}

export async function transferGuestEvaluation(token: string) {
  if (!pendingInBrowser()) return false;
  const result = await action("claim", {}, token);
  if (result?.status === "claimed") {
    markPending(false);
    return true;
  }
  if (result?.status === "none") markPending(false);
  return false;
}

export async function readGuestHistory(token: string): Promise<History[]> {
  const result = await action("history", {}, token);
  return Array.isArray(result?.evaluations) ? result.evaluations : [];
}
