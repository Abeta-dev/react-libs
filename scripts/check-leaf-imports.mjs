#!/usr/bin/env node
/**
 * scripts/check-leaf-imports.mjs
 *
 * Automated Leaf-Import Hygiene & Subpath Bundle Isolation Gate.
 *
 * Verifies:
 * 1. Source Import Hygiene:
 *    - Zero imports from deprecated `@abeta.dev/react-libs` inside `packages/*` or `examples/*`.
 *    - Zero imports from `@radix-ui/*` inside `packages/<pkg>/src/` or `src/`.
 *    - Zero barrel re-entry imports (`./index`, `../index`, `../../index`) inside `packages/ui/src/`.
 *    - Zero root `@abeta.dev/ui` barrel imports inside `packages/talent/src/` or `packages/india/src/`.
 * 2. Compiled Leaf-Bundle Isolation:
 *    - Zero `@radix-ui/*` imports across ALL compiled JS, CJS, DTS, and DCTS bundles in the repo.
 *    - `@abeta.dev/ui` root barrel (`.`) and lightweight UI leaf bundles never transitively pull
 *      heavy optional peers (`pdfjs-dist`, `react-pdf`, `recharts`, `jspdf`, `canvas-confetti`,
 *      `embla-carousel`, `cmdk`, `vaul`, `next-themes`, `react-day-picker`, `react-hook-form`,
 *      `@tanstack/react-table` — except on their dedicated leaf subpaths).
 *    - All 99 `ZERO_RADIX_LEAVES` compiled JS, CJS, and DTS outputs contain ZERO `@radix-ui/*`,
 *      `@base-ui/*`, `sonner`, `date-fns`, `input-otp`, `react-resizable-panels`, or heavy optional peers.
 *    - 100% root-to-leaf parity: every non-deprecated component module exported by `packages/ui/src/index.ts`
 *      has a standalone leaf export in `packages/ui/package.json` (zero root-barrel trap).
 *    - All 8 Base UI overlay leaves + 7 Base UI composites import ONLY `@base-ui/react` (zero `sonner`,
 *      `input-otp`, `react-resizable-panels`), while `./input-otp`, `./resizable`, and `./sonner` each
 *      isolate strictly their single respective optional peer.
 *    - `@abeta.dev/india` core (`.`) and `./react` never statically import `qrcode`
 *      (`qrcode` static binding is isolated exclusively to `@abeta.dev/india/upi-qr`).
 *    - `@abeta.dev/talent` never imports the `@abeta.dev/ui` root barrel (leaf subpaths only).
 *    - Pure server / RSC / headless bundles never import `react`, `react-dom`, or `@abeta.dev/ui`.
 * 3. Compiled Browser-Runtime Safety:
 *    - Zero unguarded `process.env` accesses across all compiled `.js` and `.cjs` bundles in the
 *      7 browser packages (`core`, `ui`, `india`, `talent`, `auth`, `analytics`, `push`; excludes Node-only `mcp`).
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = resolve(process.cwd());

const HEAVY_OPTIONAL_PEERS = [
  'pdfjs-dist',
  'react-pdf',
  'recharts',
  'jspdf',
  'canvas-confetti',
  'embla-carousel',
  'cmdk',
  'vaul',
  'next-themes',
  'react-day-picker',
  'react-hook-form',
  '@tanstack/react-table',
];

const ZERO_RADIX_FORBIDDEN = [
  '@radix-ui/',
  '@base-ui/',
  'sonner',
  'date-fns',
  'input-otp',
  'react-resizable-panels',
  ...HEAVY_OPTIONAL_PEERS,
];

const ZERO_RADIX_LEAVES = [
  'utils',
  'hooks',
  'hooks/use-toast',
  'accessible-tab-bar',
  'accordion',
  'active-filter-badge',
  'alert',
  'amount-summary-card',
  'app-splash-screen',
  'aspect-ratio',
  'async-combobox',
  'avatar',
  'badge',
  'banner',
  'bilingual-tooltip',
  'breadcrumb',
  'button',
  'button-group',
  'card',
  'checkbox',
  'checkpoint-runner',
  'chip',
  'collapsible',
  'composer-command-menu',
  'copy-button',
  'countdown-undo-toast',
  'country-picker',
  'data-table',
  'delta-pill',
  'detail-grid',
  'device-frame',
  'empty',
  'empty-state',
  'error-boundary',
  'error-state',
  'expiry-alert-strip',
  'field',
  'file-upload',
  'image-viewer',
  'info-list',
  'info-tip',
  'input',
  'input-group',
  'install-pwa-banner',
  'item',
  'kbd',
  'kpi-card',
  'label',
  'line-items-card',
  'link-preview-card',
  'loading-state',
  'markdown-inline',
  'match-score-gauge',
  'metric-ticker',
  'mobile-bottom-nav',
  'multi-select',
  'native-select',
  'network-status-banner',
  'onboarding-notice',
  'onboarding-panel',
  'page-header',
  'pagination',
  'payment-ledger',
  'pdf-canvas',
  'percentage-split-editor',
  'pipeline-kanban',
  'progress',
  'progress-ring',
  'proof-of-work-card',
  'proof-of-work-certificate',
  'quota-card',
  'radar-sweep',
  'radio-group',
  'rag-badge',
  'range-inputs',
  'range-slider',
  'reaction-bar',
  'responsive-dialog',
  'salary-range-display',
  'search-field',
  'section-anchor-bar',
  'separator',
  'skeleton',
  'skill-tag-cloud',
  'sparkline',
  'spinner',
  'status-badge',
  'stepper',
  'switch',
  'table',
  'tabs',
  'textarea',
  'timeline',
  'toast',
  'toaster',
  'toggle',
  'toggle-group',
  'typography',
  'workspace-banner',
];

const BASE_UI_ONLY_LEAVES = [
  'alert-dialog',
  'confirm-dialog',
  'context-menu',
  'create-entity-panel',
  'diagnostic-quiz',
  'dialog',
  'dropdown-menu',
  'filter-select',
  'hover-card',
  'language-toggle',
  'menubar',
  'navigation-menu',
  'persona-dropdown',
  'popover',
  'role-empty-state',
  'scroll-area',
  'select',
  'sheet',
  'sidebar',
  'slider',
  'tooltip',
];

const SINGLE_WIDGET_PEER_LEAVES = [
  { leaf: 'input-otp', peer: 'input-otp' },
  { leaf: 'resizable', peer: 'react-resizable-panels' },
  { leaf: 'sonner', peer: 'sonner' },
];

const UI_LEAF_BUNDLES = [
  { file: 'button.js', allow: [] },
  { file: 'dialog.js', allow: [] },
  { file: 'responsive-dialog.js', allow: [] },
  { file: 'accessible-tab-bar.js', allow: [] },
  { file: 'app-splash-screen.js', allow: [] },
  { file: 'error-boundary.js', allow: [] },
  { file: 'error-state.js', allow: [] },
  { file: 'empty-state.js', allow: [] },
  { file: 'rag-badge.js', allow: [] },
  { file: 'switch.js', allow: [] },
  { file: 'tabs.js', allow: [] },
  { file: 'slider.js', allow: [] },
  { file: 'copy-button.js', allow: [] },
  { file: 'install-pwa-banner.js', allow: [] },
  { file: 'network-status-banner.js', allow: [] },
  { file: 'expiry-alert-strip.js', allow: [] },
  { file: 'toast.js', allow: [] },
  { file: 'field.js', allow: [] },
  { file: 'input-group.js', allow: [] },
  { file: 'range-inputs.js', allow: [] },
  { file: 'range-slider.js', allow: [] },
  { file: 'data-sheet.js', allow: ['@tanstack/react-table'] },
  { file: 'info-tip.js', allow: [] },
  { file: 'chip.js', allow: [] },
  { file: 'native-select.js', allow: [] },
  { file: 'countdown-undo-toast.js', allow: [] },
  { file: 'card.js', allow: [] },
  { file: 'badge.js', allow: [] },
  { file: 'input.js', allow: [] },
  { file: 'table.js', allow: [] },
  { file: 'select.js', allow: [] },
  { file: 'form.js', allow: ['react-hook-form'] },
  { file: 'sheet.js', allow: [] },
  { file: 'drawer.js', allow: ['vaul'] },
  { file: 'popover.js', allow: [] },
  { file: 'tooltip.js', allow: [] },
  { file: 'mobile-bottom-nav.js', allow: [] },
  { file: 'skeleton.js', allow: [] },
  { file: 'label.js', allow: [] },
  { file: 'textarea.js', allow: [] },
  { file: 'country-picker.js', allow: [] },
  { file: 'percentage-split-editor.js', allow: [] },
  { file: 'async-combobox.js', allow: [] },
  { file: 'delta-pill.js', allow: [] },
  { file: 'sparkline.js', allow: [] },
  { file: 'device-frame.js', allow: [] },
  { file: 'markdown-inline.js', allow: [] },
  { file: 'link-preview-card.js', allow: [] },
  { file: 'composer-command-menu.js', allow: [] },
  { file: 'section-anchor-bar.js', allow: [] },
  { file: 'accordion.js', allow: [] },
  { file: 'aspect-ratio.js', allow: [] },
  { file: 'avatar.js', allow: [] },
  { file: 'breadcrumb.js', allow: [] },
  { file: 'button-group.js', allow: [] },
  { file: 'checkbox.js', allow: [] },
  { file: 'collapsible.js', allow: [] },
  { file: 'item.js', allow: [] },
  { file: 'progress.js', allow: [] },
  { file: 'radio-group.js', allow: [] },
  { file: 'separator.js', allow: [] },
  { file: 'toggle.js', allow: [] },
  { file: 'toggle-group.js', allow: [] },
  { file: 'alert-dialog.js', allow: [] },
  { file: 'context-menu.js', allow: [] },
  { file: 'dropdown-menu.js', allow: [] },
  { file: 'hover-card.js', allow: [] },
  { file: 'menubar.js', allow: [] },
  { file: 'navigation-menu.js', allow: [] },
  { file: 'scroll-area.js', allow: [] },
  { file: 'sidebar.js', allow: [] },
  { file: 'input-otp.js', allow: [] },
  { file: 'resizable.js', allow: [] },
  { file: 'sonner.js', allow: [] },
  { file: 'confirm-dialog.js', allow: [] },
  { file: 'create-entity-panel.js', allow: [] },
  { file: 'diagnostic-quiz.js', allow: [] },
  { file: 'filter-select.js', allow: [] },
  { file: 'language-toggle.js', allow: [] },
  { file: 'persona-dropdown.js', allow: [] },
  { file: 'role-empty-state.js', allow: [] },
  { file: 'active-filter-badge.js', allow: [] },
  { file: 'alert.js', allow: [] },
  { file: 'amount-summary-card.js', allow: [] },
  { file: 'banner.js', allow: [] },
  { file: 'bilingual-tooltip.js', allow: [] },
  { file: 'detail-grid.js', allow: [] },
  { file: 'empty.js', allow: [] },
  { file: 'file-upload.js', allow: [] },
  { file: 'image-viewer.js', allow: [] },
  { file: 'info-list.js', allow: [] },
  { file: 'kbd.js', allow: [] },
  { file: 'kpi-card.js', allow: [] },
  { file: 'line-items-card.js', allow: [] },
  { file: 'loading-state.js', allow: [] },
  { file: 'metric-ticker.js', allow: [] },
  { file: 'multi-select.js', allow: [] },
  { file: 'onboarding-notice.js', allow: [] },
  { file: 'onboarding-panel.js', allow: [] },
  { file: 'page-header.js', allow: [] },
  { file: 'pagination.js', allow: [] },
  { file: 'payment-ledger.js', allow: [] },
  { file: 'progress-ring.js', allow: [] },
  { file: 'quota-card.js', allow: [] },
  { file: 'reaction-bar.js', allow: [] },
  { file: 'search-field.js', allow: [] },
  { file: 'skill-tag-cloud.js', allow: [] },
  { file: 'spinner.js', allow: [] },
  { file: 'status-badge.js', allow: [] },
  { file: 'stepper.js', allow: [] },
  { file: 'timeline.js', allow: [] },
  { file: 'toaster.js', allow: [] },
  { file: 'typography.js', allow: [] },
  { file: 'workspace-banner.js', allow: [] },
  { file: 'checkpoint-runner.js', allow: [] },
  { file: 'match-score-gauge.js', allow: [] },
  { file: 'pipeline-kanban.js', allow: [] },
  { file: 'proof-of-work-card.js', allow: [] },
  { file: 'proof-of-work-certificate.js', allow: [] },
  { file: 'radar-sweep.js', allow: [] },
  { file: 'salary-range-display.js', allow: [] },
  { file: 'hooks.js', allow: [] },
  { file: 'utils.js', allow: [] },
];

const SERVER_PURE_BUNDLES = [
  'packages/core/dist/index.js',
  'packages/core/dist/index.cjs',
  'packages/core/dist/utils.js',
  'packages/core/dist/utils.cjs',
  'packages/core/dist/media.js',
  'packages/core/dist/media.cjs',
  'packages/core/dist/vite.js',
  'packages/core/dist/vite.cjs',
  'packages/ui/dist/utils.js',
  'packages/ui/dist/utils.cjs',
  'packages/india/dist/index.js',
  'packages/india/dist/index.cjs',
  'packages/auth/dist/core.js',
  'packages/auth/dist/core.cjs',
  'packages/analytics/dist/index.js',
  'packages/analytics/dist/index.cjs',
  'packages/push/dist/index.js',
  'packages/push/dist/index.cjs',
  'packages/push/dist/fcm/index.js',
  'packages/push/dist/fcm/index.cjs',
  'packages/push/dist/sw/index.js',
  'packages/push/dist/sw/index.cjs',
  'packages/mcp/dist/index.js',
  'packages/mcp/dist/index.cjs',
  'dist/utils.js',
  'dist/utils.cjs',
  'dist/india/index.js',
  'dist/india/index.cjs',
  'dist/analytics/index.js',
  'dist/analytics/index.cjs',
];

let hasError = false;

function pass(msg) {
  console.log(`✅ [LEAF-GATE] ${msg}`);
}

function fail(msg) {
  console.error(`❌ [LEAF-GATE] ${msg}`);
  hasError = true;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^\S\r\n])\/\/[^\r\n]*/gm, '$1');
}

