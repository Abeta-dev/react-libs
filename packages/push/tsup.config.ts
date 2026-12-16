import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "tsup";

const EXTERNAL = [
  /^react(\/.+)?$/,
  /^react-dom(\/.+)?$/,
  /^firebase(\/.+)?$/,
];

export default defineConfig(() => {
  rmSync("dist", { recursive: true, force: true });
  return [
    // 1. Pure Universal / RSC / Headless Push Client & VAPID Adapter (Zero 'use client', zero React, zero firebase)
    {
      entry: ["src/index.ts"],
      format: ["cjs", "esm"],
      dts: true,
      clean: false,
      splitting: false,
      outDir: "dist",
      external: EXTERNAL,
    },
    // 2. Isolated Optional Firebase Cloud Messaging Web Adapter (Zero 'use client', zero React)
    {
      entry: {
        "fcm/index": "src/fcm/index.ts",
      },
      format: ["cjs", "esm"],
      dts: true,
      clean: false,
      splitting: false,
      outDir: "dist",
      external: EXTERNAL,
    },
    // 3. Zero-React Service Worker Push Runtime (Runs in ServiceWorkerGlobalScope)
    {
      entry: {
        "sw/index": "src/sw/index.ts",
      },
      format: ["cjs", "esm"],
      dts: true,
      clean: false,
      splitting: false,
      outDir: "dist",
      external: EXTERNAL,
    },
    // 4. React Client Provider, Hooks & WCAG 2.2 AA Push/Inbox UI ('use client')
    {
      entry: {
        "react/index": "src/react/index.ts",
      },
      format: ["cjs", "esm"],
      dts: true,
      clean: false,
      splitting: false,
      outDir: "dist",
      banner: {
        js: "'use client';",
      },
      external: EXTERNAL,
      async onSuccess() {
        for (const rel of ["react/index.js", "react/index.cjs"]) {
          const fullPath = join("dist", rel);
          const content = readFileSync(fullPath, "utf8");
          const cleaned = content.replace(
            /^('use client';\r?\n(?:"use strict";\r?\n)?)(?:["']use client["'];?\r?\n?)/,
            "$1",
          );
          if (cleaned !== content) {
            writeFileSync(fullPath, cleaned, "utf8");
          }
        }
      },
    },
  ];
});
