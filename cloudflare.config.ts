import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "adruva-crm",
    compatibilityDate: "2026-12-01",
    entrypoint: "./cloudflare/worker.js",
    domains: ["crm.adruvawebtest.online"],
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: {
      enabled: true,
      headSamplingRate: 1,
      logs: {
        enabled: true,
        invocationLogs: true,
        persist: true,
      },
      traces: {
        enabled: true,
        headSamplingRate: 1,
        persist: true,
      },
    },
    env: {
      ASSETS: bindings.assets(),
      R2_BUCKET: bindings.r2({ name: "adruva-crm-files" }),
      SUPABASE_URL: bindings.text("https://lzlzkruqpmosysdzyzoz.supabase.co"),
      SUPABASE_ANON_KEY: bindings.text("sb_publishable_72oiMrzxVRBwkmPQXFSg4Q_p-_YgERo"),
    },
  },
});
