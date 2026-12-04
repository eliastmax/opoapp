import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";
const stage = process.argv[2],
  port = 17895,
  origin = "http://127.0.0.1:" + port,
  dist = resolve(stage, "dist");
const handler = (
  await import(pathToFileURL(resolve(stage, ".netlify/functions-internal/server/server.mjs")).href)
).default;
const mime = {
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".html": "text/html",
  ".ico": "image/x-icon",
};
http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin),
        filename = resolve(dist, "." + url.pathname);
      if (
        filename.startsWith(dist + sep) &&
        mime[extname(filename)] &&
        (await stat(filename)
          .then((s) => s.isFile())
          .catch(() => false))
      ) {
        res.writeHead(200, { "content-type": mime[extname(filename)] });
        res.end(await readFile(filename));
        return;
      }
      const result = await handler(new Request(url), {});
      result.headers.forEach((v, k) => res.setHeader(k, v));
      res.writeHead(result.status);
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch (e) {
      console.error(e);
      res.writeHead(500).end();
    }
  })
  .listen(port, "127.0.0.1");
