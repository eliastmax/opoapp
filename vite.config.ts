// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { existsSync, readFileSync } from "node:fs";
import { defineConfig as defineLovableConfig } from "@lovable.dev/vite-tanstack-config";
import { defineConfig, loadEnv } from "vite";
import { isLegalBundle } from "./src/lib/legal-documents";

export default defineConfig((env) => {
  const { VITE_OPONEXUS_LEGAL_RELEASE } = loadEnv(
    env.mode,
    process.cwd(),
    "VITE_OPONEXUS_LEGAL_RELEASE",
  );
  const preopeningEnv = loadEnv(env.mode, process.cwd(), ["VITE_", "OPONEXUS_"]);
  if (preopeningEnv.VITE_OPONEXUS_TECHNICAL_PREOPENING === "enabled") {
    const hasFeature = Object.entries(preopeningEnv).some(
      ([name, value]) => name.startsWith("VITE_OPONEXUS_") &&
        name !== "VITE_OPONEXUS_TECHNICAL_PREOPENING" && value === "enabled",
    );
    if (preopeningEnv.VITE_SUPABASE_URL !== "https://oponexus-preapertura.invalid" ||
        preopeningEnv.VITE_SUPABASE_PUBLISHABLE_KEY !== "sb_publishable_oponexus_preapertura_offline" ||
        preopeningEnv.OPONEXUS_GUEST_EVAL === "enabled" || hasFeature) {
      throw new Error("Technical preopening requires an inert backend and all other review/release features off");
    }
  }
  const legalBundlePath = "src/server-data/eli23-approved.generated.json";
  const legalEnabled = VITE_OPONEXUS_LEGAL_RELEASE === "enabled";
  // A disabled route does not prevent Vite from bundling an existing JSON import.
  // Keep the entire artifact out of disabled builds and hosted previews.
  if (!legalEnabled && existsSync(legalBundlePath)) {
    throw new Error("Remove the legal document bundle before building with legal release disabled");
  }
  if (legalEnabled) {
    if (process.env.CONTEXT && process.env.CONTEXT !== "production") {
      throw new Error("Legal release is not available in Netlify previews");
    }
    let ready = false;
    try {
      ready = isLegalBundle(JSON.parse(readFileSync(legalBundlePath, "utf8")));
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
