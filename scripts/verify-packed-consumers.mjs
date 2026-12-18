#!/usr/bin/env node
/**
 * Build all 9 publishable tarballs (@abeta.dev/core, @abeta.dev/ui, @abeta.dev/india,
 * @abeta.dev/talent, @abeta.dev/auth, @abeta.dev/analytics, @abeta.dev/push,
 * @abeta.dev/mcp, and root @abeta.dev/react-libs) and install them into fresh,
 * non-workspace consumer fixtures:
 *
 *   - Fixture 1: Zero-bloat pure backend / RSC consumer (`@abeta.dev/{core,india,analytics,push,mcp}`)
 *     asserting zero `react`, zero `@abeta.dev/ui`, zero `@radix-ui/*`, zero `firebase`.
 *   - Fixture 2: Full React consumer of all 9 tarballs verifying ESM/CJS imports,
 *     CSS token exports (`style.css`, `theme.css`, `tokens-base.css`), and strict
 *     `'use client'` vs universal directive boundaries.
 *   - Fixture 3: Zero-optional-peers Vite client (`vite build`) + Vite SSR
 *     (`vite build --ssr`) consumer installing ONLY `@abeta.dev/core`, `@abeta.dev/ui`,
 *     `react`, `react-dom`, and `lucide-react` — proving zero optional-peer crashes
 *     across `@abeta.dev/ui` root, all new leaf subpaths, `@abeta.dev/ui/pdf-canvas`,
 *     and `@abeta.dev/ui/tokens-base.css`.
 */

import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(process.cwd());
const scratch = mkdtempSync(join(tmpdir(), 'react-libs-packed-consumer-'));
const tarballs = join(scratch, 'tarballs');
const indiaFixture = join(scratch, 'fixture-india-backend');
const fullFixture = join(scratch, 'fixture-full-react');
const zeroPeerViteFixture = join(scratch, 'fixture-zero-peer-vite');

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`);
  }
  return result.stdout;
}

function pack(cwd) {
  const output = run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', tarballs], cwd);
  const result = JSON.parse(output);
  if (!Array.isArray(result) || !result[0]?.filename) {
    throw new Error(`npm pack returned no tarball for ${cwd}`);
  }
  return join(tarballs, result[0].filename);
}

function readPackageJson(relativePath) {
  return JSON.parse(readFileSync(join(root, relativePath), 'utf8'));
}

try {
  mkdirSync(tarballs);

  const coreTarball = pack(join(root, 'packages/core'));
  const uiTarball = pack(join(root, 'packages/ui'));
  const indiaTarball = pack(join(root, 'packages/india'));
  const talentTarball = pack(join(root, 'packages/talent'));
  const authTarball = pack(join(root, 'packages/auth'));
  const analyticsTarball = pack(join(root, 'packages/analytics'));
  const pushTarball = pack(join(root, 'packages/push'));
  const mcpTarball = pack(join(root, 'packages/mcp'));
  const rootTarball = pack(root);

  const corePackage = readPackageJson('packages/core/package.json');
  const uiPackage = readPackageJson('packages/ui/package.json');
  const indiaPackage = readPackageJson('packages/india/package.json');
  const talentPackage = readPackageJson('packages/talent/package.json');
  const authPackage = readPackageJson('packages/auth/package.json');
  const analyticsPackage = readPackageJson('packages/analytics/package.json');
  const pushPackage = readPackageJson('packages/push/package.json');
  const mcpPackage = readPackageJson('packages/mcp/package.json');
  const rootPackage = readPackageJson('package.json');

  // ── Fixture 1: Zero-bloat pure backend consumer (@abeta.dev/{core,india,analytics,push,mcp}) ──
  mkdirSync(indiaFixture);
  writeFileSync(
    join(indiaFixture, 'package.json'),
    `${JSON.stringify(
      {
        name: 'packed-backend-zero-bloat-consumer',
        private: true,
        type: 'module',
        dependencies: {
          [corePackage.name]: `file:${coreTarball}`,
          [indiaPackage.name]: `file:${indiaTarball}`,
          [analyticsPackage.name]: `file:${analyticsTarball}`,
          [pushPackage.name]: `file:${pushTarball}`,
          [mcpPackage.name]: `file:${mcpTarball}`,
        },
      },
      null,
      2
    )}\n`
  );

  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], indiaFixture);

  writeFileSync(
    join(indiaFixture, 'verify.mjs'),
    `import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const corePkgName = ${JSON.stringify(corePackage.name)};
