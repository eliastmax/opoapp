// Run from the repository root against the exact built Netlify artifact.
// No sockets are opened: this invokes the bundled request handler directly.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const canonical = "https://oponexus.es";
const paths = ["/legal/aviso", "/legal/privacidad", "/legal/condiciones"];
let external = 0;
globalThis.fetch = async () => {
  external++;
  throw new Error("Outbound fetch is disabled for this verification");
};
const compiled = pathToFileURL(resolve(".netlify/functions-internal/server/server.mjs"));
const { default: handle } = await import(compiled.href);
const request = (origin, path, method = "GET") => handle(new Request(origin + path, { method }));

for (const path of paths) {
  const page = await request(canonical, path);
  assert.equal(page.status, 200, `Missing canonical legal page: ${path}`);
  assert.match(page.headers.get("content-type") ?? "", /^text\/html\b/i);
  assert.equal(page.headers.get("cache-control"), "no-store");
  // Do not display, copy or record document text.
  await page.body?.cancel();
  const head = await request(canonical, path, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  const preview = await request("https://preview.example.invalid", path);
  assert.equal(preview.status, 404, `Legal page exposed outside canonical origin: ${path}`);
  await preview.body?.cancel();
}
for (const path of ["/auth?mode=signup", "/auth?mode=login", "/auth/recovery"]) {
  const page = await request(canonical, path);
  assert.equal(page.status, 200, `Unexpected auth page response: ${path}`);
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  await page.body?.cancel();
}
assert.equal(external, 0);
console.log("PASS: canonical legal pages, preview isolation and auth response headers (offline)");
process.exit(0);
