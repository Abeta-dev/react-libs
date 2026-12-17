import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "tsup";

const EXTERNAL = [
  /^react(\/.+)?$/,
  "clsx",
  "tailwind-merge",
];

function stripDuplicateUseClient(content: string): string {
  return content.replace(
    /^('use client';\r?\n(?:"use strict";\r?\n)?)(?:["']use client["'];?\r?\n?)/,
    "$1"
  );
}

export default defineConfig((options) => {
  if (!options.watch) {
    rmSync("dist", { recursive: true, force: true });
  }

  return [
    // 1. Universal / Server-Safe Pure Utilities (Zero React, Zero 'use client' directive)
    {
      entry: {
        index: "src/index.ts",
        utils: "src/utils.ts",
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
        for (const file of ["hooks.js", "hooks.cjs"]) {
          const fullPath = join("dist", file);
          if (!existsSync(fullPath)) continue;
          const content = readFileSync(fullPath, "utf8");
          const cleaned = stripDuplicateUseClient(content);
          if (cleaned !== content) {
            writeFileSync(fullPath, cleaned, "utf8");
          }
        }
      },
    },
  ];
});
