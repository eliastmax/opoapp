import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/^(VITE_|OPONEXUS_|SUPABASE_|STRIPE_)/.test(name)) delete env[name];
}
Object.assign(env, {
  NITRO_PRESET: "netlify",
  VITE_OPONEXUS_TECHNICAL_PREOPENING: "enabled",
  VITE_SUPABASE_URL: "https://oponexus-preapertura.invalid",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_oponexus_preapertura_offline",
});
const build = spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build"], { env, stdio: "inherit" });
if (build.status !== 0) process.exit(1);
const ssr = ".netlify/functions-internal/server/server.mjs";
const marker = ".netlify/functions-internal/server";
if (!readdirSync(marker).includes("server.mjs") || !readFileSync(ssr, "utf8").length) {
  throw new Error("Missing generated Netlify SSR entry");
}
writeFileSync("dist/robots.txt", "User-agent: *\nDisallow: /\n");
writeFileSync("dist/_headers", "/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Cache-Control: no-store\n");
