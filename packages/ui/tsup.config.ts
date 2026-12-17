import { rmSync } from "node:fs";
import { defineConfig } from "tsup";
import {
  cleanDuplicateUseClientInDir,
  cleanDuplicateUseClientInFiles,
} from "../../scripts/tsup-helpers.mjs";

const EXTERNAL = [
  /^react(\/.+)?$/,
  /^react-dom(\/.+)?$/,
  /^@abeta\.dev\/core(\/.+)?$/,
  /^@tanstack\/react-table(\/.+)?$/,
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
  /^lucide-react(\/.+)?$/,
  "sonner",
  "input-otp",
  /^react-resizable-panels(\/.+)?$/,
  "class-variance-authority",
  "clsx",
  "tailwind-merge",
  /^@radix-ui\/.+/,
];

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
        "pdf-canvas": "src/data-display/pdf-canvas-viewer.tsx",
        button: "src/forms/button.tsx",
        dialog: "src/overlays/dialog.tsx",
        "responsive-dialog": "src/overlays/responsive-dialog.tsx",
        "accessible-tab-bar": "src/navigation/accessible-tab-bar.tsx",
        "error-boundary": "src/feedback/error-boundary.tsx",
        "empty-state": "src/feedback/empty-state.tsx",
        "rag-badge": "src/data-display/rag-badge.tsx",
        switch: "src/forms/switch.tsx",
        tabs: "src/navigation/tabs.tsx",
        slider: "src/forms/slider.tsx",
        "copy-button": "src/feedback/copy-button.tsx",
        "install-pwa-banner": "src/feedback/install-pwa-banner.tsx",
        "network-status-banner": "src/feedback/network-status-banner.tsx",
        "expiry-alert-strip": "src/feedback/expiry-alert-strip.tsx",
        toast: "src/feedback/toast.tsx",
        field: "src/forms/field.tsx",
        "input-group": "src/forms/input-group.tsx",
        "range-inputs": "src/forms/range-inputs.tsx",
        "data-sheet": "src/data-sheet/index.ts",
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
        combobox: "src/forms/combobox.tsx",
        "async-select": "src/forms/async-select.tsx",
        chart: "src/data-display/chart.tsx",
        carousel: "src/data-display/carousel.tsx",
        confetti: "src/feedback/success-micro-interaction.tsx",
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
        cleanDuplicateUseClientInDir("dist", ["utils.js", "utils.cjs"]);
      },
    },
    // 2. Lightweight Pure Hooks Subpath Facade (zero Radix/Recharts/Lucide bloat)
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
        cleanDuplicateUseClientInFiles("dist", ["hooks.js", "hooks.cjs"]);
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
    // 4. Universal / Server-Safe Utilities Facade (Zero 'use client' directive)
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
