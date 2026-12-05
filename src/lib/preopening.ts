// Host-level Netlify privacy remains mandatory. This is a separate application guard.
export function protectPreopeningResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.delete("Set-Cookie");
  headers.append("Content-Security-Policy", "connect-src 'none'; form-action 'none'");
  return new Response(response.body, {
    status: response.status, statusText: response.statusText, headers,
  });
}

// Preview only: no SSR private pages, auth, legal bundle, guest data or commerce.
export function preopeningResponse(request: Request): Response | null {
  const path = new URL(request.url).pathname;
  const read = request.method === "GET" || request.method === "HEAD";
  if (read && path === "/") return null;
  const robots = read && path === "/robots.txt";
  return protectPreopeningResponse(new Response(request.method === "HEAD" ? null :
    robots ? "User-agent: *\nDisallow: /\n" : "OpoNexus todavía no está abierto.", {
      status: robots ? 200 : 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    }));
}
