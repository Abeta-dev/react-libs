import { rmSync } from "node:fs";
import { defineConfig } from "tsup";
import { cleanDuplicateUseClientInFiles } from "../../scripts/tsup-helpers.mjs";

const EXTERNAL = [
  /^react(\/.+)?$/,
  "clsx",
  "tailwind-merge",
];

export default defineConfig((options) => {
  if (!options.watch) {
    rmSync("dist", { recursive: true, force: true });
  }

  return [
    // 1. Universal / Server-Safe Pure Utilities, Media Codecs & Vite Helpers (Zero React, Zero client directive)
    {
      entry: {
        index: "src/index.ts",
        utils: "src/utils.ts",
        media: "src/media/index.ts",
        vite: "src/vite.ts",
      },
      format: ["esm", "cjs"],
      dts: true,
      sourcemap: true,
      clean: false,
      splitting: false,
      external: EXTERNAL,
    },
    // 2. SSR-Safe Lightweight Pure React Hooks ('use client' banner, zero Radix/Lucide/Recharts)
    {
      entry: {
        hooks: "src/hooks/index.ts",
      },
      format: ["esm", "cjs"],
      dts: true,
      sourcemap: true,
      clean: false,
      splitting: false,
      banner: {
        js: "'use client';",
      },
      external: EXTERNAL,
      async onSuccess() {
        cleanDuplicateUseClientInFiles("dist", ["hooks.js", "hooks.cjs"]);
      },
    },
  ];
});
