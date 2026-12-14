import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "tsup";

const EXTERNAL = [
  /^react(\/.+)?$/,
  /^react-dom(\/.+)?$/,
  /^date-fns(\/.+)?$/,
  /^pdfjs-dist(\/.+)?$/,
  /^react-pdf(\/.+)?$/,
  /^recharts(\/.+)?$/,
  "canvas-confetti",
  /^embla-carousel.*$/,
  "cmdk",
  "vaul",
  /^react-hook-form(\/.+)?$/,
  /^react-day-picker(\/.+)?$/,
  "next-themes",
  /^lucide-react(\/.+)?$/,
  "sonner",
  "input-otp",
  "qrcode",
  /^react-resizable-panels(\/.+)?$/,
  "class-variance-authority",
  "clsx",
  "tailwind-merge",
  /^@radix-ui\/.+/,
];

function stripDuplicateUseClient(content: string): string {
  return content.replace(
    /^('use client';\r?\n(?:"use strict";\r?\n)?)(?:["']use client["'];?)/,
    "$1"
  );
}

export default defineConfig((options) => {
  if (!options.watch) {
    rmSync("dist", { recursive: true, force: true });
  }

  return [
    // 1. Client Components & Interactive Modules ('use client' banner)
    {
      entry: {
        index: "src/index.ts",
        pdf: "src/data-display/pdf-viewer.tsx",
        button: "src/forms/button.tsx",
        dialog: "src/overlays/dialog.tsx",
        card: "src/layout/card.tsx",
        badge: "src/data-display/badge.tsx",
        input: "src/forms/input.tsx",
        "data-table": "src/data-display/data-table.tsx",
        table: "src/data-display/table.tsx",
        select: "src/forms/select.tsx",
        form: "src/forms/form.tsx",
        sheet: "src/overlays/sheet.tsx",
        drawer: "src/overlays/drawer.tsx",
        popover: "src/core/popover.tsx",
        tooltip: "src/overlays/tooltip.tsx",
        calendar: "src/core/calendar.tsx",
        "date-range-picker": "src/core/date-range-picker.tsx",
        command: "src/overlays/command.tsx",
        chart: "src/data-display/chart.tsx",
        carousel: "src/data-display/carousel.tsx",
      },
      format: ["esm", "cjs"],
      dts: true,
      sourcemap: true,
      clean: false,
      splitting: false,
      injectStyle: false,
      banner: {
        js: "'use client';",
      },
      external: EXTERNAL,
      async onSuccess() {
        for (const file of readdirSync("dist")) {
          if (!file.endsWith(".js") && !file.endsWith(".cjs")) continue;
          if (file === "utils.js" || file === "utils.cjs") continue;
          const fullPath = join("dist", file);
          const content = readFileSync(fullPath, "utf8");
          const cleaned = stripDuplicateUseClient(content);
          if (cleaned !== content) {
            writeFileSync(fullPath, cleaned, "utf8");
          }
        }
      },
    },
    // 2. Lightweight Pure Hooks Subpath (zero Radix/Recharts/Lucide bloat)
    {
      entry: {
        hooks: "src/hooks/index.ts",
      },
      format: ["esm", "cjs"],
      dts: true,
      sourcemap: true,
      clean: false,
      splitting: false,
      injectStyle: false,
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
    // 3. Dedicated Hook Entry Point (Isolated build eliminates shared DTS chunks e.g. use-toast-[hash].d.ts)
    {
      entry: {
        "hooks/use-toast": "src/hooks/use-toast.ts",
      },
      format: ["esm", "cjs"],
      dts: true,
      sourcemap: true,
      clean: false,
      splitting: false,
      injectStyle: false,
      banner: {
        js: "'use client';",
      },
      external: EXTERNAL,
    },
    // 4. Universal / Server-Safe Utilities (Zero 'use client' directive)
    {
      entry: {
        utils: "src/utils.ts",
      },
      format: ["esm", "cjs"],
      dts: true,
      sourcemap: true,
      clean: false,
      splitting: false,
      injectStyle: false,
      external: EXTERNAL,
    },
  ];
});