function stripCommentsPreserveLines(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\r\n]/g, ' '))
    .replace(/(^|[^\S\r\n])\/\/[^\r\n]*/gm, '$1');
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.next' || entry === '__tests__') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkFiles(full, out);
    } else if (
      (entry.endsWith('.ts') || entry.endsWith('.tsx')) &&
      !entry.endsWith('.test.ts') &&
      !entry.endsWith('.test.tsx') &&
      !entry.endsWith('.stories.ts') &&
      !entry.endsWith('.stories.tsx')
    ) {
      out.push(full);
    }
  }
  return out;
}

function checkSourceImports() {
  console.log('🔍 [1/2] Checking Source Leaf-Import Hygiene across packages/* and examples/*...');

  const workspaceDirs = [
    'packages/core/src',
    'packages/ui/src',
    'packages/india/src',
    'packages/talent/src',
    'packages/auth/src',
    'packages/analytics/src',
    'packages/push/src',
    'packages/mcp/src',
    'src',
    'examples',
  ];
  const omnibusImportRe = /(?:from|import)\s+['"]@abeta\.dev\/react-libs['"/]/;
  const barrelReentryRe = /(?:from|import)\s+['"](?:\.\/index|\.\.\/index|\.\.\/\.\.\/index)['"]/;
  const uiRootBarrelRe = /(?:from|import)\s+['"]@abeta\.dev\/ui['"]/;
  const radixImportRe = /(?:from|import|require\()\s*['"]@radix-ui\//;

  let checkedFiles = 0;

  for (const relDir of workspaceDirs) {
    const absDir = join(ROOT, relDir);
    const files = walkFiles(absDir);
    for (const file of files) {
      checkedFiles++;
      const relFile = relative(ROOT, file).replace(/\\/g, '/');
      const content = readFileSync(file, 'utf8');
      const stripped = stripComments(content);

      if (radixImportRe.test(stripped)) {
        fail(`${relFile} imports removed '@radix-ui/*' dependency. Use native primitives or '@base-ui/react' instead.`);
      }

      if (!relFile.startsWith('src/') && omnibusImportRe.test(content)) {
        fail(`${relFile} imports deprecated omnibus '@abeta.dev/react-libs'. Use scoped leaf packages instead.`);
      }

      if (relFile.startsWith('packages/ui/src/') && relFile !== 'packages/ui/src/index.ts') {
        if (barrelReentryRe.test(content)) {
          fail(`${relFile} re-enters the package barrel ('./index' / '../index'). Import sibling leaf modules directly.`);
        }
      }

      if (
        (relFile.startsWith('packages/talent/src/') || relFile.startsWith('packages/india/src/')) &&
        uiRootBarrelRe.test(content)
      ) {
        fail(`${relFile} imports '@abeta.dev/ui' root barrel. Use explicit '@abeta.dev/ui/<leaf>' subpaths instead.`);
      }
    }
  }

  if (!hasError) {
    pass(`Scanned ${checkedFiles} workspace, src & example source files: 0 @radix-ui/* imports, 0 omnibus imports, 0 UI barrel re-entries, 0 cross-package UI root barrel imports.`);
  }
}

function walkDistFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkDistFiles(full, out);
    } else if (
      entry.endsWith('.js') ||
      entry.endsWith('.cjs') ||
      entry.endsWith('.d.ts') ||
      entry.endsWith('.d.cts')
    ) {
      out.push(full);
    }
  }
  return out;
}

const UI_TOP_LEVEL_SUBPATHS = new Set(['utils', 'hooks', 'hooks/use-toast']);

function resolveUiDistRelPath(leaf, ext) {
  return UI_TOP_LEVEL_SUBPATHS.has(leaf)
    ? `packages/ui/dist/${leaf}${ext}`
    : `packages/ui/dist/leaves/${leaf}/index${ext}`;
}

function resolveRelativeDeclarationFile(fromFile, spec) {
  const baseDir = dirname(fromFile);
  const candidates = [];
  if (spec.endsWith('.js')) {
    candidates.push(join(baseDir, `${spec.slice(0, -3)}.d.ts`));
  } else if (spec.endsWith('.cjs')) {
    candidates.push(join(baseDir, `${spec.slice(0, -4)}.d.cts`));
  } else if (spec.endsWith('.mjs')) {
    candidates.push(join(baseDir, `${spec.slice(0, -4)}.d.mts`));
  } else if (spec.endsWith('.d.ts') || spec.endsWith('.d.cts') || spec.endsWith('.d.mts')) {
    candidates.push(join(baseDir, spec));
  } else {
    candidates.push(
      join(baseDir, `${spec}.d.ts`),
      join(baseDir, `${spec}.d.cts`),
      join(baseDir, spec, 'index.d.ts'),
      join(baseDir, spec, 'index.d.cts')
    );
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function collectTransitiveArtifactFiles(entryPath, visited = new Set()) {
  const abs = resolve(entryPath);
  if (visited.has(abs) || !existsSync(abs)) return [];
  visited.add(abs);
  const files = [abs];
  if (abs.endsWith('.d.ts') || abs.endsWith('.d.cts') || abs.endsWith('.d.mts')) {
    const stripped = stripComments(readFileSync(abs, 'utf8'));
    const relRe = /(?:from\s+|import\s*\(\s*)['"](\.[^'"]+)['"]/g;
    let m;
    while ((m = relRe.exec(stripped)) !== null) {
      const target = resolveRelativeDeclarationFile(abs, m[1]);
      if (target) {
        files.push(...collectTransitiveArtifactFiles(target, visited));
      }
    }
  }
  return files;
}

function findForbiddenDepsInArtifact(fullPath, forbiddenDeps) {
  const leaked = new Set();
  for (const filePath of collectTransitiveArtifactFiles(fullPath)) {
    const content = stripComments(readFileSync(filePath, 'utf8'));
    for (const dep of forbiddenDeps) {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = dep.endsWith('/')
        ? new RegExp(`(?:from\\s+|import\\s+|import\\(\\s*|require\\(\\s*)['"]${escaped}`)
        : new RegExp(`(?:from\\s+|import\\s+|import\\(\\s*|require\\(\\s*)['"]${escaped}(?:[/'"])`);
      if (re.test(content)) {
        leaked.add(dep);
      }
    }
  }
  return [...leaked];
}

function verifyLeafPeerGroup(entries, groupSummary) {
  let checked = 0;
  for (const { leaf, forbidden, errorContext } of entries) {
    for (const ext of ['.js', '.cjs', '.d.ts', '.d.cts']) {
      const relPath = resolveUiDistRelPath(leaf, ext);
      const fullPath = join(ROOT, relPath);
      if (!existsSync(fullPath)) {
        fail(`Expected ${errorContext} artifact missing: ${relPath}`);
        continue;
      }
      checked++;
      const leaked = findForbiddenDepsInArtifact(fullPath, forbidden);
      if (leaked.length > 0) {
        fail(`${relPath} leaks forbidden peer(s) into ${errorContext}: ${leaked.join(', ')}`);
      }
    }
  }
  if (!hasError) {
    pass(`Verified ${checked} ${groupSummary}.`);
  }
}

function checkCompiledLeafBundles() {
  console.log('\n🔍 [2/2] Checking Compiled Leaf-Bundle Isolation & Server Purity...');

  let leafChecked = 0;
  for (const baseDir of ['packages/ui/dist', 'dist']) {
    if (!existsSync(join(ROOT, baseDir))) continue;
    for (const { file, allow } of UI_LEAF_BUNDLES) {
      const stem = file.replace(/\.js$/, '');
      const relInBase =
        baseDir === 'packages/ui/dist' && !UI_TOP_LEVEL_SUBPATHS.has(stem)
          ? `leaves/${stem}/index.js`
          : file;
      const fullPath = join(ROOT, baseDir, relInBase);
      if (!existsSync(fullPath)) continue;
      leafChecked++;
      const content = readFileSync(fullPath, 'utf8');
      const leaked = HEAVY_OPTIONAL_PEERS.filter((peer) => !allow.includes(peer) && content.includes(peer));
      if (leaked.length > 0) {
        fail(`${baseDir}/${relInBase} leaks heavy optional peer(s): ${leaked.join(', ')}`);
      }
    }
  }
  if (!hasError) {
    pass(`Verified ${leafChecked} compiled leaf bundles: 0 heavy optional peer leaks.`);
  }

  // Enforce ZERO @radix-ui/* imports across ALL compiled JS, CJS, DTS, and DCTS bundles in the entire repository.
  const distDirs = [
    'dist',
    'packages/core/dist',
    'packages/ui/dist',
    'packages/india/dist',
    'packages/talent/dist',
    'packages/auth/dist',
    'packages/analytics/dist',
    'packages/push/dist',
    'packages/mcp/dist',
  ];
  const distRadixRe = /(?:from\s+|import\s+|require\()['"]@radix-ui\//;
  let totalDistScanned = 0;
  for (const relDist of distDirs) {
    for (const fp of walkDistFiles(join(ROOT, relDist))) {
      totalDistScanned++;
      const stripped = stripComments(readFileSync(fp, 'utf8'));
      if (distRadixRe.test(stripped)) {
        fail(`${relative(ROOT, fp).replace(/\\/g, '/')} imports removed '@radix-ui/*' in compiled output!`);
      }
    }
  }
  if (!hasError) {
    pass(`Verified ${totalDistScanned} compiled dist artifacts (JS/CJS/DTS/DCTS) across all packages: 0 @radix-ui/* imports.`);
  }

  // Verify ALL 99 zero-dependency, 21 Base-UI-only, and 3 isolated single-widget-peer leaf subpaths
  // (JS, CJS, DTS, DCTS + transitive relative .d.ts/.d.cts chunks) via shared peer-group helper.
  verifyLeafPeerGroup(
    ZERO_RADIX_LEAVES.map((leaf) => ({
      leaf,
      forbidden: ZERO_RADIX_FORBIDDEN,
      errorContext: 'zero-dependency leaf',
    })),
    `zero-dependency leaf artifacts (JS/CJS/DTS/DCTS + transitive DTS chunks across ${ZERO_RADIX_LEAVES.length} subpaths): 0 Radix/Base UI/widget peer leaks`
  );

  const baseUiForbidden = ZERO_RADIX_FORBIDDEN.filter((dep) => dep !== '@base-ui/');
  verifyLeafPeerGroup(
    BASE_UI_ONLY_LEAVES.map((leaf) => ({
      leaf,
      forbidden: baseUiForbidden,
      errorContext: 'Base-UI-only leaf',
    })),
    `Base-UI-only leaf artifacts (+ transitive DTS chunks across ${BASE_UI_ONLY_LEAVES.length} subpaths): 0 sonner/input-otp/react-resizable-panels/heavy-peer leaks`
  );

  verifyLeafPeerGroup(
    SINGLE_WIDGET_PEER_LEAVES.map(({ leaf, peer }) => ({
      leaf,
      forbidden: ZERO_RADIX_FORBIDDEN.filter((dep) => dep !== peer),
      errorContext: `isolated "${peer}" leaf`,
    })),
    'isolated widget leaf artifacts (+ transitive DTS chunks for input-otp, resizable, sonner): strictly single-peer isolation'
  );

  // Verify 100% root-to-leaf coverage parity: every non-deprecated local module re-exported by
  // packages/ui/src/index.ts must map to an explicit standalone subpath in packages/ui/package.json.
  const uiIndexSource = stripComments(readFileSync(join(ROOT, 'packages/ui/src/index.ts'), 'utf8')).replace(/\s+/g, ' ');
  const uiPkgExportsMap = JSON.parse(readFileSync(join(ROOT, 'packages/ui/package.json'), 'utf8')).exports ?? {};
  const foldedOrDeprecatedRootModules = new Set([
    './navigation/sidebar-context', // re-exported by ./sidebar
    './navigation/sidebar-menu', // re-exported by ./sidebar
    './feedback/skeleton-list', // re-exported by ./skeleton
    './feedback/impersonation-banner', // @deprecated -> @abeta.dev/auth/impersonation-banner
  ]);
  const rootExportRe = /\bexport (?:type )?(?:\*|\{[^}]+\}) from ['"](\.[^'"]+)['"]/g;
  let rootModulesVerified = 0;
  let rm;
  while ((rm = rootExportRe.exec(uiIndexSource)) !== null) {
    const relMod = rm[1];
    if (foldedOrDeprecatedRootModules.has(relMod)) continue;
    rootModulesVerified++;
    if (relMod === './hooks/use-toast') {
      if (!uiPkgExportsMap['./hooks/use-toast']) {
        fail(`packages/ui/src/index.ts exports "${relMod}" without matching "./hooks/use-toast" leaf export!`);
      }
      continue;
    }
    const base = relMod.split('/').pop() ?? '';
    const kebab = base.replace(/(?<!^)([A-Z])/g, '-$1').toLowerCase();
    const expectedSubpath = `./${kebab}`;
    if (!uiPkgExportsMap[expectedSubpath]) {
      fail(`packages/ui/src/index.ts exports "${relMod}" without standalone leaf subpath "${expectedSubpath}" in packages/ui/package.json (root-barrel trap)!`);
    }
  }
  if (!hasError) {
    pass(`Verified 100% root-to-leaf export parity across all ${rootModulesVerified} non-deprecated @abeta.dev/ui root modules (0 root-barrel traps).`);
  }

  // Verify ALL isolated @abeta.dev/ui per-leaf JS & CJS bundles under packages/ui/dist/leaves/<leaf>/
  // contain ZERO relative sibling imports (guarantees Tailwind v4 per-leaf @source isolation & self-containment).
  const uiPkgForLeaves = JSON.parse(readFileSync(join(ROOT, 'packages/ui/package.json'), 'utf8'));
  const relEsmRe = /(?:from\s+|import\s+)['"](\.[^'"]+)['"]/g;
  const relCjsRe = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  let isolatedLeavesChecked = 0;
  for (const [subpath, target] of Object.entries(uiPkgForLeaves.exports ?? {})) {
    if (typeof target === 'string' || subpath === '.' || UI_TOP_LEVEL_SUBPATHS.has(subpath.slice(2))) continue;
    const leaf = subpath.slice(2);
    const jsPath = join(ROOT, `packages/ui/dist/leaves/${leaf}/index.js`);
    const cjsPath = join(ROOT, `packages/ui/dist/leaves/${leaf}/index.cjs`);
    if (!existsSync(jsPath) || !existsSync(cjsPath)) {
      fail(`Missing isolated leaf JS/CJS output for @abeta.dev/ui/${leaf} under packages/ui/dist/leaves/${leaf}/`);
      continue;
    }
    isolatedLeavesChecked++;
    const jsRel = [...stripComments(readFileSync(jsPath, 'utf8')).matchAll(relEsmRe)].map((m) => m[1]);
    if (jsRel.length > 0) {
      fail(`packages/ui/dist/leaves/${leaf}/index.js imports relative sibling chunk(s): ${jsRel.join(', ')}`);
    }
    const cjsRel = [...stripComments(readFileSync(cjsPath, 'utf8')).matchAll(relCjsRe)].map((m) => m[1]);
    if (cjsRel.length > 0) {
      fail(`packages/ui/dist/leaves/${leaf}/index.cjs requires relative sibling chunk(s): ${cjsRel.join(', ')}`);
    }
  }
  if (!hasError) {
    pass(`Verified ${isolatedLeavesChecked} isolated per-leaf JS & CJS bundles under packages/ui/dist/leaves/: 0 relative sibling imports.`);
  }

  // Verify @abeta.dev/ui root barrel imports ZERO heavy optional peers (heavy widgets stay on dedicated leaf subpaths;
  // @base-ui/react + sonner + input-otp + react-resizable-panels are optional peers required by root barrel consumers).
  for (const relUiRoot of ['packages/ui/dist/index.js', 'packages/ui/dist/index.cjs']) {
    const fullUiRoot = join(ROOT, relUiRoot);
    if (!existsSync(fullUiRoot)) continue;
    const content = readFileSync(fullUiRoot, 'utf8');
    const leaked = HEAVY_OPTIONAL_PEERS.filter((peer) => {
      const esmRe = new RegExp(`from\\s+['"]${peer}(?:[/'"])`);
      const cjsRe = new RegExp(`require\\(['"]${peer}(?:[/'"])`);
      return esmRe.test(content) || cjsRe.test(content);
    });
    if (leaked.length > 0) {
      fail(`${relUiRoot} statically imports heavy optional peer(s): ${leaked.join(', ')}. Keep heavy widget components strictly on dedicated leaf subpaths.`);
    }
  }

  // Verify @abeta.dev/talent compiled bundles import ONLY @abeta.dev/ui/<leaf> subpaths (never the root barrel)
  for (const relTalent of ['packages/talent/dist/index.js', 'packages/talent/dist/index.cjs']) {
    const fullTalent = join(ROOT, relTalent);
    if (!existsSync(fullTalent)) continue;
    const content = readFileSync(fullTalent, 'utf8');
    if (/(?:from\s+|require\()['"]@abeta\.dev\/ui['"]/.test(content)) {
      fail(`${relTalent} imports '@abeta.dev/ui' root barrel instead of leaf subpaths!`);
    }
  }

  // Verify @abeta.dev/india/react stays free of static `qrcode` imports (keep static binding isolated to ./upi-qr)
  for (const relIndiaReact of ['packages/india/dist/react/index.js', 'packages/india/dist/react/index.cjs', 'packages/india/dist/react/index.d.ts', 'packages/india/dist/react/index.d.cts']) {
    const fullPath = join(ROOT, relIndiaReact);
    if (!existsSync(fullPath)) continue;
    const stripped = stripComments(readFileSync(fullPath, 'utf8'));
    if (/(?:from\s+|import\s+|require\()['"]qrcode['"/]/.test(stripped)) {
      fail(`${relIndiaReact} statically imports optional peer 'qrcode' (isolate static qrcode binding exclusively to @abeta.dev/india/upi-qr)!`);
    }
  }

  // Verify CSP-safe PDF viewer bundles never embed third-party CDN worker URLs, and pdf-canvas has zero react-pdf
  for (const relPdf of [
    'packages/ui/dist/leaves/pdf/index.js',
    'packages/ui/dist/leaves/pdf/index.cjs',
    'packages/ui/dist/leaves/pdf-canvas/index.js',
    'packages/ui/dist/leaves/pdf-canvas/index.cjs',
    'dist/pdf.js',
    'dist/pdf.cjs',
  ]) {
    const fullPdf = join(ROOT, relPdf);
    if (!existsSync(fullPdf)) continue;
    const content = readFileSync(fullPdf, 'utf8');
    const embeddedUrls = content.match(/https?:\/\/[^\s"'`<>)]+/g) ?? [];
    for (const rawUrl of embeddedUrls) {
      try {
        const host = new URL(rawUrl).hostname.toLowerCase();
        if (host === 'unpkg.com' || host.endsWith('.unpkg.com')) {
          fail(`${relPdf} contains forbidden third-party CDN worker URL (${host})!`);
        }
      } catch {
        // Ignore non-URL strings that happen to match the rough protocol pattern
      }
    }
    if (relPdf.includes('pdf-canvas') && (/from\s+['"]react-pdf|require\(['"]react-pdf/.test(content))) {
      fail(`${relPdf} unexpectedly imports 'react-pdf' (must stay direct pdfjs-dist adapter only)!`);
    }
  }

  // Verify lightweight @abeta.dev/core/hooks and @abeta.dev/ui/hooks subpaths stay free of Radix UI, Base UI, Recharts, and Lucide bloat
  const hooksForbidden = ['@radix-ui/', '@base-ui/', 'recharts', 'lucide-react', 'sonner'];
  for (const relHooks of [
    'packages/core/dist/hooks.js',
    'packages/core/dist/hooks.cjs',
    'packages/ui/dist/hooks.js',
    'packages/ui/dist/hooks.cjs',
  ]) {
    const fullHooks = join(ROOT, relHooks);
    if (!existsSync(fullHooks)) continue;
    const content = readFileSync(fullHooks, 'utf8');
    const leaked = hooksForbidden.filter((dep) => content.includes(dep));
    if (leaked.length > 0) {
      fail(`${relHooks} leaks UI component bloat: ${leaked.join(', ')}`);
    }
  }

  // Verify zero firebase leakage in default @abeta.dev/push core, sw, and react bundles
  for (const relPush of [
    'packages/push/dist/index.js',
    'packages/push/dist/index.cjs',
    'packages/push/dist/sw/index.js',
    'packages/push/dist/sw/index.cjs',
    'packages/push/dist/react/index.js',
    'packages/push/dist/react/index.cjs',
  ]) {
    const fullPush = join(ROOT, relPush);
    if (!existsSync(fullPush)) continue;
    const content = readFileSync(fullPush, 'utf8');
    if (/from\s+['"]firebase|require\(['"]firebase/.test(content)) {
      fail(`${relPush} unexpectedly imports optional 'firebase' dependency (keep FCM isolated to @abeta.dev/push/fcm)!`);
    }
  }

  // Verify zero-Radix isolation on @abeta.dev/auth/impersonation-banner leaf (JS, CJS, DTS, DCTS)
  for (const ext of ['.js', '.cjs', '.d.ts', '.d.cts']) {
    const relAuthLeaf = `packages/auth/dist/impersonation-banner${ext}`;
    const fullAuthLeaf = join(ROOT, relAuthLeaf);
    if (!existsSync(fullAuthLeaf)) {
      fail(`Expected compiled @abeta.dev/auth/impersonation-banner leaf missing: ${relAuthLeaf}`);
      continue;
    }
    const content = stripComments(readFileSync(fullAuthLeaf, 'utf8'));
    const leaked = [...ZERO_RADIX_FORBIDDEN, '@abeta.dev/ui'].filter((dep) => {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = dep.endsWith('/')
        ? new RegExp(`(?:from\\s+|import\\s+|require\\()['"]${escaped}`)
        : new RegExp(`(?:from\\s+|import\\s+|require\\()['"]${escaped}(?:[/'"])`);
      return re.test(content);
    });
    if (leaked.length > 0) {
      fail(`${relAuthLeaf} leaks forbidden Radix/UI peer(s) into zero-Radix auth leaf: ${leaked.join(', ')}`);
    }
  }

  // Verify zero-React / zero-Radix type purity on @abeta.dev/auth/core DTS/DCTS outputs
  for (const ext of ['.d.ts', '.d.cts']) {
    const relAuthCoreDts = `packages/auth/dist/core${ext}`;
    const fullAuthCoreDts = join(ROOT, relAuthCoreDts);
    if (!existsSync(fullAuthCoreDts)) {
      fail(`Expected compiled @abeta.dev/auth/core declaration missing: ${relAuthCoreDts}`);
      continue;
    }
    const content = stripComments(readFileSync(fullAuthCoreDts, 'utf8'));
    const leaked = ['react', 'react-dom', ...ZERO_RADIX_FORBIDDEN, '@abeta.dev/ui'].filter((dep) => {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = dep.endsWith('/')
        ? new RegExp(`(?:from\\s+|import\\s+|require\\()['"]${escaped}`)
        : new RegExp(`(?:from\\s+|import\\s+|require\\()['"]${escaped}(?:[/'"])`);
      return re.test(content);
    });
    if (leaked.length > 0) {
      fail(`${relAuthCoreDts} leaks forbidden React/Radix/UI type import(s) into pure core declaration: ${leaked.join(', ')}`);
    }
  }

  const esmReactRe = /from\s+['"]react(?:-dom)?['"/]/;
  const cjsReactRe = /require\(['"]react(?:-dom)?['"/]/;
  const esmUiRe = /from\s+['"]@abeta\.dev\/ui['"/]/;
  const cjsUiRe = /require\(['"]@abeta\.dev\/ui['"/]/;
  const esmQrRe = /from\s+['"]qrcode['"/]/;
  const cjsQrRe = /require\(['"]qrcode['"/]/;
  let serverChecked = 0;
  for (const relPath of SERVER_PURE_BUNDLES) {
    const fullPath = join(ROOT, relPath);
    if (!existsSync(fullPath)) {
      fail(`Expected compiled server/universal bundle missing: ${relPath} (run npm run build:packages && npm run build)`);
      continue;
    }
    serverChecked++;
    const content = readFileSync(fullPath, 'utf8');
    if (esmReactRe.test(content) || cjsReactRe.test(content) || esmUiRe.test(content) || cjsUiRe.test(content)) {
      fail(`${relPath} imports React/DOM or @abeta.dev/ui in a universal server-safe bundle!`);
    }
    if (relPath.includes('india/dist/index.') && (esmQrRe.test(content) || cjsQrRe.test(content))) {
      fail(`${relPath} imports optional peer 'qrcode' in @abeta.dev/india core (keep qrcode strictly in ./upi-qr)!`);
    }
  }
  if (!hasError) {
    pass(`Verified ${serverChecked} compiled universal/server bundles: 0 React/DOM/UI/qrcode leaks.`);
  }
}


function parseCompatTableSubpaths(markdown, optionalPeers) {
  const tableMap = new Map();
  let inSection3 = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## 3. ')) { inSection3 = true; continue; }
    if (inSection3 && line.startsWith('### C.')) break;
    if (!inSection3 || !line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const [subCell, peerCell] = cells;
    if (!subCell || !peerCell || subCell === 'Subpath(s)' || subCell.startsWith(':---')) continue;
    const subs = [...subCell.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((t) => t.startsWith('.'));
    if (subs.length === 0) continue;
    const docPeers = new Set([...peerCell.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((t) => optionalPeers.has(t)));
    for (const s of subs) tableMap.set(s, docPeers);
  }
  return tableMap;
}

function collectOptionalPeerImports(filePaths, optionalPeers) {
  const actual = new Set();
  const visited = new Set();
  for (const fp of filePaths) {
    for (const targetPath of collectTransitiveArtifactFiles(fp, visited)) {
      const content = stripComments(readFileSync(targetPath, 'utf8'));
      const re = /(?:from\s+|import\s+|import\(\s*|require\(\s*)['"]([^'"./][^'"]*)['"]/g;
      let m;
      while ((m = re.exec(content)) !== null) {
        const spec = m[1];
        const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : (spec.split('/')[0] ?? spec);
        if (optionalPeers.has(pkg)) actual.add(pkg);
      }
    }
  }
  return actual;
}

function checkCompatibilityMatrixCompiledDist() {
  const uiPkgDir = join(ROOT, 'packages/ui');
  const uiPkg = JSON.parse(readFileSync(join(uiPkgDir, 'package.json'), 'utf8'));
  const compatMd = readFileSync(join(ROOT, 'COMPATIBILITY.md'), 'utf8');
  const optionalPeers = new Set(
    Object.entries(uiPkg.peerDependenciesMeta ?? {})
      .filter(([, meta]) => meta.optional === true)
      .map(([name]) => name)
  );
  const tableMap = parseCompatTableSubpaths(compatMd, optionalPeers);
  const allowedTransitive = new Map([['./pdf', new Set(['pdfjs-dist'])]]);
  let checked = 0;
  for (const [subpath, target] of Object.entries(uiPkg.exports)) {
    if (typeof target === 'string') continue;
    if (!tableMap.has(subpath)) {
      fail(`COMPATIBILITY.md Section 3 is missing @abeta.dev/ui subpath "${subpath}"`);
      continue;
    }
    if (subpath === '.') continue;
    const artifactPaths = [
      join(uiPkgDir, target.import.default),
      join(uiPkgDir, target.import.types),
      join(uiPkgDir, target.require.default),
      join(uiPkgDir, target.require.types),
    ];
    if (artifactPaths.some((fp) => !existsSync(fp))) {
      fail(`Missing compiled JS/CJS/DTS/DCTS for ${subpath} while verifying COMPATIBILITY.md parity`);
      continue;
    }
    checked++;
    const actual = collectOptionalPeerImports(artifactPaths, optionalPeers);
    const docPeers = tableMap.get(subpath) ?? new Set();
    const trans = allowedTransitive.get(subpath) ?? new Set();
    for (const p of actual) {
      if (!docPeers.has(p)) fail(`COMPATIBILITY.md omits optional peer "${p}" imported by compiled ${subpath}`);
    }
    for (const p of docPeers) {
      if (!trans.has(p) && !actual.has(p)) fail(`COMPATIBILITY.md over-lists optional peer "${p}" on ${subpath}`);
    }
  }
  if (!hasError) {
    pass(`Verified ${checked} @abeta.dev/ui compiled subpaths match COMPATIBILITY.md Section 3 optional peer matrix.`);
  }
}

const BROWSER_PACKAGE_DIST_DIRS = [
  'packages/core/dist',
  'packages/ui/dist',
  'packages/india/dist',
  'packages/talent/dist',
  'packages/auth/dist',
  'packages/analytics/dist',
  'packages/push/dist',
];

const BARE_PROCESS_ENV_RE = /(?<![.$\w])process(?:\s*\??\.\s*env\b|\s*\[\s*['"]env['"]\s*\])/g;
const TYPEOF_PROCESS_GUARD_RE = /typeof\s+process\b(?!\s*(?:\??\.|\[))/g;
const POSITIVE_TYPEOF_GUARD_PATTERNS = [
  /^typeof\s+process\s*!==?\s*['"]undefined['"]/,
  /^typeof\s+process\s*===?\s*['"]object['"]/,
  /^typeof\s+process\s*>\s*['"]u['"]/,
  /^['"]undefined['"]\s*!==?\s*typeof\s+process\b/,
];
const EARLY_EXIT_TYPEOF_GUARD_PATTERNS = [
  /^typeof\s+process\s*===?\s*['"]undefined['"][^;\r\n}]*(?:return|throw)\b/,
  /^['"]undefined['"]\s*===?\s*typeof\s+process\b[^;\r\n}]*(?:return|throw)\b/,
];

function isPositiveTypeofGuard(snippet) {
  return POSITIVE_TYPEOF_GUARD_PATTERNS.some((pattern) => pattern.test(snippet));
}

function isEarlyExitTypeofGuard(snippet) {
  return EARLY_EXIT_TYPEOF_GUARD_PATTERNS.some((pattern) => pattern.test(snippet));
}

function computeBraceBalance(snippet) {
  let depth = 0;
  let minDepth = 0;
  for (let i = 0; i < snippet.length; i++) {
    const ch = snippet.charCodeAt(i);
    if (ch === 123) {
      depth++;
    } else if (ch === 125) {
      depth--;
      if (depth < minDepth) minDepth = depth;
    }
  }
  return { depth, minDepth };
}

function isProcessEnvGuarded(stripped, matchIndex) {
  const windowStart = Math.max(0, matchIndex - 320);
  const lookback = stripped.slice(windowStart, matchIndex);

  let lastGuardPos = -1;
  TYPEOF_PROCESS_GUARD_RE.lastIndex = 0;
  let guardMatch;
  while ((guardMatch = TYPEOF_PROCESS_GUARD_RE.exec(lookback)) !== null) {
    lastGuardPos = guardMatch.index;
  }
  if (lastGuardPos === -1) return false;

  // Include optional Yoda-style left-hand `"undefined" !== ` immediately preceding `typeof process`
  const prefixBeforeGuard = lookback.slice(0, lastGuardPos);
  const yodaMatch = /['"]undefined['"]\s*(?:!==?|===?)\s*$/.exec(prefixBeforeGuard);
  const guardStart = yodaMatch ? lastGuardPos - yodaMatch[0].length : lastGuardPos;
  const between = lookback.slice(guardStart);
  const { depth, minDepth } = computeBraceBalance(between);

  // Reject guards that belong to an already-closed block or function scope.
  if (minDepth < 0) return false;

  const hasPositiveGuard = isPositiveTypeofGuard(between);

  // 1. Same-expression short-circuit guard: `typeof process !== "undefined" && ... process.env`
  if (hasPositiveGuard && !between.includes(';') && !between.includes('}')) {
    return true;
  }

  // 2. Active enclosing `if (typeof process !== "undefined") { ... process.env ... }` block
  if (hasPositiveGuard && depth >= 1) {
    return true;
  }

  // 3. Same-scope early-exit guard: `if (typeof process === "undefined") return ...; ... process.env`
  if (isEarlyExitTypeofGuard(between) && depth >= 0) {
    return true;
  }

  return false;
}

function checkBrowserRuntimeProcessSafety() {
  console.log('\n🔍 Checking Compiled Browser-Runtime Safety (Zero Unguarded process.env)...');
  let bundlesScanned = 0;
  let violations = 0;

  for (const relDist of BROWSER_PACKAGE_DIST_DIRS) {
    const absDist = join(ROOT, relDist);
    if (!existsSync(absDist)) {
      fail(`Expected compiled browser package dist directory missing: ${relDist}`);
      continue;
    }

    for (const filePath of walkDistFiles(absDist)) {
      if (!filePath.endsWith('.js') && !filePath.endsWith('.cjs')) continue;
      bundlesScanned++;
      const raw = readFileSync(filePath, 'utf8');
      const stripped = stripCommentsPreserveLines(raw);
      BARE_PROCESS_ENV_RE.lastIndex = 0;
      let match;
      while ((match = BARE_PROCESS_ENV_RE.exec(stripped)) !== null) {
        if (!isProcessEnvGuarded(stripped, match.index)) {
          violations++;
          const relFile = relative(ROOT, filePath).replace(/\\/g, '/');
          const lineNumber = stripped.slice(0, match.index).split('\n').length;
          const lineText = (raw.split(/\r?\n/)[lineNumber - 1] ?? '').trim().slice(0, 140);
          fail(
            `${relFile}:${lineNumber} contains unguarded "${match[0]}" access (unsafe in Vite/ESM browsers without a typeof process guard): ${lineText}`
          );
        }
      }
    }
  }

  if (violations === 0 && !hasError) {
    pass(
      `Verified ${bundlesScanned} compiled JS/CJS browser bundles across ${BROWSER_PACKAGE_DIST_DIRS.length} packages: 0 unguarded process.env accesses.`
    );
  }
}

checkSourceImports();
checkCompiledLeafBundles();
checkBrowserRuntimeProcessSafety();
checkCompatibilityMatrixCompiledDist();

if (hasError) {
  console.error('\n❌ Leaf-Import CI Gate failed!');
  process.exit(1);
}
console.log('\n✨ Automated Leaf-Import CI Gate passed cleanly!');
