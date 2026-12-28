#!/usr/bin/env node
/**
 * scripts/check-bundle-size.mjs
 *
 * Enforces strict size budgets on production build artifacts:
 * - dist/index.js (main UI component bundle)
 * - dist/utils.js (pure RSC utilities)
 * - dist/india/index.js (India compliance and domain bundle)
 * - dist/analytics/index.js (telemetry and analytics bundle)
 * - dist/pdf.js (PDF viewer subpath)
 * - dist/hooks/use-toast.js (toast notification hook)
 * - dist/style.css (compiled Tailwind v4 CSS bundle)
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());

// Size limits in Kilobytes (KB = 1024 bytes)
const BUDGETS = [
  {
    file: 'dist/index.js',
    label: 'Root UI Bundle (ESM)',
    maxRawKb: 540,
    maxGzipKb: 120,
  },
  {
    file: 'dist/utils.js',
    label: 'RSC Pure Utils (ESM)',
    maxRawKb: 20,
    maxGzipKb: 6,
  },
  {
    file: 'dist/india/index.js',
    label: 'India Pure Subpath (ESM)',
    maxRawKb: 40,
    maxGzipKb: 12,
  },
  {
    file: 'dist/india/react/index.js',
    label: 'India React Subpath (ESM)',
    maxRawKb: 30,
    maxGzipKb: 9,
  },
  {
    file: 'dist/analytics/index.js',
    label: 'Analytics Subpath (ESM)',
    maxRawKb: 40,
    maxGzipKb: 10,
  },
  {
    file: 'dist/analytics/react/index.js',
    label: 'Analytics React Subpath (ESM)',
    maxRawKb: 35,
    maxGzipKb: 10,
  },
  {
    file: 'dist/pdf.js',
    label: 'PDF Subpath (ESM)',
    maxRawKb: 25,
    maxGzipKb: 8,
  },
  {
    file: 'dist/hooks/use-toast.js',
    label: 'use-toast Hook (ESM)',
    maxRawKb: 6,
    maxGzipKb: 2,
  },
  {
    file: 'dist/button.js',
    label: 'Button Subpath (ESM)',
    maxRawKb: 8,
    maxGzipKb: 3,
  },
  {
    file: 'dist/dialog.js',
    label: 'Dialog Subpath (ESM)',
    maxRawKb: 15,
    maxGzipKb: 5,
  },
  {
    file: 'dist/card.js',
    label: 'Card Subpath (ESM)',
    maxRawKb: 8,
    maxGzipKb: 3,
  },
  {
    file: 'dist/badge.js',
    label: 'Badge Subpath (ESM)',
    maxRawKb: 6,
    maxGzipKb: 2,
  },
  {
    file: 'dist/input.js',
    label: 'Input Subpath (ESM)',
    maxRawKb: 6,
    maxGzipKb: 2,
  },
  {
    file: 'dist/data-table.js',
    label: 'DataTable Subpath (ESM)',
    maxRawKb: 20,
    maxGzipKb: 6,
  },
  {
    file: 'dist/charts.js',
    label: 'Charts Subpath (ESM)',
    maxRawKb: 30,
    maxGzipKb: 10,
  },
  {
    file: 'dist/command.js',
    label: 'Command Subpath (ESM)',
    maxRawKb: 10,
    maxGzipKb: 4,
  },
  {
    file: 'dist/drawer.js',
    label: 'Drawer Subpath (ESM)',
    maxRawKb: 10,
    maxGzipKb: 4,
  },
  {
    file: 'dist/carousel.js',
    label: 'Carousel Subpath (ESM)',
    maxRawKb: 20,
    maxGzipKb: 6,
  },
  {
    file: 'dist/calendar.js',
    label: 'Calendar Subpath (ESM)',
    maxRawKb: 20,
    maxGzipKb: 6,
  },
  {
    file: 'dist/date-picker.js',
    label: 'Date-Picker Subpath (ESM)',
    maxRawKb: 25,
    maxGzipKb: 8,
  },
  {
    file: 'dist/form.js',
    label: 'Form Subpath (ESM)',
    maxRawKb: 15,
    maxGzipKb: 5,
  },
  {
    file: 'dist/auth.js',
    label: 'Auth UI Subpath (ESM)',
    maxRawKb: 75,
    maxGzipKb: 20,
  },
  {
    file: 'dist/style.css',
    label: 'Compiled Tailwind CSS',
    maxRawKb: 222,
    maxGzipKb: 35,
  },
  {
    file: 'packages/core/dist/index.js',
    label: '@abeta.dev/core Pure Utils (ESM)',
    maxRawKb: 271,
    maxGzipKb: 65,
  },
  {
    file: 'packages/core/dist/hooks.js',
    label: '@abeta.dev/core Hooks (ESM)',
    maxRawKb: 143,
    maxGzipKb: 32,
  },
  {
    file: 'packages/core/dist/media.js',
    label: '@abeta.dev/core Media (ESM)',
    maxRawKb: 46,
    maxGzipKb: 12,
  },
  {
    file: 'packages/core/dist/vite.js',
    label: '@abeta.dev/core Vite Helper (ESM)',
    maxRawKb: 4,
    maxGzipKb: 1.5,
  },
  {
    file: 'packages/auth/dist/impersonation-banner.js',
    label: '@abeta.dev/auth/impersonation-banner (ESM)',
    maxRawKb: 22,
    maxGzipKb: 6.5,
  },
  {
    file: 'packages/ui/dist/index.js',
    label: '@abeta.dev/ui Root Barrel (ESM)',
    // +20 KB raw for the top-level @__PURE__ annotations that make the barrel tree-shakeable.
    maxRawKb: 730,
    maxGzipKb: 147,
  },
  {
    file: 'packages/ui/dist/tokens-base.css',
    label: '@abeta.dev/ui Token Adapter CSS',
    maxRawKb: 16,
    maxGzipKb: 4,
  },
  {
    file: 'packages/ui/dist/leaves/responsive-dialog/index.js',
    label: '@abeta.dev/ui/responsive-dialog',
    maxRawKb: 20,
    maxGzipKb: 6,
  },
  {
    file: 'packages/ui/dist/leaves/accessible-tab-bar/index.js',
    label: '@abeta.dev/ui/accessible-tab-bar',
    maxRawKb: 14,
    maxGzipKb: 4,
  },
  {
    file: 'packages/ui/dist/leaves/error-boundary/index.js',
    label: '@abeta.dev/ui/error-boundary',
    maxRawKb: 20,
    maxGzipKb: 5,
  },
  {
    file: 'packages/ui/dist/leaves/error-state/index.js',
    label: '@abeta.dev/ui/error-state',
    maxRawKb: 10,
    maxGzipKb: 3.5,
  },
  {
    file: 'packages/ui/dist/leaves/pdf-canvas/index.js',
    label: '@abeta.dev/ui/pdf-canvas',
    maxRawKb: 40,
    maxGzipKb: 10.5,
  },
  {
    file: 'packages/ui/dist/leaves/range-inputs/index.js',
    label: '@abeta.dev/ui/range-inputs',
    maxRawKb: 16,
    maxGzipKb: 5,
  },
  {
    file: 'packages/ui/dist/leaves/range-slider/index.js',
    label: '@abeta.dev/ui/range-slider',
    maxRawKb: 20,
    maxGzipKb: 5.5,
  },
  {
    file: 'packages/ui/dist/leaves/data-sheet/index.js',
    label: '@abeta.dev/ui/data-sheet',
    maxRawKb: 138,
    maxGzipKb: 30,
  },
  {
    file: 'packages/ui/dist/leaves/info-tip/index.js',
    label: '@abeta.dev/ui/info-tip',
    maxRawKb: 15,
    maxGzipKb: 4,
  },
  {
    file: 'packages/ui/dist/leaves/chip/index.js',
    label: '@abeta.dev/ui/chip',
    maxRawKb: 12,
    maxGzipKb: 4,
  },
  {
    file: 'packages/ui/dist/leaves/native-select/index.js',
    label: '@abeta.dev/ui/native-select',
    maxRawKb: 10,
    maxGzipKb: 3.5,
  },
  {
    file: 'packages/ui/dist/leaves/countdown-undo-toast/index.js',
    label: '@abeta.dev/ui/countdown-undo-toast',
    maxRawKb: 12,
    maxGzipKb: 4,
  },
  {
    file: 'packages/ui/dist/leaves/country-picker/index.js',
    label: '@abeta.dev/ui/country-picker',
    maxRawKb: 26,
    maxGzipKb: 7,
  },
  {
    file: 'packages/ui/dist/leaves/percentage-split-editor/index.js',
    label: '@abeta.dev/ui/percentage-split-editor',
    maxRawKb: 22,
    maxGzipKb: 6,
  },
  {
    file: 'packages/ui/dist/leaves/async-combobox/index.js',
    label: '@abeta.dev/ui/async-combobox',
    maxRawKb: 24,
    maxGzipKb: 6.5,
  },
  {
    file: 'packages/ui/dist/leaves/delta-pill/index.js',
    label: '@abeta.dev/ui/delta-pill',
    maxRawKb: 8,
    maxGzipKb: 3,
  },
  {
    file: 'packages/ui/dist/leaves/sparkline/index.js',
    label: '@abeta.dev/ui/sparkline',
    maxRawKb: 10,
    maxGzipKb: 3.5,
  },
  {
    file: 'packages/ui/dist/leaves/device-frame/index.js',
    label: '@abeta.dev/ui/device-frame',
    maxRawKb: 12,
    maxGzipKb: 4,
  },
  {
    file: 'packages/ui/dist/leaves/markdown-inline/index.js',
    label: '@abeta.dev/ui/markdown-inline',
    maxRawKb: 14,
    maxGzipKb: 4.5,
  },
  {
    file: 'packages/ui/dist/leaves/link-preview-card/index.js',
    label: '@abeta.dev/ui/link-preview-card',
    maxRawKb: 14,
    maxGzipKb: 4.5,
  },
  {
    file: 'packages/ui/dist/leaves/composer-command-menu/index.js',
    label: '@abeta.dev/ui/composer-command-menu',
    maxRawKb: 16,
    maxGzipKb: 5,
  },
  {
    file: 'packages/ui/dist/leaves/section-anchor-bar/index.js',
    label: '@abeta.dev/ui/section-anchor-bar',
    maxRawKb: 14,
    maxGzipKb: 4.5,
  },
  {
    file: 'packages/ui/dist/leaves/alert-dialog/index.js',
    label: '@abeta.dev/ui/alert-dialog',
    maxRawKb: 28,
    maxGzipKb: 7,
  },
  {
    file: 'packages/ui/dist/leaves/context-menu/index.js',
    label: '@abeta.dev/ui/context-menu',
    maxRawKb: 38,
    maxGzipKb: 9,
  },
  {
    file: 'packages/ui/dist/leaves/dropdown-menu/index.js',
    label: '@abeta.dev/ui/dropdown-menu',
    maxRawKb: 38,
    maxGzipKb: 9,
  },
  {
    file: 'packages/ui/dist/leaves/hover-card/index.js',
    label: '@abeta.dev/ui/hover-card',
    maxRawKb: 24,
    maxGzipKb: 6.5,
  },
  {
    file: 'packages/ui/dist/leaves/menubar/index.js',
    label: '@abeta.dev/ui/menubar',
    maxRawKb: 38,
    maxGzipKb: 9,
  },
  {
    file: 'packages/ui/dist/leaves/navigation-menu/index.js',
    label: '@abeta.dev/ui/navigation-menu',
    maxRawKb: 24,
    maxGzipKb: 6.5,
  },
  {
    file: 'packages/ui/dist/leaves/scroll-area/index.js',
    label: '@abeta.dev/ui/scroll-area',
    maxRawKb: 8,
    maxGzipKb: 3,
  },
  {
    file: 'packages/ui/dist/leaves/sidebar/index.js',
    label: '@abeta.dev/ui/sidebar',
    maxRawKb: 76,
    maxGzipKb: 17,
  },
  {
    file: 'packages/ui/dist/leaves/input-otp/index.js',
    label: '@abeta.dev/ui/input-otp',
    maxRawKb: 6,
    maxGzipKb: 2.5,
  },
  {
    file: 'packages/ui/dist/leaves/resizable/index.js',
    label: '@abeta.dev/ui/resizable',
    maxRawKb: 6,
    maxGzipKb: 2.5,
  },
  {
    file: 'packages/ui/dist/leaves/sonner/index.js',
    label: '@abeta.dev/ui/sonner',
    maxRawKb: 8,
    maxGzipKb: 3,
  },
  {
    file: 'packages/ui/dist/leaves/toaster/index.js',
    label: '@abeta.dev/ui/toaster',
    maxRawKb: 32,
    maxGzipKb: 8.5,
  },
  {
    file: 'packages/ui/dist/leaves/confirm-dialog/index.js',
    label: '@abeta.dev/ui/confirm-dialog',
    maxRawKb: 28,
    maxGzipKb: 7.5,
  },
  {
    file: 'packages/ui/dist/leaves/create-entity-panel/index.js',
    label: '@abeta.dev/ui/create-entity-panel',
    maxRawKb: 38,
    maxGzipKb: 9.5,
  },
  {
    file: 'packages/ui/dist/leaves/diagnostic-quiz/index.js',
    label: '@abeta.dev/ui/diagnostic-quiz',
    maxRawKb: 40,
    maxGzipKb: 10.5,
  },
  {
    file: 'packages/ui/dist/leaves/filter-select/index.js',
    label: '@abeta.dev/ui/filter-select',
    maxRawKb: 30,
    maxGzipKb: 7.5,
  },
  {
    file: 'packages/ui/dist/leaves/language-toggle/index.js',
    label: '@abeta.dev/ui/language-toggle',
    maxRawKb: 50,
    maxGzipKb: 11.5,
  },
  {
    file: 'packages/ui/dist/leaves/persona-dropdown/index.js',
    label: '@abeta.dev/ui/persona-dropdown',
    maxRawKb: 50,
    maxGzipKb: 11.5,
  },
  {
    file: 'packages/ui/dist/leaves/role-empty-state/index.js',
    label: '@abeta.dev/ui/role-empty-state',
    maxRawKb: 42,
    maxGzipKb: 10.5,
  },
];

function formatKb(bytes) {
  return (bytes / 1024).toFixed(2) + ' KB';
}

// Tree-shaking budgets: bundle a single named import from the root barrel (with
// @abeta.dev/core inlined, as a consumer app would, and every other package external)
// and measure what survives. Before the @__PURE__ pass, one Button
// kept the whole barrel (~390 KB minified).
const TREE_SHAKE_BUDGETS = [
  {
    entry: 'packages/ui/dist/index.js',
    names: ['Button'],
    label: '@abeta.dev/ui barrel: import { Button }',
    maxMinKb: 40,
  },
  {
    entry: 'packages/ui/dist/index.js',
    names: ['Card', 'CardContent', 'CardHeader', 'CardTitle'],
    label: '@abeta.dev/ui barrel: import { Card* }',
    maxMinKb: 40,
  },
];

async function checkTreeShaking() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch {
    console.error('❌ esbuild is not installed; cannot verify root barrel tree-shaking.');
    return false;
  }
  let ok = true;
  console.log('\n🌳 Verifying root barrel tree-shaking...\n');
  for (const budget of TREE_SHAKE_BUDGETS) {
    const entryPath = join(ROOT, budget.entry);
    if (!existsSync(entryPath)) {
      console.error(`❌ ${budget.entry} not found. Did you run "npm run build:packages"?`);
      ok = false;
      continue;
    }
    const result = await esbuild.build({
      stdin: {
        contents: `import { ${budget.names.join(', ')} } from ${JSON.stringify(entryPath)};\nconsole.log(${budget.names.join(', ')});\n`,
        resolveDir: ROOT,
        loader: 'js',
      },
      bundle: true,
      minify: true,
      format: 'esm',
      plugins: [
        {
          name: 'externalize-third-party',
          setup(build) {
            build.onResolve({ filter: /^[^./]/ }, (args) =>
              args.path.startsWith('@abeta.dev/') ? undefined : { path: args.path, external: true }
            );
          },
        },
      ],
      write: false,
      logLevel: 'silent',
    });
    const bytes = result.outputFiles[0].contents.byteLength;
    const passed = bytes / 1024 <= budget.maxMinKb;
    if (!passed) ok = false;
    console.log(`${passed ? '✅' : '❌'} ${budget.label}: ${formatKb(bytes)} minified (<= ${budget.maxMinKb} KB)`);
  }
  return ok;
}

async function checkBundleSizes() {
  console.log('\n📦 Verifying Bundle Size Budgets...\n');

  let hasErrors = false;
  const results = [];

  for (const budget of BUDGETS) {
    const filePath = join(ROOT, budget.file);

    if (!existsSync(filePath)) {
      results.push({
        file: budget.file,
        label: budget.label,
        status: 'MISSING',
        error: `File not found: ${budget.file}. Did you run "npm run build"?`,
      });
      hasErrors = true;
      continue;
    }

    const content = readFileSync(filePath);
    const rawBytes = statSync(filePath).size;
    const gzipBytes = gzipSync(content).length;

    const rawKb = rawBytes / 1024;
    const gzipKb = gzipBytes / 1024;

    const rawPassed = rawKb <= budget.maxRawKb;
    const gzipPassed = gzipKb <= budget.maxGzipKb;
    const passed = rawPassed && gzipPassed;

    if (!passed) {
      hasErrors = true;
    }

    results.push({
      file: budget.file,
      label: budget.label,
      status: passed ? 'PASS' : 'FAIL',
      rawBytes,
      rawKb,
      maxRawKb: budget.maxRawKb,
      rawPassed,
      gzipBytes,
      gzipKb,
      maxGzipKb: budget.maxGzipKb,
      gzipPassed,
    });
  }

  // Print formatted report table
  const colFile = 24;
  const colRaw = 20;
  const colGzip = 20;
  const colStatus = 8;

  console.log(
    'Asset'.padEnd(colFile) +
    'Raw (Max Budget)'.padEnd(colRaw) +
    'Gzip (Max Budget)'.padEnd(colGzip) +
    'Status'.padEnd(colStatus)
  );
  console.log('─'.repeat(colFile + colRaw + colGzip + colStatus));

  for (const res of results) {
    if (res.status === 'MISSING') {
      console.log(
        res.file.padEnd(colFile) +
        'MISSING'.padEnd(colRaw) +
        'MISSING'.padEnd(colGzip) +
        '❌ FAIL'.padEnd(colStatus)
      );
      continue;
    }

    const rawStr = `${formatKb(res.rawBytes)} (<= ${res.maxRawKb} KB)`;
    const gzipStr = `${formatKb(res.gzipBytes)} (<= ${res.maxGzipKb} KB)`;
    const statusStr = res.status === 'PASS' ? '✅ PASS' : '❌ FAIL';

    console.log(
      res.file.padEnd(colFile) +
      rawStr.padEnd(colRaw) +
      gzipStr.padEnd(colGzip) +
      statusStr.padEnd(colStatus)
    );
  }

  console.log('─'.repeat(colFile + colRaw + colGzip + colStatus));

  if (!(await checkTreeShaking())) {
    console.error('\n❌ Root barrel tree-shaking budget exceeded: unused components are no longer being dropped.');
    hasErrors = true;
  }

  if (hasErrors) {
    console.error('\n❌ Bundle size budget exceeded or required assets missing!');
    for (const res of results) {
      if (res.status === 'MISSING') {
        console.error(`  - ${res.file}: ${res.error}`);
      } else if (res.status === 'FAIL') {
        if (!res.rawPassed) {
          console.error(
            `  - ${res.file} (raw): ${formatKb(res.rawBytes)} exceeds budget of ${res.maxRawKb} KB (+${(res.rawKb - res.maxRawKb).toFixed(2)} KB)`
          );
        }
        if (!res.gzipPassed) {
          console.error(
            `  - ${res.file} (gzip): ${formatKb(res.gzipBytes)} exceeds budget of ${res.maxGzipKb} KB (+${(res.gzipKb - res.maxGzipKb).toFixed(2)} KB)`
          );
        }
      }
    }
    process.exit(1);
  }

  console.log('\n✅ All bundle size budgets passed successfully!\n');
  process.exit(0);
}

await checkBundleSizes();
