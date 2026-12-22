#!/usr/bin/env node
/**
 * scripts/verify-directives.mjs
 *
 * Verifies directive placement and universal module safety:
 * 1. 'use client'; must be the literal first token of client entry points:
 *    - dist/index.js
 *    - dist/pdf.js
 *    - dist/hooks/use-toast.js
 *    - dist/india/react/index.js
 * 2. 'use client' must be ABSENT from universal/server modules:
 *    - dist/utils.js
 *    - dist/analytics/index.js
 *    - dist/india/index.js
 * 3. No stray hashed DTS chunk files (e.g., use-toast-*.d.ts) are present in dist.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST_DIR = join(ROOT, 'dist');

const CLIENT_FILES = [
  'dist/index.js',
  'dist/index.cjs',
  'dist/pdf.js',
  'dist/pdf.cjs',
  'dist/hooks/use-toast.js',
  'dist/hooks/use-toast.cjs',
  'dist/india/react/index.js',
  'dist/india/react/index.cjs',
  'dist/analytics/react/index.js',
  'dist/analytics/react/index.cjs',
  'dist/button.js',
  'dist/button.cjs',
  'dist/dialog.js',
  'dist/dialog.cjs',
  'dist/card.js',
  'dist/card.cjs',
  'dist/badge.js',
  'dist/badge.cjs',
  'dist/input.js',
  'dist/input.cjs',
  'dist/data-table.js',
  'dist/data-table.cjs',
  'dist/charts.js',
  'dist/charts.cjs',
  'dist/command.js',
  'dist/command.cjs',
  'dist/drawer.js',
  'dist/drawer.cjs',
  'dist/carousel.js',
  'dist/carousel.cjs',
  'dist/calendar.js',
  'dist/calendar.cjs',
  'dist/date-picker.js',
  'dist/date-picker.cjs',
  'dist/form.js',
  'dist/form.cjs',
  'dist/auth.js',
  'dist/auth.cjs',
];

const UNIVERSAL_FILES = [
  'dist/utils.js',
  'dist/utils.cjs',
  'dist/analytics/index.js',
  'dist/analytics/index.cjs',
  'dist/india/index.js',
  'dist/india/index.cjs',
];

let failed = false;

console.log('🔍 Verifying module directives and packaging integrity...\n');

// 1. Verify Client Entry Points
for (const relPath of CLIENT_FILES) {
  const fullPath = join(ROOT, relPath);
  if (!existsSync(fullPath)) {
    console.error(`❌ [MISSING] File does not exist: ${relPath}`);
    failed = true;
    continue;
  }

  const content = readFileSync(fullPath, 'utf8');
  const trimmed = content.trimStart();

  if (trimmed.startsWith("'use client';") || trimmed.startsWith('"use client";')) {
    console.log(`✅ [CLIENT]  ${relPath} has 'use client' as literal first token.`);
  } else {
    console.error(`❌ [DIRECTIVE ERROR] ${relPath} does NOT start with 'use client';`);
    const preview = content.slice(0, 60).replace(/\n/g, '\\n');
    console.error(`   Actual start: "${preview}..."`);
    failed = true;
  }

  // Detect duplicate directives (e.g. injected banner + source directive)
  const occurrences = (content.match(/['"]use client['"]/g) || []).length;
  if (occurrences > 1) {
    console.error(`❌ [DUPLICATE DIRECTIVE] ${relPath} contains ${occurrences} 'use client' directives!`);
    failed = true;
  }
}

console.log('');

// 2. Verify Universal / Server Modules (zero 'use client' directive)
for (const relPath of UNIVERSAL_FILES) {
  const fullPath = join(ROOT, relPath);
  if (!existsSync(fullPath)) {
    console.error(`❌ [MISSING] File does not exist: ${relPath}`);
    failed = true;
    continue;
  }

  const content = readFileSync(fullPath, 'utf8');

  if (content.includes('use client')) {
    console.error(`❌ [LEAK ERROR] 'use client' directive leaked into universal module: ${relPath}`);
    failed = true;
  } else {
    console.log(`✅ [SERVER]  ${relPath} is free of 'use client' directives.`);
  }
}

console.log('');

// 3. Verify No Stray DTS Chunks in dist/
if (existsSync(DIST_DIR)) {
  const distFiles = readdirSync(DIST_DIR);
  const strayChunks = distFiles.filter((f) => /^use-toast-[A-Za-z0-9_-]+\.d\.(c)?ts$/.test(f));

  if (strayChunks.length > 0) {
    console.error(`❌ [DTS CHUNK ERROR] Stray hashed DTS chunks found in dist/: ${strayChunks.join(', ')}`);
    failed = true;
  } else {
    console.log('✅ [DTS]     No stray hashed DTS chunks found in dist/.');
  }
}

// 4. Verify Built CSS Artifacts in dist/
const CSS_FILES = ['dist/style.css'];
for (const relPath of CSS_FILES) {
  const fullPath = join(ROOT, relPath);
  if (!existsSync(fullPath)) {
    console.error(`❌ [MISSING] File does not exist: ${relPath}`);
    failed = true;
  } else {
    console.log(`✅ [CSS]     ${relPath} exists and is verified.`);
  }
}

// 5. Verify Scoped Monorepo Package Directives & CSS (when workspace packages are built)
const SCOPED_CHECKS = [
  {
    pkg: '@abeta.dev/core',
    distDir: 'packages/core/dist',
    clientFiles: ['packages/core/dist/hooks.js', 'packages/core/dist/hooks.cjs'],
    universalFiles: [
      'packages/core/dist/index.js',
      'packages/core/dist/index.cjs',
      'packages/core/dist/utils.js',
      'packages/core/dist/utils.cjs',
      'packages/core/dist/media.js',
      'packages/core/dist/media.cjs',
    ],
    cssFiles: [],
  },
  {
    pkg: '@abeta.dev/ui',
    distDir: 'packages/ui/dist',
    clientFiles: [
      'packages/ui/dist/index.js',
      'packages/ui/dist/index.cjs',
      'packages/ui/dist/pdf.js',
      'packages/ui/dist/pdf.cjs',
      'packages/ui/dist/pdf-canvas.js',
      'packages/ui/dist/pdf-canvas.cjs',
      'packages/ui/dist/hooks.js',
      'packages/ui/dist/hooks.cjs',
      'packages/ui/dist/hooks/use-toast.js',
      'packages/ui/dist/hooks/use-toast.cjs',
      'packages/ui/dist/responsive-dialog.js',
      'packages/ui/dist/responsive-dialog.cjs',
      'packages/ui/dist/accessible-tab-bar.js',
      'packages/ui/dist/accessible-tab-bar.cjs',
      'packages/ui/dist/app-splash-screen.js',
      'packages/ui/dist/app-splash-screen.cjs',
      'packages/ui/dist/error-boundary.js',
      'packages/ui/dist/error-boundary.cjs',
      'packages/ui/dist/empty-state.js',
      'packages/ui/dist/empty-state.cjs',
      'packages/ui/dist/rag-badge.js',
      'packages/ui/dist/rag-badge.cjs',
      'packages/ui/dist/switch.js',
      'packages/ui/dist/switch.cjs',
      'packages/ui/dist/tabs.js',
      'packages/ui/dist/tabs.cjs',
      'packages/ui/dist/slider.js',
      'packages/ui/dist/slider.cjs',
      'packages/ui/dist/copy-button.js',
      'packages/ui/dist/copy-button.cjs',
      'packages/ui/dist/install-pwa-banner.js',
      'packages/ui/dist/install-pwa-banner.cjs',
      'packages/ui/dist/network-status-banner.js',
      'packages/ui/dist/network-status-banner.cjs',
      'packages/ui/dist/expiry-alert-strip.js',
      'packages/ui/dist/expiry-alert-strip.cjs',
      'packages/ui/dist/toast.js',
      'packages/ui/dist/toast.cjs',
      'packages/ui/dist/field.js',
      'packages/ui/dist/field.cjs',
      'packages/ui/dist/input-group.js',
      'packages/ui/dist/input-group.cjs',
      'packages/ui/dist/range-inputs.js',
      'packages/ui/dist/range-inputs.cjs',
      'packages/ui/dist/range-slider.js',
      'packages/ui/dist/range-slider.cjs',
      'packages/ui/dist/data-sheet.js',
      'packages/ui/dist/data-sheet.cjs',
      'packages/ui/dist/info-tip.js',
      'packages/ui/dist/info-tip.cjs',
      'packages/ui/dist/chip.js',
      'packages/ui/dist/chip.cjs',
      'packages/ui/dist/native-select.js',
      'packages/ui/dist/native-select.cjs',
      'packages/ui/dist/countdown-undo-toast.js',
      'packages/ui/dist/countdown-undo-toast.cjs',
      'packages/ui/dist/combobox.js',
      'packages/ui/dist/combobox.cjs',
      'packages/ui/dist/async-select.js',
      'packages/ui/dist/async-select.cjs',
      'packages/ui/dist/confetti.js',
      'packages/ui/dist/confetti.cjs',
      'packages/ui/dist/mobile-bottom-nav.js',
      'packages/ui/dist/mobile-bottom-nav.cjs',
      'packages/ui/dist/skeleton.js',
      'packages/ui/dist/skeleton.cjs',
      'packages/ui/dist/label.js',
      'packages/ui/dist/label.cjs',
      'packages/ui/dist/textarea.js',
      'packages/ui/dist/textarea.cjs',
      'packages/ui/dist/country-picker.js',
      'packages/ui/dist/country-picker.cjs',
      'packages/ui/dist/percentage-split-editor.js',
      'packages/ui/dist/percentage-split-editor.cjs',
      'packages/ui/dist/async-combobox.js',
      'packages/ui/dist/async-combobox.cjs',
      'packages/ui/dist/delta-pill.js',
      'packages/ui/dist/delta-pill.cjs',
      'packages/ui/dist/sparkline.js',
      'packages/ui/dist/sparkline.cjs',
      'packages/ui/dist/device-frame.js',
      'packages/ui/dist/device-frame.cjs',
      'packages/ui/dist/markdown-inline.js',
      'packages/ui/dist/markdown-inline.cjs',
      'packages/ui/dist/link-preview-card.js',
      'packages/ui/dist/link-preview-card.cjs',
      'packages/ui/dist/composer-command-menu.js',
      'packages/ui/dist/composer-command-menu.cjs',
      'packages/ui/dist/section-anchor-bar.js',
      'packages/ui/dist/section-anchor-bar.cjs',
    ],
    universalFiles: ['packages/ui/dist/utils.js', 'packages/ui/dist/utils.cjs'],
    cssFiles: [
      'packages/ui/dist/style.css',
      'packages/ui/dist/theme.css',
      'packages/ui/dist/tokens-base.css',
    ],
  },
  {
    pkg: '@abeta.dev/india',
    distDir: 'packages/india/dist',
    clientFiles: [
      'packages/india/dist/react/index.js',
      'packages/india/dist/react/index.cjs',
      'packages/india/dist/upi-qr/index.js',
      'packages/india/dist/upi-qr/index.cjs',
    ],
    universalFiles: ['packages/india/dist/index.js', 'packages/india/dist/index.cjs'],
    cssFiles: [],
  },
  {
    pkg: '@abeta.dev/talent',
    distDir: 'packages/talent/dist',
    clientFiles: ['packages/talent/dist/index.js', 'packages/talent/dist/index.cjs'],
    universalFiles: [],
    cssFiles: [],
  },
  {
    pkg: '@abeta.dev/auth',
    distDir: 'packages/auth/dist',
    clientFiles: [
      'packages/auth/dist/index.js',
      'packages/auth/dist/index.cjs',
      'packages/auth/dist/react.js',
      'packages/auth/dist/react.cjs',
      'packages/auth/dist/impersonation-banner.js',
      'packages/auth/dist/impersonation-banner.cjs',
    ],
    universalFiles: ['packages/auth/dist/core.js', 'packages/auth/dist/core.cjs'],
    cssFiles: [],
  },
  {
    pkg: '@abeta.dev/analytics',
    distDir: 'packages/analytics/dist',
    clientFiles: ['packages/analytics/dist/react/index.js', 'packages/analytics/dist/react/index.cjs'],
    universalFiles: ['packages/analytics/dist/index.js', 'packages/analytics/dist/index.cjs'],
    cssFiles: [],
  },
  {
    pkg: '@abeta.dev/push',
    distDir: 'packages/push/dist',
    clientFiles: ['packages/push/dist/react/index.js', 'packages/push/dist/react/index.cjs'],
    universalFiles: [
      'packages/push/dist/index.js',
      'packages/push/dist/index.cjs',
      'packages/push/dist/fcm/index.js',
      'packages/push/dist/fcm/index.cjs',
      'packages/push/dist/sw/index.js',
      'packages/push/dist/sw/index.cjs',
    ],
    cssFiles: [],
  },
  {
    pkg: '@abeta.dev/mcp',
    distDir: 'packages/mcp/dist',
    clientFiles: [],
    universalFiles: ['packages/mcp/dist/index.js', 'packages/mcp/dist/index.cjs'],
    cssFiles: [],
  },
];

for (const scope of SCOPED_CHECKS) {
  if (!existsSync(join(ROOT, scope.distDir))) continue;
  console.log(`\n📦 Verifying ${scope.pkg} directives & outputs...`);

  for (const relPath of scope.clientFiles) {
    const fullPath = join(ROOT, relPath);
    if (!existsSync(fullPath)) {
      console.error(`❌ [MISSING] ${relPath}`);
      failed = true;
      continue;
    }
    const content = readFileSync(fullPath, 'utf8');
    const trimmed = content.trimStart();
    if (!trimmed.startsWith("'use client';") && !trimmed.startsWith('"use client";')) {
      console.error(`❌ [DIRECTIVE ERROR] ${relPath} does NOT start with 'use client';`);
      failed = true;
    } else if ((content.match(/['"]use client['"]/g) || []).length > 1) {
      console.error(`❌ [DUPLICATE DIRECTIVE] ${relPath} contains duplicate 'use client' directives!`);
      failed = true;
    } else {
      console.log(`✅ [CLIENT]  ${relPath} verified.`);
    }
  }

  for (const relPath of scope.universalFiles) {
    const fullPath = join(ROOT, relPath);
    if (!existsSync(fullPath)) {
      console.error(`❌ [MISSING] ${relPath}`);
      failed = true;
      continue;
    }
    const content = readFileSync(fullPath, 'utf8');
    if (content.includes('use client')) {
      console.error(`❌ [LEAK ERROR] 'use client' leaked into server-safe module: ${relPath}`);
      failed = true;
    } else {
      console.log(`✅ [SERVER]  ${relPath} is free of 'use client' directives.`);
    }
  }

  for (const relPath of scope.cssFiles) {
    if (!existsSync(join(ROOT, relPath))) {
      console.error(`❌ [MISSING CSS] ${relPath}`);
      failed = true;
    } else {
      console.log(`✅ [CSS]     ${relPath} exists and is verified.`);
    }
  }
}

console.log('');

if (failed) {
  console.error('❌ Directive and packaging verification failed!\n');
  process.exit(1);
}

console.log('✨ All directives and packaging assertions passed successfully!\n');
process.exit(0);
