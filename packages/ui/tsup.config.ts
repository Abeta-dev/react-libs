import { rmSync } from "node:fs";
import { defineConfig } from "tsup";
import { cleanDuplicateUseClientInFiles } from "../../scripts/tsup-helpers.mjs";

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
  /^@base-ui\/react(\/.*)?$/,
];

function leafEntries(leaves: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(leaves).map(([name, src]) => [`leaves/${name}/index`, src])
  );
}

function entryOutputFiles(entry: Record<string, string>): string[] {
  return Object.keys(entry).flatMap((name) => [`${name}.js`, `${name}.cjs`]);
}

const LEAF_BATCH_A: Record<string, string> = {
  pdf: "src/data-display/pdf-viewer.tsx",
  "pdf-canvas": "src/data-display/pdf-canvas-viewer.tsx",
  button: "src/forms/button.tsx",
  dialog: "src/overlays/dialog.tsx",
  "responsive-dialog": "src/overlays/responsive-dialog.tsx",
  "accessible-tab-bar": "src/navigation/accessible-tab-bar.tsx",
  "app-splash-screen": "src/feedback/app-splash-screen.tsx",
  "error-boundary": "src/feedback/error-boundary.tsx",
  "error-state": "src/feedback/error-state.tsx",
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
  "range-slider": "src/forms/range-slider.tsx",
  "info-tip": "src/overlays/info-tip.tsx",
  chip: "src/forms/chip.tsx",
};

const LEAF_BATCH_B: Record<string, string> = {
  "native-select": "src/forms/native-select.tsx",
  "countdown-undo-toast": "src/feedback/countdown-undo-toast.tsx",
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
  "mobile-bottom-nav": "src/navigation/mobile-bottom-nav.tsx",
  skeleton: "src/feedback/skeleton.tsx",
  label: "src/forms/label.tsx",
  textarea: "src/forms/textarea.tsx",
};

const LEAF_BATCH_C: Record<string, string> = {
  "country-picker": "src/forms/country-picker.tsx",
  "percentage-split-editor": "src/forms/percentage-split-editor.tsx",
  "async-combobox": "src/forms/async-combobox.tsx",
  "delta-pill": "src/data-display/delta-pill.tsx",
  sparkline: "src/data-display/sparkline.tsx",
  "device-frame": "src/layout/device-frame.tsx",
  "markdown-inline": "src/data-display/markdown-inline.tsx",
  "link-preview-card": "src/data-display/link-preview-card.tsx",
  "composer-command-menu": "src/overlays/composer-command-menu.tsx",
  "section-anchor-bar": "src/navigation/section-anchor-bar.tsx",
};

const LEAF_BATCH_D: Record<string, string> = {
  accordion: "src/data-display/accordion.tsx",
  "aspect-ratio": "src/layout/aspect-ratio.tsx",
  avatar: "src/data-display/avatar.tsx",
  breadcrumb: "src/navigation/breadcrumb.tsx",
  "button-group": "src/forms/button-group.tsx",
  checkbox: "src/forms/checkbox.tsx",
  collapsible: "src/data-display/collapsible.tsx",
  item: "src/core/item.tsx",
  progress: "src/feedback/progress.tsx",
  "radio-group": "src/forms/radio-group.tsx",
  separator: "src/layout/separator.tsx",
  toggle: "src/forms/toggle.tsx",
  "toggle-group": "src/forms/toggle-group.tsx",
};

export default defineConfig((options) => {
  if (!options.watch) {
    rmSync("dist", { recursive: true, force: true });
  }

  return [
    // 1a. Zero-Heavy-Optional-Peer Root Barrel (isolated DTS worker keeps peak heap bounded;
    // Zero @radix-ui/* packages remain: @base-ui/react + sonner/input-otp/react-resizable-panels
    // are optional peers, while 59 zero-dependency leaf subpaths require zero @radix-ui/* and zero @base-ui/* peers)
    {
      entry: {
        index: "src/index.ts",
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
        cleanDuplicateUseClientInFiles("dist", ["index.js", "index.cjs"]);
      },
    },
    // 1b. Standalone Client Leaf Micro-Bundles (Batch A — isolated per-leaf dirs for Tailwind v4 @source)
    {
      entry: leafEntries(LEAF_BATCH_A),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_A)));
      },
    },
    // 1c. Standalone Client Leaf Micro-Bundles (Batch B — isolated per-leaf dirs for Tailwind v4 @source)
    {
      entry: leafEntries(LEAF_BATCH_B),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_B)));
      },
    },
    // 1d. Standalone Client Leaf Micro-Bundles (Batch C — Zero-Radix Data/Input & Content/Layout Leaves)
    {
      entry: leafEntries(LEAF_BATCH_C),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_C)));
      },
    },
    // 1e. Standalone Client Leaf Micro-Bundles (Batch D — Native Zero-Radix Core Primitives)
    {
      entry: leafEntries(LEAF_BATCH_D),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_D)));
      },
    },
    // 2. Lightweight Pure Hooks Subpath Facade (zero Radix/Base UI/Recharts/Lucide bloat)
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
