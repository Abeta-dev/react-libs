import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { abetaVitePlugin } from "@abeta.dev/core/vite";

export default defineConfig({
  // Subpath SPA deployments (e.g., SSO admin portals mounted under /admin/):
  // base: '/admin/',

  // `abetaVitePlugin()` sets `enforce: "post"`, so placing it first still runs after
  // `tailwindcss()` and `react()`, wiring `build.rolldownOptions.onLog` on Vite 8 (Rolldown)
  // or `build.rollupOptions.onwarn` on Vite 5/6/7 (Rollup) with zero `'use client'`
  // `MODULE_LEVEL_DIRECTIVE` or `rollupOptions`/`rolldownOptions` conflict warnings.
  plugins: [abetaVitePlugin(), tailwindcss(), react()],
});
