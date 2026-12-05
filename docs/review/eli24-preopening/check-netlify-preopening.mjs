import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import handler from "../../../.netlify/functions-internal/server/server.mjs";
const root = new URL("https://oponexus.es");
const requests = [
  ["GET", "/", 200],
  ["GET", "/robots.txt", 200],
  ["GET", "/auth?mode=signup", 404],
  ["GET", "/auth/recovery", 404],
  ["GET", "/inicio", 404],
  ["GET", "/planes", 404],
  ["GET", "/sitemap.xml", 404],
  ["GET", "/aviso-legal", 404],
  ["GET", "/.netlify/functions/server", 404],
  ["POST", "/auth/v1/signup", 404],
  ["POST", "/api/checkout", 404],
  ["POST", "/", 404],
];
for (const [method, path, status] of requests) {
  const response = await handler(new Request(new URL(path, root), { method }), {});
  assert.equal(response.status, status, method+" "+path);
  assert.match(response.headers.get("x-robots-tag") ?? "", /noindex/);
  assert.match(response.headers.get("content-security-policy") ?? "", /connect-src 'none'; form-action 'none'/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.has("set-cookie"), false);
  if (path === "/robots.txt") assert.match(await response.text(), /Disallow: \//);
  if (status===200 && path==="/") assert.match(await response.text(), /OpoNexus/i);
}
assert.match(readFileSync("dist/_headers","utf8"), /X-Robots-Tag: noindex/);
assert.match(readFileSync("dist/robots.txt","utf8"), /Disallow: \//);
console.log("PASS: portada aislada, 10 rutas/op. cerradas, cabeceras SSR y estáticas");
