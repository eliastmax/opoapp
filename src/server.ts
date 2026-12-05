import { maybeGuestResponse } from "./server-data/guest-runtime";
import { renderErrorPage } from "./lib/error-page";
import { safeServerErrorEvent } from "./lib/safe-server-error";
import { legalResponse } from "./lib/legal-documents";
import { preopeningResponse, protectPreopeningResponse } from "./lib/preopening";

const legalEnabled = import.meta.env.VITE_OPONEXUS_LEGAL_RELEASE === "enabled";
const legalBundle = Object.values(
  import.meta.glob("./server-data/eli23-approved.generated.json", { eager: true, import: "default" }),
)[0];

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(request: Request, response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error("[app_ssr_error]", safeServerErrorEvent(request, "ssr-response"));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function protectAuthResponse(request: Request, response: Response): Response {
  // Both entry points can receive email link parameters. Do not retain or forward them.
  const path = new URL(request.url).pathname.replace(/\/$/, "");
  if (path !== "/auth" && path !== "/auth/recovery") return response;

  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  headers.set("referrer-policy", "no-referrer");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    if (import.meta.env.VITE_OPONEXUS_TECHNICAL_PREOPENING === "enabled") {
      const closed = preopeningResponse(request);
      if (closed) return closed;
      try {
        const handler = await getServerEntry();
        return protectPreopeningResponse(
          await normalizeCatastrophicSsrResponse(request, await handler.fetch(request, env, ctx)),
        );
      } catch {
        console.error("[app_ssr_error]", safeServerErrorEvent(request, "ssr-throw"));
        return protectPreopeningResponse(new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }));
      }
    }
    const guest = maybeGuestResponse(request);
    if (guest) return guest;
    const legal = legalResponse(request, legalBundle, legalEnabled);
    if (legal) return legal;
    let response: Response;
    try {
      const handler = await getServerEntry();
      response = await normalizeCatastrophicSsrResponse(request, await handler.fetch(request, env, ctx));
    } catch {
      console.error("[app_ssr_error]", safeServerErrorEvent(request, "ssr-throw"));
      response = new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return protectAuthResponse(request, response);
  },
};
