// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { readFileSync } from "node:fs";
import { defineConfig as defineLovableConfig } from "@lovable.dev/vite-tanstack-config";
import { defineConfig, loadEnv } from "vite";
import { isLegalBundle } from "./src/lib/legal-documents";

export default defineConfig((env) => {
  const { VITE_OPONEXUS_LEGAL_RELEASE } = loadEnv(
    env.mode,
    process.cwd(),
    "VITE_OPONEXUS_LEGAL_RELEASE",
  );
  if (VITE_OPONEXUS_LEGAL_RELEASE === "enabled") {
    let ready = false;
    try {
      ready = isLegalBundle(JSON.parse(readFileSync("src/server-data/eli23-approved.generated.json", "utf8")));
    } catch {
      // Never log a document or personal information from the supplied bundle.
    }
    if (!ready) throw new Error("Legal release requires a verified document bundle");
  }
  return defineLovableConfig({
    tanstackStart: {
      server: { entry: "server" },
    },
  })(env);
});
