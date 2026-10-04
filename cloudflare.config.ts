import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "tokyo-flyer",
    compatibilityDate: "2026-10-01",
    domains: ["flying.ragsdale.dev"],
    workersDev: false,
    previewUrls: false,
  },
});
