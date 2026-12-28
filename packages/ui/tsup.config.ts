import { rmSync } from "node:fs";
import { defineConfig } from "tsup";
import { annotatePureInFiles } from "../../scripts/annotate-pure.mjs";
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

const LEAF_BATCH_E: Record<string, string> = {
  // 8 Base UI overlays
  "alert-dialog": "src/overlays/alert-dialog.tsx",
  "context-menu": "src/overlays/context-menu.tsx",
  "dropdown-menu": "src/overlays/dropdown-menu.tsx",
  "hover-card": "src/overlays/hover-card.tsx",
  menubar: "src/navigation/menubar.tsx",
  "navigation-menu": "src/navigation/navigation-menu.tsx",
  "scroll-area": "src/layout/scroll-area.tsx",
  sidebar: "src/navigation/sidebar.tsx",
  // 7 Base UI composite leaves
  "confirm-dialog": "src/overlays/confirm-dialog.tsx",
  "create-entity-panel": "src/overlays/create-entity-panel.tsx",
  "diagnostic-quiz": "src/overlays/diagnostic-quiz.tsx",
  "filter-select": "src/forms/filter-select.tsx",
  "language-toggle": "src/core/language-toggle.tsx",
  "persona-dropdown": "src/navigation/persona-dropdown.tsx",
  "role-empty-state": "src/feedback/role-empty-state.tsx",
};

const LEAF_BATCH_W: Record<string, string> = {
  // 3 isolated optional-widget leaves (separate batch keeps zero cross-peer DTS chunks)
  "input-otp": "src/forms/input-otp.tsx",
  resizable: "src/layout/resizable.tsx",
  sonner: "src/feedback/sonner.tsx",
};

const LEAF_BATCH_F: Record<string, string> = {
  "active-filter-badge": "src/data-display/ActiveFilterBadge.tsx",
  alert: "src/feedback/alert.tsx",
  "amount-summary-card": "src/data-display/amount-summary-card.tsx",
  banner: "src/feedback/banner.tsx",
  "bilingual-tooltip": "src/data-display/bilingual-tooltip.tsx",
  "detail-grid": "src/layout/detail-grid.tsx",
  empty: "src/feedback/empty.tsx",
  "file-upload": "src/forms/file-upload.tsx",
  "image-viewer": "src/data-display/image-viewer.tsx",
  "info-list": "src/data-display/info-list.tsx",
  kbd: "src/core/kbd.tsx",
  "kpi-card": "src/data-display/kpi-card.tsx",
  "line-items-card": "src/data-display/line-items-card.tsx",
  "loading-state": "src/feedback/loading-state.tsx",
  "metric-ticker": "src/data-display/metric-ticker.tsx",
  "multi-select": "src/forms/multi-select.tsx",
  "onboarding-notice": "src/feedback/onboarding-notice.tsx",
  "onboarding-panel": "src/navigation/onboarding-panel.tsx",
  "page-header": "src/layout/page-header.tsx",
  pagination: "src/navigation/pagination.tsx",
};

const LEAF_BATCH_G: Record<string, string> = {
  "payment-ledger": "src/data-display/payment-ledger.tsx",
  "progress-ring": "src/feedback/progress-ring.tsx",
  "quota-card": "src/data-display/quota-card.tsx",
  "reaction-bar": "src/feedback/reaction-bar.tsx",
  "search-field": "src/forms/search-field.tsx",
  "skill-tag-cloud": "src/forms/skill-tag-cloud.tsx",
  spinner: "src/feedback/spinner.tsx",
  "status-badge": "src/data-display/status-badge.tsx",
  stepper: "src/navigation/stepper.tsx",
  timeline: "src/data-display/timeline.tsx",
  toaster: "src/feedback/toaster.tsx",
  typography: "src/core/typography.tsx",
  "workspace-banner": "src/feedback/workspace-banner.tsx",
  "checkpoint-runner": "src/feedback/checkpoint-runner.tsx",
  "match-score-gauge": "src/data-display/match-score-gauge.tsx",
  "pipeline-kanban": "src/data-display/pipeline-kanban.tsx",
  "proof-of-work-card": "src/data-display/proof-of-work-card.tsx",
  "proof-of-work-certificate": "src/data-display/proof-of-work-certificate.tsx",
  "radar-sweep": "src/data-display/radar-sweep.tsx",
  "salary-range-display": "src/data-display/salary-range-display.tsx",
};

export default defineConfig((options) => {
  if (!options.watch) {
    rmSync("dist", { recursive: true, force: true });
  }

  return [
    // 1a. Root Barrel (isolated DTS worker keeps peak heap bounded). Zero @radix-ui/* packages;
    // the barrel imports the optional peers @base-ui/react, sonner, input-otp and
    // react-resizable-panels, so barrel consumers must install them (leaf subpaths need none).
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
        // Top-level @__PURE__ annotations let bundlers drop unused barrel components.
        annotatePureInFiles(["dist/index.js"]);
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
    // 1f. Standalone Client Leaf Micro-Bundles (Batch E — Remaining Base UI Overlays & Composites)
    {
      entry: leafEntries(LEAF_BATCH_E),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_E)));
      },
    },
    // 1f-w. Standalone Client Leaf Micro-Bundles (Batch W — Isolated Optional Widget Peers: input-otp, resizable, sonner)
    {
      entry: leafEntries(LEAF_BATCH_W),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_W)));
      },
    },
    // 1g. Standalone Client Leaf Micro-Bundles (Batch F — Zero-Dependency UI Primitives & Enterprise Composites, Part 1)
    {
      entry: leafEntries(LEAF_BATCH_F),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_F)));
      },
    },
    // 1h. Standalone Client Leaf Micro-Bundles (Batch G — Zero-Dependency UI Primitives & Enterprise Composites, Part 2)
    {
      entry: leafEntries(LEAF_BATCH_G),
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
        cleanDuplicateUseClientInFiles("dist", entryOutputFiles(leafEntries(LEAF_BATCH_G)));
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