const indiaPkgName = ${JSON.stringify(indiaPackage.name)};
const analyticsPkgName = ${JSON.stringify(analyticsPackage.name)};
const pushPkgName = ${JSON.stringify(pushPackage.name)};
const mcpPkgName = ${JSON.stringify(mcpPackage.name)};

// 1. Assert zero React / @abeta.dev/ui / Radix / Lucide / firebase bloat in node_modules
for (const forbidden of ['react', '@abeta.dev/ui', 'lucide-react', 'firebase', '@radix-ui']) {
  const parts = forbidden.split('/');
  if (existsSync(join(process.cwd(), 'node_modules', ...parts))) {
    throw new Error(\`Zero-bloat regression: backend packages unexpectedly pulled in "\${forbidden}".\`);
  }
}

// 2. Assert pure ESM import and runtime execution for @abeta.dev/core
const core = await import(corePkgName);
const coreUtils = await import(\`\${corePkgName}/utils\`);
if (core.cn('px-2', 'px-4') !== 'px-4' || coreUtils.safeHttpUrl('javascript:alert(1)') !== null) {
  throw new Error(\`\${corePkgName} failed pure utility verification.\`);
}

// 3. Assert pure ESM import and runtime execution for @abeta.dev/india (Mod-36 checksum + FY 2026-27 paise tax)
const india = await import(indiaPkgName);
if (typeof india.validateGSTIN !== 'function' || typeof india.calculateGstTdsPaise !== 'function') {
  throw new Error(\`\${indiaPkgName} did not export validateGSTIN / calculateGstTdsPaise.\`);
}
if (india.validateGSTIN('27AAPFU0939F1ZV') !== undefined) {
  throw new Error('validateGSTIN failed on valid checksum GSTIN.');
}
if (india.validateGSTIN('27AAPFU0939F1Z0') === undefined) {
  throw new Error('validateGSTIN failed to reject corrupted Mod-36 GSTIN check digit.');
}
const split = india.calculateGSTSplit(1000, 18, false);
if (split.igstAmount !== 180 || split.totalPayable !== 1180) {
  throw new Error(\`Unexpected GST split result: \${JSON.stringify(split)}\`);
}
const paiseTax = india.calculateGstTdsPaise({
  amountPaise: 10_000_000,
  gstRatePercent: 18,
  isIntraState: true,
  tdsSection: '194J',
  barterBenefitPaise: 2_500_000,
});
if (paiseTax.cashTdsPaise !== 1_000_000 || !paiseTax.section194RTriggered || paiseTax.section194RTdsPaise !== 250_000) {
  throw new Error(\`Unexpected calculateGstTdsPaise result: \${JSON.stringify(paiseTax)}\`);
}

// 4. Assert pure Node import and execution for @abeta.dev/analytics
const analytics = await import(analyticsPkgName);
if (typeof analytics.AnalyticsEngine !== 'function' || typeof analytics.ConsoleAdapter !== 'function') {
  throw new Error(\`\${analyticsPkgName} did not export AnalyticsEngine / ConsoleAdapter.\`);
}

// 5. Assert pure Node/SSR execution for @abeta.dev/push
const push = await import(pushPkgName);
if (typeof push.PushClient !== 'function' || typeof push.getWebPushSupport !== 'function' || push.sanitizePushUrl('https://evil.example') !== '/') {
  throw new Error(\`\${pushPkgName} failed SSR/sanitization verification.\`);
}

// 6. Assert offline bundled knowledge + MCP JSON-RPC execution for @abeta.dev/mcp
const mcp = await import(mcpPkgName);
const bundle = mcp.loadBundledKnowledge();
const handler = mcp.createAbetaMcpHandler(bundle);
const initRes = handler({ jsonrpc: '2.0', id: 1, method: 'initialize' });
if (initRes?.result?.serverInfo?.name !== '@abeta.dev/mcp') {
  throw new Error(\`Unexpected MCP initialize response: \${JSON.stringify(initRes)}\`);
}
const rscCheck = mcp.checkRscBoundary(bundle, '@abeta.dev/core');
if (!rscCheck.found || !rscCheck.rscSafe) {
  throw new Error(\`Unexpected MCP RSC boundary check for @abeta.dev/core: \${JSON.stringify(rscCheck)}\`);
}

// 7. Assert dist/index.js (ESM) and dist/index.cjs (CJS) have NO 'use client' directive
for (const pkgName of [corePkgName, \`\${corePkgName}/utils\`, indiaPkgName, analyticsPkgName, pushPkgName, mcpPkgName]) {
  const esmEntry = fileURLToPath(import.meta.resolve(pkgName));
  const cjsEntry = require.resolve(pkgName);
  for (const [format, entryPath] of [['ESM', esmEntry], ['CJS', cjsEntry]]) {
    const source = readFileSync(entryPath, 'utf8');
    if (/['"]use client['"]/.test(source)) {
      throw new Error(\`\${pkgName} (\${format}: \${entryPath}) unexpectedly contains a 'use client' directive.\`);
    }
  }
}

console.log('✅ Fixture 1 passed: pure backend @abeta.dev/{core,india,analytics,push,mcp} verified (zero React/UI/Radix bloat, no client directive).');
`
  );
  run('node', ['verify.mjs'], indiaFixture);

  // ── Fixture 2: Full React consumer of all 9 tarballs ───────────────────────
  mkdirSync(fullFixture);
  const localScopedTarballs = {
    [corePackage.name]: `file:${coreTarball}`,
    [uiPackage.name]: `file:${uiTarball}`,
    [indiaPackage.name]: `file:${indiaTarball}`,
    [talentPackage.name]: `file:${talentTarball}`,
    [authPackage.name]: `file:${authTarball}`,
    [analyticsPackage.name]: `file:${analyticsTarball}`,
    [pushPackage.name]: `file:${pushTarball}`,
    [mcpPackage.name]: `file:${mcpTarball}`,
  };

  writeFileSync(
    join(fullFixture, 'package.json'),
    `${JSON.stringify(
      {
        name: 'packed-react-libs-full-consumer',
        private: true,
        type: 'module',
        dependencies: {
          ...uiPackage.peerDependencies,
          ...indiaPackage.peerDependencies,
          ...talentPackage.peerDependencies,
          ...authPackage.peerDependencies,
          ...analyticsPackage.peerDependencies,
          ...rootPackage.peerDependencies,
          ...localScopedTarballs,
          [rootPackage.name]: `file:${rootTarball}`,
        },
        overrides: {
          ...localScopedTarballs,
        },
      },
      null,
      2
    )}\n`
  );

  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], fullFixture);

  writeFileSync(
    join(fullFixture, 'verify.mjs'),
    `import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const corePkgName = ${JSON.stringify(corePackage.name)};
const uiPkgName = ${JSON.stringify(uiPackage.name)};
const indiaPkgName = ${JSON.stringify(indiaPackage.name)};
const talentPkgName = ${JSON.stringify(talentPackage.name)};
const authPkgName = ${JSON.stringify(authPackage.name)};
const analyticsPkgName = ${JSON.stringify(analyticsPackage.name)};
const pushPkgName = ${JSON.stringify(pushPackage.name)};
const mcpPkgName = ${JSON.stringify(mcpPackage.name)};
const rootPkgName = ${JSON.stringify(rootPackage.name)};

const startsWithClientDirective = (source) =>
  ["'", '"'].some((quote) => source.trimStart().startsWith(\`\${quote}use client\${quote}\`));
const containsClientDirective = (source) => /['"]use client['"]/.test(source);

// 1. Verify runtime ESM imports across all 9 packages + new v0.28 leaf subpaths
const importTargets = [
  corePkgName,
  \`\${corePkgName}/utils\`,
  \`\${corePkgName}/hooks\`,
  uiPkgName,
  \`\${uiPkgName}/utils\`,
  \`\${uiPkgName}/hooks\`,
  \`\${uiPkgName}/button\`,
  \`\${uiPkgName}/dialog\`,
  \`\${uiPkgName}/responsive-dialog\`,
  \`\${uiPkgName}/accessible-tab-bar\`,
  \`\${uiPkgName}/error-boundary\`,
  \`\${uiPkgName}/empty-state\`,
  \`\${uiPkgName}/rag-badge\`,
  \`\${uiPkgName}/switch\`,
  \`\${uiPkgName}/tabs\`,
  \`\${uiPkgName}/slider\`,
  \`\${uiPkgName}/copy-button\`,
  \`\${uiPkgName}/install-pwa-banner\`,
  \`\${uiPkgName}/network-status-banner\`,
  \`\${uiPkgName}/expiry-alert-strip\`,
  \`\${uiPkgName}/toast\`,
  \`\${uiPkgName}/field\`,
  \`\${uiPkgName}/input-group\`,
  \`\${uiPkgName}/range-inputs\`,
  \`\${uiPkgName}/data-sheet\`,
  \`\${uiPkgName}/info-tip\`,
  \`\${uiPkgName}/chip\`,
  \`\${uiPkgName}/native-select\`,
  \`\${uiPkgName}/countdown-undo-toast\`,
  \`\${uiPkgName}/combobox\`,
  \`\${uiPkgName}/async-select\`,
  \`\${uiPkgName}/confetti\`,
  \`\${uiPkgName}/pdf-canvas\`,
  \`\${uiPkgName}/hooks/use-toast\`,
  indiaPkgName,
  \`\${indiaPkgName}/react\`,
  talentPkgName,
  authPkgName,
  \`\${authPkgName}/core\`,
  \`\${authPkgName}/react\`,
  \`\${authPkgName}/core/use-click-backpressure\`,
  analyticsPkgName,
  \`\${analyticsPkgName}/react\`,
  pushPkgName,
  \`\${pushPkgName}/fcm\`,
  \`\${pushPkgName}/sw\`,
  \`\${pushPkgName}/react\`,
  mcpPkgName,
  rootPkgName,
  \`\${rootPkgName}/auth\`,
];

for (const specifier of importTargets) {
  await import(specifier);
}
console.log(\`✅ Fixture 2 imports passed across all \${importTargets.length} subpaths.\`);

// 2. Verify @abeta.dev/ui CSS exports resolve and ship design tokens (incl. collision-free tokens-base.css)
for (const cssSubpath of [\`\${uiPkgName}/style.css\`, \`\${uiPkgName}/theme.css\`]) {
  const cssPath = require.resolve(cssSubpath);
  const cssContent = readFileSync(cssPath, 'utf8');
  if (!cssContent.includes('--primary')) {
    throw new Error(\`CSS export "\${cssSubpath}" (\${cssPath}) is missing required "--primary" design token.\`);
  }
}
const tokensBasePath = require.resolve(\`\${uiPkgName}/tokens-base.css\`);
const tokensBaseContent = readFileSync(tokensBasePath, 'utf8');
if (!tokensBaseContent.includes('--abeta-accent-hover') || !tokensBaseContent.includes('--abeta-surface')) {
  throw new Error(\`CSS export "\${uiPkgName}/tokens-base.css" is missing --abeta-* adapter tokens.\`);
}
console.log('✅ Fixture 2 CSS exports passed (@abeta.dev/ui/{style,theme,tokens-base}.css verified).');

// 3. Verify directive boundaries on BOTH ESM and CJS outputs
const clientEntrypoints = [
  \`\${corePkgName}/hooks\`,
  uiPkgName,
  \`\${uiPkgName}/hooks\`,
  \`\${uiPkgName}/button\`,
  \`\${uiPkgName}/dialog\`,
  \`\${uiPkgName}/responsive-dialog\`,
  \`\${uiPkgName}/accessible-tab-bar\`,
  \`\${uiPkgName}/error-boundary\`,
  \`\${uiPkgName}/empty-state\`,
  \`\${uiPkgName}/rag-badge\`,
  \`\${uiPkgName}/switch\`,
  \`\${uiPkgName}/tabs\`,
  \`\${uiPkgName}/slider\`,
  \`\${uiPkgName}/copy-button\`,
  \`\${uiPkgName}/install-pwa-banner\`,
  \`\${uiPkgName}/network-status-banner\`,
  \`\${uiPkgName}/expiry-alert-strip\`,
  \`\${uiPkgName}/toast\`,
  \`\${uiPkgName}/field\`,
  \`\${uiPkgName}/input-group\`,
  \`\${uiPkgName}/range-inputs\`,
  \`\${uiPkgName}/data-sheet\`,
  \`\${uiPkgName}/info-tip\`,
  \`\${uiPkgName}/chip\`,
  \`\${uiPkgName}/native-select\`,
  \`\${uiPkgName}/countdown-undo-toast\`,
  \`\${uiPkgName}/pdf-canvas\`,
  \`\${uiPkgName}/hooks/use-toast\`,
  \`\${indiaPkgName}/react\`,
  talentPkgName,
  authPkgName,
  \`\${authPkgName}/react\`,
  \`\${authPkgName}/core/use-click-backpressure\`,
  \`\${analyticsPkgName}/react\`,
  \`\${pushPkgName}/react\`,
  rootPkgName,
  \`\${rootPkgName}/auth\`,
];

const universalEntrypoints = [
  corePkgName,
  \`\${corePkgName}/utils\`,
  \`\${uiPkgName}/utils\`,
  indiaPkgName,
  \`\${authPkgName}/core\`,
  analyticsPkgName,
  pushPkgName,
  \`\${pushPkgName}/fcm\`,
  \`\${pushPkgName}/sw\`,
  mcpPkgName,
];

for (const specifier of clientEntrypoints) {
  const esmPath = fileURLToPath(import.meta.resolve(specifier));
  const cjsPath = require.resolve(specifier);
  for (const [format, filePath] of [['ESM', esmPath], ['CJS', cjsPath]]) {
    const source = readFileSync(filePath, 'utf8');
    if (!startsWithClientDirective(source)) {
      throw new Error(\`Client entrypoint "\${specifier}" (\${format}: \${filePath}) is missing a leading 'use client' directive.\`);
    }
  }
}

for (const specifier of universalEntrypoints) {
  const esmPath = fileURLToPath(import.meta.resolve(specifier));
  const cjsPath = require.resolve(specifier);
  for (const [format, filePath] of [['ESM', esmPath], ['CJS', cjsPath]]) {
    const source = readFileSync(filePath, 'utf8');
    if (containsClientDirective(source)) {
      throw new Error(\`Universal/server entrypoint "\${specifier}" (\${format}: \${filePath}) unexpectedly contains a 'use client' directive.\`);
    }
  }
}

console.log('✅ Fixture 2 directive boundaries passed across all 9 packages (ESM & CJS).');
`
  );
  run('node', ['verify.mjs'], fullFixture);

  // ── Fixture 3: Zero-Optional-Peers Vite Build + Vite SSR Build ──────────────
  // Installs ONLY @abeta.dev/core, @abeta.dev/ui, react, react-dom, and lucide-react
  // (ZERO optional peers: no cmdk, vaul, recharts, next-themes, react-day-picker,
  // react-hook-form, embla-carousel-react, canvas-confetti, react-pdf, pdfjs-dist).
  mkdirSync(join(zeroPeerViteFixture, 'src'), { recursive: true });
  writeFileSync(
    join(zeroPeerViteFixture, 'package.json'),
    `${JSON.stringify(
      {
        name: 'packed-zero-optional-peers-vite-consumer',
        private: true,
        type: 'module',
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          'lucide-react': '^0.577.0',
          [corePackage.name]: `file:${coreTarball}`,
          [uiPackage.name]: `file:${uiTarball}`,
        },
        overrides: {
          [corePackage.name]: `file:${coreTarball}`,
          [uiPackage.name]: `file:${uiTarball}`,
        },
      },
      null,
      2
    )}\n`
  );

  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], zeroPeerViteFixture);

  // Verify ZERO optional peers exist in Fixture 3 node_modules
  const optionalPeers = [
    '@tanstack/react-table',
    'canvas-confetti',
    'cmdk',
    'embla-carousel-react',
    'next-themes',
    'react-day-picker',
    'react-hook-form',
    'react-pdf',
    'pdfjs-dist',
    'recharts',
    'vaul',
  ];
  for (const peer of optionalPeers) {
    if (existsSync(join(zeroPeerViteFixture, 'node_modules', peer))) {
      throw new Error(`Fixture 3 invariant violated: optional peer "${peer}" should NOT be installed.`);
    }
  }

  writeFileSync(
    join(zeroPeerViteFixture, 'index.html'),
    `<!doctype html>
<html lang="en">
  <body>
    <div id="root"></div>
    <script type="module" src="/src/entry-client.mjs"></script>
  </body>
</html>
`
  );

  writeFileSync(
    join(zeroPeerViteFixture, 'src', 'app.mjs'),
    `import React from 'react';
import { cn } from '@abeta.dev/core';
import { useLocalStorage, usePlatform, usePWAInstall, useOfflineQueue } from '@abeta.dev/core/hooks';
import { Button, Badge, SonnerToaster } from '@abeta.dev/ui';
import { ResponsiveDialog } from '@abeta.dev/ui/responsive-dialog';
import { AccessibleTabBar } from '@abeta.dev/ui/accessible-tab-bar';
import { PanelErrorBoundary } from '@abeta.dev/ui/error-boundary';
import { EmptyState } from '@abeta.dev/ui/empty-state';
import { RagBadge } from '@abeta.dev/ui/rag-badge';
import { Switch } from '@abeta.dev/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@abeta.dev/ui/tabs';
import { Slider } from '@abeta.dev/ui/slider';
import { CopyButton } from '@abeta.dev/ui/copy-button';
import { InstallPwaBanner } from '@abeta.dev/ui/install-pwa-banner';
import { NetworkStatusBanner } from '@abeta.dev/ui/network-status-banner';
import { ExpiryAlertStrip } from '@abeta.dev/ui/expiry-alert-strip';
import { ToastProvider, ToastViewport } from '@abeta.dev/ui/toast';
import { Field, FieldLabel } from '@abeta.dev/ui/field';
import { InputGroup } from '@abeta.dev/ui/input-group';
import { RangeInputs } from '@abeta.dev/ui/range-inputs';
import { InfoTip } from '@abeta.dev/ui/info-tip';
import { Chip, ChipGroup } from '@abeta.dev/ui/chip';
import { NativeSelect } from '@abeta.dev/ui/native-select';
import { CountdownUndoToast } from '@abeta.dev/ui/countdown-undo-toast';
import { PdfCanvasViewer } from '@abeta.dev/ui/pdf-canvas';

export function ZeroPeerApp() {
  const [val] = useLocalStorage('zero-peer-key', 'ready');
  const platform = usePlatform();
  const pwa = usePWAInstall();
  const queue = useOfflineQueue();

  return React.createElement(
    PanelErrorBoundary,
    { panelName: 'ZeroPeerRoot' },
    React.createElement(
      'main',
      { className: cn('p-4', 'space-y-4'), 'data-platform': platform.platformName, 'data-online': String(queue.isOnline), 'data-pwa': String(pwa.canInstall) },
      React.createElement(Button, null, 'Zero-Peer CTA ', val),
      React.createElement(Badge, null, 'OK'),
      React.createElement(RagBadge, { status: 'verified', label: 'Healthy' }),
      React.createElement(AccessibleTabBar, {
        tabs: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
        value: 'a',
        onValueChange: () => {},
        ariaLabel: 'Zero peer tabs',
      }),
      React.createElement(Switch, { 'aria-label': 'Toggle' }),
      React.createElement(Slider, { defaultValue: [25], max: 100, 'aria-label': 'Range' }),
      React.createElement(Tabs, { defaultValue: 't1' },
        React.createElement(TabsList, null, React.createElement(TabsTrigger, { value: 't1' }, 'Tab 1')),
        React.createElement(TabsContent, { value: 't1' }, 'Panel 1')
      ),
      React.createElement(CopyButton, { value: 'copy-me', defaultText: 'Copy' }),
      React.createElement(EmptyState, { title: 'Empty', description: 'Zero peers required' }),
      React.createElement(Field, { id: 'f1' }, React.createElement(FieldLabel, null, 'Field')),
      React.createElement(InputGroup, null, React.createElement('input', { 'aria-label': 'Grouped' })),
      React.createElement(RangeInputs, { min: 100, max: 500, scale: 100, onChange: () => {}, legend: 'Budget' }),
      React.createElement(InfoTip, { content: 'Helpful info' }),
      React.createElement(ChipGroup, { legend: 'Tags' }, React.createElement(Chip, { selected: true, onSelectedChange: () => {} }, 'Active')),
      React.createElement(NativeSelect, { label: 'Region', options: [{ value: 'in', label: 'India' }] }),
      React.createElement(CountdownUndoToast, { open: true, message: 'Archived', onUndo: () => {} }),
      React.createElement(ResponsiveDialog, { open: false, onOpenChange: () => {}, title: 'Modal' }, 'Body'),
      React.createElement(InstallPwaBanner, null),
      React.createElement(NetworkStatusBanner, { isOnline: true, pendingCount: 0 }),
      React.createElement(ExpiryAlertStrip, { title: 'Alerts', now: new Date('2026-06-01T00:00:00Z'), items: [] }),
      React.createElement(ToastProvider, null, React.createElement(ToastViewport, null)),
      React.createElement(SonnerToaster, { theme: 'light' }),
      React.createElement(PdfCanvasViewer, { file: 'sample.pdf' })
    )
  );
}
`
  );

  writeFileSync(
    join(zeroPeerViteFixture, 'src', 'entry-client.mjs'),
    `import '@abeta.dev/ui/tokens-base.css';
import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { ZeroPeerApp } from './app.mjs';

const el = document.getElementById('root');
if (el) {
  hydrateRoot(el, React.createElement(ZeroPeerApp));
}
`
  );

  writeFileSync(
    join(zeroPeerViteFixture, 'src', 'entry-server.mjs'),
    `import React from 'react';
import { renderToString } from 'react-dom/server';
import { ZeroPeerApp } from './app.mjs';

export function render() {
  return renderToString(React.createElement(ZeroPeerApp));
}
`
  );

  const viteBin = join(root, 'node_modules', '.bin', 'vite');
  run(viteBin, ['build', '--outDir', 'dist/client'], zeroPeerViteFixture);
  run(viteBin, ['build', '--ssr', 'src/entry-server.mjs', '--outDir', 'dist/server'], zeroPeerViteFixture);

  writeFileSync(
    join(zeroPeerViteFixture, 'verify-ssr.mjs'),
    `import { existsSync } from 'node:fs';
const ssrEntry = existsSync('./dist/server/entry-server.mjs')
  ? './dist/server/entry-server.mjs'
  : './dist/server/entry-server.js';
const { render } = await import(ssrEntry);
const html = render();
if (!html.includes('Zero-Peer CTA') || !html.includes('data-platform="desktop"') || !html.includes('data-online="true"')) {
  throw new Error(\`Unexpected Vite SSR output: \${html.slice(0, 300)}\`);
}
console.log('✅ Fixture 3 passed: zero-optional-peers vite build + vite build --ssr + SSR renderToString verified.');
`
  );
  run('node', ['verify-ssr.mjs'], zeroPeerViteFixture);

  const verifiedTarballs = [
    coreTarball,
    uiTarball,
    indiaTarball,
    talentTarball,
    authTarball,
    analyticsTarball,
    pushTarball,
    mcpTarball,
    rootTarball,
  ].map((t) => basename(t));
  console.log(`✅ Packed external consumers verified all 9 tarballs: ${verifiedTarballs.join(', ')}.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
