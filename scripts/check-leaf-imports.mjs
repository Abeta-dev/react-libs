#!/usr/bin/env node
/**
 * scripts/check-leaf-imports.mjs
 *
 * Automated Leaf-Import Hygiene & Subpath Bundle Isolation Gate.
 *
 * Verifies:
 * 1. Source Import Hygiene:
 *    - Zero imports from deprecated `@abeta.dev/react-libs` inside `packages/*` or `examples/*`.
 *    - Zero barrel re-entry imports (`./index`, `../index`, `../../index`) inside `packages/ui/src/`.
 *    - Zero root `@abeta.dev/ui` barrel imports inside `packages/talent/src/` or `packages/india/src/`.
 * 2. Compiled Leaf-Bundle Isolation:
 *    - `@abeta.dev/ui` root barrel (`.`) and lightweight UI leaf bundles never transitively pull
 *      heavy optional peers (`pdfjs-dist`, `react-pdf`, `recharts`, `jspdf`, `canvas-confetti`,
 *      `embla-carousel`, `cmdk`, `vaul`, `next-themes`, `react-day-picker`, `react-hook-form`,
 *      `@tanstack/react-table` — except on their dedicated leaf subpaths).
 *    - All 17 `ZERO_RADIX_LEAVES` compiled JS, CJS, and DTS outputs contain ZERO `@radix-ui/*`,
 *      `sonner`, `date-fns`, `input-otp`, `react-resizable-panels`, or heavy optional peers.
 *    - `@abeta.dev/india` core (`.`) and `./react` never statically import `qrcode`
 *      (`qrcode` static binding is isolated exclusively to `@abeta.dev/india/upi-qr`).
 *    - `@abeta.dev/talent` never imports the `@abeta.dev/ui` root barrel (leaf subpaths only).
 *    - Pure server / RSC / headless bundles never import `react`, `react-dom`, or `@abeta.dev/ui`.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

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
  'badge',
  'card',
  'chip',
  'countdown-undo-toast',
  'data-table',
  'expiry-alert-strip',
  'info-tip',
  'input',
  'native-select',
  'rag-badge',
  'range-inputs',
  'responsive-dialog',
  'table',
];

const UI_LEAF_BUNDLES = [
  { file: 'button.js', allow: [] },
  { file: 'dialog.js', allow: [] },
  { file: 'responsive-dialog.js', allow: [] },
  { file: 'accessible-tab-bar.js', allow: [] },
  { file: 'error-boundary.js', allow: [] },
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
  { file: 'hooks.js', allow: [] },
  { file: 'utils.js', allow: [] },
];

const SERVER_PURE_BUNDLES = [
  'packages/core/dist/index.js',
  'packages/core/dist/index.cjs',
  'packages/core/dist/utils.js',
  'packages/core/dist/utils.cjs',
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
    'examples',
  ];
  const omnibusImportRe = /(?:from|import)\s+['"]@abeta\.dev\/react-libs['"/]/;
  const barrelReentryRe = /(?:from|import)\s+['"](?:\.\/index|\.\.\/index|\.\.\/\.\.\/index)['"]/;
  const uiRootBarrelRe = /(?:from|import)\s+['"]@abeta\.dev\/ui['"]/;

  let checkedFiles = 0;

  for (const relDir of workspaceDirs) {
    const absDir = join(ROOT, relDir);
    const files = walkFiles(absDir);
    for (const file of files) {
      checkedFiles++;
      const relFile = relative(ROOT, file).replace(/\\/g, '/');
      const content = readFileSync(file, 'utf8');

      if (omnibusImportRe.test(content)) {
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
    pass(`Scanned ${checkedFiles} workspace & example source files: 0 omnibus imports, 0 UI barrel re-entries, 0 cross-package UI root barrel imports.`);
  }
}

function checkCompiledLeafBundles() {
  console.log('\n🔍 [2/2] Checking Compiled Leaf-Bundle Isolation & Server Purity...');

  let leafChecked = 0;
  for (const baseDir of ['packages/ui/dist', 'dist']) {
    if (!existsSync(join(ROOT, baseDir))) continue;
    for (const { file, allow } of UI_LEAF_BUNDLES) {
      const fullPath = join(ROOT, baseDir, file);
      if (!existsSync(fullPath)) continue;
      leafChecked++;
      const content = readFileSync(fullPath, 'utf8');
      const leaked = HEAVY_OPTIONAL_PEERS.filter((peer) => !allow.includes(peer) && content.includes(peer));
      if (leaked.length > 0) {
        fail(`${baseDir}/${file} leaks heavy optional peer(s): ${leaked.join(', ')}`);
      }
    }
  }
  if (!hasError) {
    pass(`Verified ${leafChecked} compiled leaf bundles: 0 heavy optional peer leaks.`);
  }

  // Verify ALL 17 zero-Radix @abeta.dev/ui leaf subpaths (JS, CJS, DTS, DCTS) stay strictly free
  // of @radix-ui/*, sonner, date-fns, input-otp, react-resizable-panels, and heavy optional peers.
  let zeroRadixChecked = 0;
  for (const leaf of ZERO_RADIX_LEAVES) {
    for (const ext of ['.js', '.cjs', '.d.ts', '.d.cts']) {
      const relPath = `packages/ui/dist/${leaf}${ext}`;
      const fullPath = join(ROOT, relPath);
      if (!existsSync(fullPath)) {
        fail(`Expected zero-Radix compiled artifact missing: ${relPath}`);
        continue;
      }
      zeroRadixChecked++;
      const content = readFileSync(fullPath, 'utf8');
      const leaked = ZERO_RADIX_FORBIDDEN.filter((dep) => {
        const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = dep.endsWith('/')
          ? new RegExp(`(?:from\\s+|import\\s+|require\\()['"]${escaped}`)
          : new RegExp(`(?:from\\s+|import\\s+|require\\()['"]${escaped}(?:[/'"])`);
        return re.test(content);
      });
      if (leaked.length > 0) {
        fail(`${relPath} leaks forbidden Radix/optional peer(s) into a zero-Radix leaf: ${leaked.join(', ')}`);
      }
    }
  }
  if (!hasError) {
    pass(`Verified ${zeroRadixChecked} zero-Radix leaf artifacts (JS/CJS/DTS/DCTS across ${ZERO_RADIX_LEAVES.length} subpaths): 0 Radix/widget peer leaks.`);
  }

  // Verify @abeta.dev/ui root barrel imports ZERO heavy optional peers (heavy widgets stay on dedicated leaf subpaths;
  // Radix primitives + sonner + input-otp + react-resizable-panels are optional peers required by root barrel consumers).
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
    const stripped = readFileSync(fullPath, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    if (/(?:from\s+|import\s+|require\()['"]qrcode['"/]/.test(stripped)) {
      fail(`${relIndiaReact} statically imports optional peer 'qrcode' (isolate static qrcode binding exclusively to @abeta.dev/india/upi-qr)!`);
    }
  }

  // Verify CSP-safe PDF viewer bundles never embed third-party CDN worker URLs, and pdf-canvas has zero react-pdf
  for (const relPdf of ['packages/ui/dist/pdf.js', 'packages/ui/dist/pdf.cjs', 'packages/ui/dist/pdf-canvas.js', 'packages/ui/dist/pdf-canvas.cjs', 'dist/pdf.js', 'dist/pdf.cjs']) {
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

  // Verify lightweight @abeta.dev/core/hooks and @abeta.dev/ui/hooks subpaths stay free of Radix UI, Recharts, and Lucide bloat
  const hooksForbidden = ['@radix-ui/', 'recharts', 'lucide-react', 'sonner'];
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

checkSourceImports();
checkCompiledLeafBundles();

if (hasError) {
  console.error('\n❌ Leaf-Import CI Gate failed!');
  process.exit(1);
}
console.log('\n✨ Automated Leaf-Import CI Gate passed cleanly!');
