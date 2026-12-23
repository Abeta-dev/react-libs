#!/usr/bin/env node
/**
 * Build all 9 publishable tarballs (@abeta.dev/core, @abeta.dev/ui, @abeta.dev/india,
 * @abeta.dev/talent, @abeta.dev/auth, @abeta.dev/analytics, @abeta.dev/push,
 * @abeta.dev/mcp, and root @abeta.dev/react-libs) and install them into fresh,
 * non-workspace consumer fixtures:
 *
 *   - Fixture 1: Zero-bloat pure backend / RSC consumer (`@abeta.dev/{core,india,analytics,push,mcp}`)
 *     asserting zero `react`, zero `@abeta.dev/ui`, zero `@radix-ui/*`, zero `@base-ui/*`, zero `firebase`, zero `qrcode`.
 *   - Fixture 2: Full React consumer of all 9 tarballs verifying ESM/CJS imports (incl. `@abeta.dev/india/upi-qr`),
 *     CSS token exports (`style.css`, `theme.css`, `tokens-base.css`), and strict
 *     `'use client'` vs universal directive boundaries.
 *   - Fixture 3: Zero-headless / zero-optional-peers Vite client (`vite build`) + Vite SSR
 *     (`vite build --ssr`) + strict TypeScript (`tsc --noEmit --skipLibCheck false`) consumer
 *     installing ONLY `@abeta.dev/core`, `@abeta.dev/ui`, `react`, `react-dom`, `lucide-react`
 *     — proving all 59 zero-dependency subpaths (56 UI component leaves incl. native Button, Switch,
 *     Checkbox, Tabs, Accordion, Label, Avatar, Progress, Separator, RadioGroup, Toggle, ToggleGroup,
 *     Collapsible, AspectRatio, Breadcrumb, ButtonGroup, Item, Field, InputGroup, CopyButton, Toast,
 *     `@abeta.dev/ui/pdf-canvas` & `@abeta.dev/ui/error-state` plus `@abeta.dev/ui/utils`,
 *     `@abeta.dev/ui/hooks`, `@abeta.dev/ui/hooks/use-toast`), `@abeta.dev/ui/tokens-base.css`,
 *     and per-leaf Tailwind v4 `@source` scanning build and typecheck cleanly with zero `@radix-ui/*`,
 *     `@base-ui/*`, `sonner`, `date-fns`, `input-otp`, `react-resizable-panels`, `qrcode`, or heavy optional peers installed.
 *   - Fixture 4: `@abeta.dev/india/react` WITHOUT `qrcode` installed — verifying non-QR imports
 *     (`AmountSummaryCardIndia`, `LanguageToggle`, `BilingualTooltip`) succeed cleanly in
 *     Node ESM, Vite SSR (`vite build --ssr`), AND esbuild (`esbuild --bundle`).
 *   - Fixture 5: Standalone `@abeta.dev/talent` consumer installing ONLY its minimal peers
 *     (`@abeta.dev/core`, `@abeta.dev/ui`, `@base-ui/react`,
 *     `lucide-react`, `react`, `react-dom`) — proving `vite build`, `vite build --ssr`, and
 *     SSR `renderToString` succeed without installing `@radix-ui/*` or the rest of `@abeta.dev/ui`'s optional peers.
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
const indiaNoQrFixture = join(scratch, 'fixture-india-no-qrcode');
const talentStandaloneFixture = join(scratch, 'fixture-talent-standalone');

const viteBin = join(root, 'node_modules', '.bin', 'vite');
const tscBin = join(root, 'node_modules', '.bin', 'tsc');
const esbuildBin = join(root, 'node_modules', '.bin', 'esbuild');
const tailwindBin = join(root, 'node_modules', '.bin', 'tailwindcss');

function run(command, args, cwd = root, options = {}) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: 'pipe', ...options });
  if (result.error) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw result.error;
  }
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

// 1. Assert zero React / @abeta.dev/ui / Radix / Base UI / Lucide / firebase / qrcode bloat in node_modules
for (const forbidden of ['react', '@abeta.dev/ui', 'lucide-react', 'firebase', '@radix-ui', '@base-ui', 'qrcode']) {
  const parts = forbidden.split('/');
  if (existsSync(join(process.cwd(), 'node_modules', ...parts))) {
    throw new Error(\`Zero-bloat regression: backend packages unexpectedly pulled in "\${forbidden}".\`);
  }
}

// 2. Assert pure ESM import and runtime execution for @abeta.dev/core
const core = await import(corePkgName);
const coreUtils = await import(\`\${corePkgName}/utils\`);
const coreMedia = await import(\`\${corePkgName}/media\`);
const sampleHash = coreMedia.rgbaToThumbHash(8, 8, new Uint8Array(8 * 8 * 4).fill(255));
const sampleB64 = coreMedia.encodeThumbHashBase64(sampleHash);
const samplePngUrl = coreMedia.thumbHashToDataUrl(coreMedia.decodeThumbHashBase64(sampleB64));
if (
  core.cn('px-2', 'px-4') !== 'px-4' ||
  coreUtils.safeHttpUrl('javascript:alert(1)') !== null ||
  !core.isValidEmail('ops@example.com') ||
  !coreUtils.isValidPhone('9876543210', 'IN') ||
  !coreUtils.validateRequired('ok', 'Field').isValid ||
  !coreUtils.validatePositiveNumber(10, 'Qty').isValid ||
  !coreUtils.validateDateRange('2026-04-01', '2026-04-02').isValid ||
  !coreUtils.validateTimeRange('09:00', '10:00').isValid ||
  !coreUtils.validatePassword('Pass1234!').isValid ||
  coreMedia.readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])) !== 1 ||
  !samplePngUrl.startsWith('data:image/png;base64,')
) {
  throw new Error(\`\${corePkgName} failed pure utility, validator, or media verification.\`);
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

// 5. Assert pure Node/SSR execution for @abeta.dev/push (instantiate PushClient without .destroy()
// so any BroadcastChannel/timer SSR handle leak hangs Node exit here)
const push = await import(pushPkgName);
if (typeof push.PushClient !== 'function' || typeof push.getWebPushSupport !== 'function' || push.sanitizePushUrl('https://evil.example') !== '/') {
  throw new Error(\`\${pushPkgName} failed SSR/sanitization verification.\`);
}
const ssrPushTransport = push.createBffPushTransport({ baseUrl: 'https://api.example.test' });
const ssrPushClient = new push.PushClient({
  adapter: new push.MockPushAdapter(),
  transport: ssrPushTransport,
});
const ssrVapidPushClient = new push.PushClient({
  adapter: new push.VapidPushAdapter(),
  transport: ssrPushTransport,
});
if (ssrPushClient.getSnapshot().deviceId !== 'ssr_device' || ssrVapidPushClient.getSnapshot().deviceId !== 'ssr_device') {
  throw new Error(\`\${pushPkgName} PushClient did not return expected SSR snapshot.\`);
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
for (const pkgName of [corePkgName, \`\${corePkgName}/utils\`, \`\${corePkgName}/media\`, indiaPkgName, analyticsPkgName, pushPkgName, mcpPkgName]) {
  const esmEntry = fileURLToPath(import.meta.resolve(pkgName));
  const cjsEntry = require.resolve(pkgName);
  for (const [format, entryPath] of [['ESM', esmEntry], ['CJS', cjsEntry]]) {
    const source = readFileSync(entryPath, 'utf8');
    if (/['"]use client['"]/.test(source)) {
      throw new Error(\`\${pkgName} (\${format}: \${entryPath}) unexpectedly contains a 'use client' directive.\`);
    }
  }
}

console.log('✅ Fixture 1 passed: pure backend @abeta.dev/{core,india,analytics,push,mcp} verified (zero React/UI/Radix/qrcode bloat, no client directive).');
`
  );
  run('node', ['verify.mjs'], indiaFixture, { timeout: 15_000 });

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
        devDependencies: {
          '@types/react': '^19.0.0',
          '@types/react-dom': '^19.0.0',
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

// 1. Verify runtime ESM imports across all 9 packages + leaf subpaths
const importTargets = [
  corePkgName,
  \`\${corePkgName}/utils\`,
  \`\${corePkgName}/hooks\`,
  \`\${corePkgName}/media\`,
  uiPkgName,
  \`\${uiPkgName}/utils\`,
  \`\${uiPkgName}/hooks\`,
  \`\${uiPkgName}/button\`,
  \`\${uiPkgName}/dialog\`,
  \`\${uiPkgName}/responsive-dialog\`,
  \`\${uiPkgName}/accessible-tab-bar\`,
  \`\${uiPkgName}/app-splash-screen\`,
  \`\${uiPkgName}/error-boundary\`,
  \`\${uiPkgName}/error-state\`,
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
  \`\${uiPkgName}/range-slider\`,
  \`\${uiPkgName}/data-sheet\`,
  \`\${uiPkgName}/info-tip\`,
  \`\${uiPkgName}/chip\`,
  \`\${uiPkgName}/native-select\`,
  \`\${uiPkgName}/countdown-undo-toast\`,
  \`\${uiPkgName}/combobox\`,
  \`\${uiPkgName}/async-select\`,
  \`\${uiPkgName}/confetti\`,
  \`\${uiPkgName}/mobile-bottom-nav\`,
  \`\${uiPkgName}/skeleton\`,
  \`\${uiPkgName}/label\`,
  \`\${uiPkgName}/textarea\`,
  \`\${uiPkgName}/country-picker\`,
  \`\${uiPkgName}/percentage-split-editor\`,
  \`\${uiPkgName}/async-combobox\`,
  \`\${uiPkgName}/delta-pill\`,
  \`\${uiPkgName}/sparkline\`,
  \`\${uiPkgName}/device-frame\`,
  \`\${uiPkgName}/markdown-inline\`,
  \`\${uiPkgName}/link-preview-card\`,
  \`\${uiPkgName}/composer-command-menu\`,
  \`\${uiPkgName}/section-anchor-bar\`,
  \`\${uiPkgName}/accordion\`,
  \`\${uiPkgName}/aspect-ratio\`,
  \`\${uiPkgName}/avatar\`,
  \`\${uiPkgName}/breadcrumb\`,
  \`\${uiPkgName}/button-group\`,
  \`\${uiPkgName}/checkbox\`,
  \`\${uiPkgName}/collapsible\`,
  \`\${uiPkgName}/item\`,
  \`\${uiPkgName}/progress\`,
  \`\${uiPkgName}/radio-group\`,
  \`\${uiPkgName}/separator\`,
  \`\${uiPkgName}/toggle\`,
  \`\${uiPkgName}/toggle-group\`,
  \`\${uiPkgName}/pdf-canvas\`,
  \`\${uiPkgName}/hooks/use-toast\`,
  indiaPkgName,
  \`\${indiaPkgName}/react\`,
  \`\${indiaPkgName}/upi-qr\`,
  talentPkgName,
  authPkgName,
  \`\${authPkgName}/core\`,
  \`\${authPkgName}/react\`,
  \`\${authPkgName}/impersonation-banner\`,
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
const authCoreMod = await import(\`\${authPkgName}/core\`);
const packedVerifier = authCoreMod.generateCodeVerifier();
const packedChallenge = await authCoreMod.generateCodeChallenge(packedVerifier);
if (
  typeof authCoreMod.generateOAuthState() !== 'string' ||
  packedVerifier.length !== 43 ||
  packedChallenge.length !== 43 ||
  authCoreMod.isValidRedirectUrl('/dashboard') !== true ||
  authCoreMod.isValidRedirectUrl('//evil.example') !== false
) {
  throw new Error(\`Packed \${authPkgName}/core PKCE runtime verification failed.\`);
}
console.log(\`✅ Fixture 2 imports passed across all \${importTargets.length} subpaths (incl. packed @abeta.dev/auth/core PKCE runtime check).\`);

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
  \`\${uiPkgName}/app-splash-screen\`,
  \`\${uiPkgName}/error-boundary\`,
  \`\${uiPkgName}/error-state\`,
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
  \`\${uiPkgName}/range-slider\`,
  \`\${uiPkgName}/data-sheet\`,
  \`\${uiPkgName}/info-tip\`,
  \`\${uiPkgName}/chip\`,
  \`\${uiPkgName}/native-select\`,
  \`\${uiPkgName}/countdown-undo-toast\`,
  \`\${uiPkgName}/mobile-bottom-nav\`,
  \`\${uiPkgName}/skeleton\`,
  \`\${uiPkgName}/label\`,
  \`\${uiPkgName}/textarea\`,
  \`\${uiPkgName}/country-picker\`,
  \`\${uiPkgName}/percentage-split-editor\`,
  \`\${uiPkgName}/async-combobox\`,
  \`\${uiPkgName}/delta-pill\`,
  \`\${uiPkgName}/sparkline\`,
  \`\${uiPkgName}/device-frame\`,
  \`\${uiPkgName}/markdown-inline\`,
  \`\${uiPkgName}/link-preview-card\`,
  \`\${uiPkgName}/composer-command-menu\`,
  \`\${uiPkgName}/section-anchor-bar\`,
  \`\${uiPkgName}/accordion\`,
  \`\${uiPkgName}/aspect-ratio\`,
  \`\${uiPkgName}/avatar\`,
  \`\${uiPkgName}/breadcrumb\`,
  \`\${uiPkgName}/button-group\`,
  \`\${uiPkgName}/checkbox\`,
  \`\${uiPkgName}/collapsible\`,
  \`\${uiPkgName}/item\`,
  \`\${uiPkgName}/progress\`,
  \`\${uiPkgName}/radio-group\`,
  \`\${uiPkgName}/separator\`,
  \`\${uiPkgName}/toggle\`,
  \`\${uiPkgName}/toggle-group\`,
  \`\${uiPkgName}/pdf-canvas\`,
  \`\${uiPkgName}/hooks/use-toast\`,
  \`\${indiaPkgName}/react\`,
  \`\${indiaPkgName}/upi-qr\`,
  talentPkgName,
  authPkgName,
  \`\${authPkgName}/react\`,
  \`\${authPkgName}/impersonation-banner\`,
  \`\${authPkgName}/core/use-click-backpressure\`,
  \`\${analyticsPkgName}/react\`,
  \`\${pushPkgName}/react\`,
  rootPkgName,
  \`\${rootPkgName}/auth\`,
];

const universalEntrypoints = [
  corePkgName,
  \`\${corePkgName}/utils\`,
  \`\${corePkgName}/media\`,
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

  // 4. Verify cross-entry TypeScript compatibility on packed tarballs:
  //    - real `pdfjs-dist` -> `PdfCanvasViewer` with zero casts
  //    - `@abeta.dev/push` PushClient -> `@abeta.dev/push/react` PushProvider
  //    - `@abeta.dev/auth/core` AuthClient -> `@abeta.dev/auth/react` AuthClientProvider + ImpersonationBanner
  writeFileSync(
    join(fullFixture, 'tsconfig.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          jsx: 'react-jsx',
          strict: true,
          exactOptionalPropertyTypes: true,
          verbatimModuleSyntax: true,
          erasableSyntaxOnly: true,
          skipLibCheck: false,
          noEmit: true,
        },
        include: ['verify-types.tsx'],
      },
      null,
      2
    )}\n`
  );

  writeFileSync(
    join(fullFixture, 'verify-types.tsx'),
    `import * as pdfjsLib from 'pdfjs-dist';
import { isValidEmail, validatePassword, type ValidationResult, type ValidationLanguage } from '@abeta.dev/core/utils';
import {
  compressImageBlob,
  computeTargetDimensions,
  createImageCompressWorkerHandler,
  decodeThumbHashBase64,
  encodeThumbHashBase64,
  readJpegExifOrientation,
  rgbaToThumbHash,
  shouldFallbackWebpToPng,
  thumbHashToApproximateAspectRatio,
  thumbHashToAverageRgba,
  thumbHashToDataUrl,
  thumbHashToRgba,
  type CompressImageOptions,
  type CompressedImageResult,
} from '@abeta.dev/core/media';
import { ErrorState, type ErrorStateProps } from '@abeta.dev/ui/error-boundary';
import { ErrorState as LeafErrorState, type ErrorStateProps as LeafErrorStateProps } from '@abeta.dev/ui/error-state';
import { SkeletonList } from '@abeta.dev/ui/skeleton';
import { PdfCanvasViewer } from '@abeta.dev/ui/pdf-canvas';
import { PushClient, MockPushAdapter, createBffPushTransport } from '@abeta.dev/push';
import { PushProvider, usePushClient } from '@abeta.dev/push/react';
import { AuthClient, AuthRefreshError, createAuthenticatedFetch, generateCodeChallenge, generateCodeVerifier, generateOAuthState, isValidRedirectUrl, type AuthClientAdapter, type CsrfProvider } from '@abeta.dev/auth/core';
import { AuthClientProvider, ImpersonationBanner, useAuthClient } from '@abeta.dev/auth/react';
import { ImpersonationBanner as LeafImpersonationBanner } from '@abeta.dev/auth/impersonation-banner';

declare const authAdapter: AuthClientAdapter;
declare const csrf: CsrfProvider;

const lang: ValidationLanguage = 'en';
const passCheck: ValidationResult = validatePassword('Pass1234', { language: lang });
const emailOk: boolean = isValidEmail('user@example.com');
const mediaOpts: CompressImageOptions = { maxDimension: 1280, quality: 0.8 };
const mediaOrient: number = readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
const mediaFallback: boolean = shouldFallbackWebpToPng('image/webp', 'Safari/605.1.15');
const mediaDims = computeTargetDimensions(1600, 1200, 800);
const thumbBytes = rgbaToThumbHash(4, 4, new Uint8Array(64));
const thumbUrl = thumbHashToDataUrl(decodeThumbHashBase64(encodeThumbHashBase64(thumbBytes)));
const thumbAvg = thumbHashToAverageRgba(thumbBytes);
const thumbRatio = thumbHashToApproximateAspectRatio(thumbBytes);
const thumbRgba = thumbHashToRgba(thumbBytes);
const workerHandler = createImageCompressWorkerHandler({ defaultOptions: mediaOpts });
const compressRef: (file: Blob, opts?: CompressImageOptions) => Promise<CompressedImageResult> = compressImageBlob;
const refreshErr = new AuthRefreshError('expired');
const errProps: ErrorStateProps = { title: 'Oops', description: 'Retry' };
const leafErrProps: LeafErrorStateProps = { title: 'Leaf Oops', description: 'Retry' };
void passCheck;
void emailOk;
void mediaOrient;
void mediaFallback;
void mediaDims;
void thumbUrl;
void thumbAvg;
void thumbRatio;
void thumbRgba;
void workerHandler;
void compressRef;
void refreshErr;

const pushClient = new PushClient({
  adapter: new MockPushAdapter(),
  transport: createBffPushTransport({ baseUrl: 'https://api.example.test' }),
});
const authClient = new AuthClient({ adapter: authAdapter, csrf });
const oauthState: string = generateOAuthState();
const pkceVerifier: string = generateCodeVerifier();
const pkceChallenge: Promise<string> = generateCodeChallenge(pkceVerifier);
const redirectSafe: boolean = isValidRedirectUrl('/dashboard');
void oauthState;
void pkceChallenge;
void redirectSafe;

function Inner() {
  const push = usePushClient();
  const auth = useAuthClient();
  const authedFetch = createAuthenticatedFetch(auth, 'https://api.example.test');
  void push.getSnapshot();
  void authedFetch;
  return (
    <>
      <ImpersonationBanner claim={{ actorId: 'ops_1', subjectId: 'user_1', mode: 'read_only' }} />
      <LeafImpersonationBanner claim={{ actorId: 'ops_1', subjectId: 'user_1', mode: 'read_only' }} showActor={false} />
      <PdfCanvasViewer file="/invoice.pdf" pdfjsLib={pdfjsLib} workerSrc="/pdf.worker.mjs" />
      <ErrorState {...errProps} />
      <LeafErrorState {...leafErrProps} />
      <SkeletonList count={2} />
    </>
  );
}

export function CrossEntryConsumer() {
  return (
    <AuthClientProvider client={authClient}>
      <PushProvider client={pushClient}>
        <Inner />
      </PushProvider>
    </AuthClientProvider>
  );
}
`
  );
  run(tscBin, ['-p', 'tsconfig.json'], fullFixture);
  console.log('✅ Fixture 2 cross-entry TypeScript passed (pdfjs-dist -> PdfCanvasViewer, PushClient -> PushProvider, AuthClient -> AuthClientProvider + ImpersonationBanner).');

  // ── Fixture 3: Zero-Radix / Zero-Optional-Peers Vite Build + SSR + tsc --skipLibCheck false ──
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
        devDependencies: {
          '@types/react': '^19.0.0',
          '@types/react-dom': '^19.0.0',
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

  // Verify ZERO optional peers, ZERO @radix-ui/*, and ZERO @base-ui/* packages exist in Fixture 3 node_modules
  const optionalPeers = [
    '@radix-ui',
    '@base-ui',
    '@tanstack/react-table',
    'canvas-confetti',
    'cmdk',
    'date-fns',
    'embla-carousel-react',
    'input-otp',
    'next-themes',
    'qrcode',
    'react-day-picker',
    'react-hook-form',
    'react-pdf',
    'react-resizable-panels',
    'pdfjs-dist',
    'recharts',
    'sonner',
    'vaul',
  ];
  for (const peer of optionalPeers) {
    if (existsSync(join(zeroPeerViteFixture, 'node_modules', peer))) {
      throw new Error(`Fixture 3 invariant violated: optional peer "${peer}" should NOT be installed.`);
    }
  }

  // Strict TypeScript check with --skipLibCheck false covering ALL 59 zero-dependency subpaths incl. native primitives + Toast, error-state, range-slider, data/input leaves, content/layout leaves, hooks/use-toast, pdf-canvas & feedback leaves
  writeFileSync(
    join(zeroPeerViteFixture, 'tsconfig.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          jsx: 'react-jsx',
          strict: true,
          exactOptionalPropertyTypes: true,
          skipLibCheck: false,
          noEmit: true,
          types: [],
        },
        include: ['src/typecheck.tsx'],
      },
      null,
      2
    )}\n`
  );

  writeFileSync(
    join(zeroPeerViteFixture, 'src', 'typecheck.tsx'),
    `import { cn } from '@abeta.dev/core';
import { useLocalStorage } from '@abeta.dev/core/hooks';
import { safeHttpUrl } from '@abeta.dev/ui/utils';
import { useDebounce } from '@abeta.dev/ui/hooks';
import { useToast, toast } from '@abeta.dev/ui/hooks/use-toast';
import { Card, CardContent } from '@abeta.dev/ui/card';
import { Badge } from '@abeta.dev/ui/badge';
import { Input } from '@abeta.dev/ui/input';
import { Table, TableBody, TableRow, TableCell } from '@abeta.dev/ui/table';
import { DataTable } from '@abeta.dev/ui/data-table';
import { ResponsiveDialog } from '@abeta.dev/ui/responsive-dialog';
import { AccessibleTabBar } from '@abeta.dev/ui/accessible-tab-bar';
import { AppSplashScreen } from '@abeta.dev/ui/app-splash-screen';
import { EmptyState } from '@abeta.dev/ui/empty-state';
import { ErrorBoundary, ErrorState, PanelErrorBoundary } from '@abeta.dev/ui/error-boundary';
import { ErrorState as LeafErrorState } from '@abeta.dev/ui/error-state';
import { InstallPwaBanner } from '@abeta.dev/ui/install-pwa-banner';
import { NetworkStatusBanner, NetworkRetryState } from '@abeta.dev/ui/network-status-banner';
import { RagBadge } from '@abeta.dev/ui/rag-badge';
import { ExpiryAlertStrip } from '@abeta.dev/ui/expiry-alert-strip';
import { RangeInputs } from '@abeta.dev/ui/range-inputs';
import { RangeSlider } from '@abeta.dev/ui/range-slider';
import { InfoTip } from '@abeta.dev/ui/info-tip';
import { Chip, ChipGroup } from '@abeta.dev/ui/chip';
import { NativeSelect } from '@abeta.dev/ui/native-select';
import { CountdownUndoToast } from '@abeta.dev/ui/countdown-undo-toast';
import { PdfCanvasViewer } from '@abeta.dev/ui/pdf-canvas';
import { MobileBottomNav } from '@abeta.dev/ui/mobile-bottom-nav';
import { Skeleton, SkeletonList } from '@abeta.dev/ui/skeleton';
import { Textarea } from '@abeta.dev/ui/textarea';
import { CountryPicker } from '@abeta.dev/ui/country-picker';
import { PercentageSplitEditor } from '@abeta.dev/ui/percentage-split-editor';
import { AsyncCombobox } from '@abeta.dev/ui/async-combobox';
import { DeltaPill } from '@abeta.dev/ui/delta-pill';
import { Sparkline } from '@abeta.dev/ui/sparkline';
import { DeviceFrame } from '@abeta.dev/ui/device-frame';
import { MarkdownInline } from '@abeta.dev/ui/markdown-inline';
import { LinkPreviewCard } from '@abeta.dev/ui/link-preview-card';
import { ComposerCommandMenu } from '@abeta.dev/ui/composer-command-menu';
import { SectionAnchorBar } from '@abeta.dev/ui/section-anchor-bar';
import { Button } from '@abeta.dev/ui/button';
import { CopyButton } from '@abeta.dev/ui/copy-button';
import { Field, FieldLabel } from '@abeta.dev/ui/field';
import { InputGroup, InputGroupInput } from '@abeta.dev/ui/input-group';
import { Label } from '@abeta.dev/ui/label';
import { Switch } from '@abeta.dev/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@abeta.dev/ui/tabs';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@abeta.dev/ui/accordion';
import { AspectRatio } from '@abeta.dev/ui/aspect-ratio';
import { Avatar, AvatarFallback } from '@abeta.dev/ui/avatar';
import { Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbLink } from '@abeta.dev/ui/breadcrumb';
import { ButtonGroup } from '@abeta.dev/ui/button-group';
import { Checkbox } from '@abeta.dev/ui/checkbox';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@abeta.dev/ui/collapsible';
import { Item, ItemTitle } from '@abeta.dev/ui/item';
import { Progress } from '@abeta.dev/ui/progress';
import { RadioGroup, RadioGroupItem } from '@abeta.dev/ui/radio-group';
import { Separator } from '@abeta.dev/ui/separator';
import { ToastProvider, ToastViewport, Toast, ToastTitle, ToastDescription, ToastAction, ToastClose } from '@abeta.dev/ui/toast';
import { Toggle } from '@abeta.dev/ui/toggle';
import { ToggleGroup, ToggleGroupItem } from '@abeta.dev/ui/toggle-group';

const DummyNavIcon = ({ className }: { className?: string }) => <span className={className} />;

export function TypecheckedZeroRadixApp() {
  const [val] = useLocalStorage('k', 'v');
  const d = useDebounce(val, 25);
  const { toasts, dismiss } = useToast();
  const safe = safeHttpUrl('https://example.com') ?? '#';

  const trigger = () => {
    const handle = toast({ title: 'Saved', variant: 'success', duration: 2000 });
    dismiss(handle.id);
  };

  return (
    <main className={cn('p-4')} data-toasts={toasts.length} data-link={safe} onClick={trigger}>
      <Card>
        <CardContent>
          <Badge>{d}</Badge>
          <Input aria-label="Search" defaultValue="" />
        </CardContent>
      </Card>
      <RagBadge status="verified" label="Healthy" />
      <AccessibleTabBar
        tabs={[{ value: 'a', label: 'A' }]}
        value="a"
        onValueChange={() => {}}
        ariaLabel="Tabs"
      />
      <RangeInputs min={100} max={500} scale={100} onChange={() => {}} legend="Budget" />
      <RangeSlider label="Budget tier" stops={[0, 1000, 5000, 10000]} value={[1000, 5000]} minGap={1000} summary={(low, high) => String(low) + '-' + String(high)} onChange={() => {}} />
      <InfoTip content="Info" />
      <ChipGroup legend="Tags">
        <Chip selected onSelectedChange={() => {}}>Active</Chip>
      </ChipGroup>
      <NativeSelect label="Region" options={[{ value: 'in', label: 'India' }]} />
      <CountdownUndoToast open message="Archived" onUndo={() => {}} />
      <ResponsiveDialog open={false} onOpenChange={() => {}} title="Dialog">Body</ResponsiveDialog>
      <ExpiryAlertStrip title="Alerts" now={new Date('2026-06-01T00:00:00Z')} items={[]} />
      <Table><TableBody><TableRow><TableCell>Cell</TableCell></TableRow></TableBody></Table>
      <DataTable columns={[{ key: 'id', header: 'ID' }]} data={[{ id: '1' }]} />
      <PdfCanvasViewer file="/invoice.pdf" />
      <Skeleton className="h-4 w-24" />
      <SkeletonList count={2} />
      <Textarea aria-label="Notes" defaultValue="" />
      <CountryPicker label="Country" defaultValue="IN" />
      <PercentageSplitEditor
        legend="Split"
        options={[{ value: 'us', label: 'United States' }]}
        defaultRows={[{ key: 'us', percentage: 100 }]}
      />
      <AsyncCombobox label="Search" onSearch={async () => []} />
      <DeltaPill value={12.4} />
      <Sparkline data={[4, 8, 6, 12]} showLastDot />
      <MobileBottomNav
        items={[{ id: 'home', label: 'Home', icon: DummyNavIcon }]}
        activeId="home"
        onChange={() => {}}
      />
      <AppSplashScreen title="Workspace" message="Loading..." />
      <EmptyState title="Empty" headingAs="h1" actionLabel="Create" onAction={() => {}} />
      <ErrorBoundary>
        <PanelErrorBoundary panelName="Stats">
          <ErrorState title="Failed" actionLabel="Retry" onAction={() => {}} />
          <LeafErrorState title="Leaf Failed" actionLabel="Retry" onAction={() => {}} />
        </PanelErrorBoundary>
      </ErrorBoundary>
      <InstallPwaBanner appName="Portal" storage="local" snoozeTtlMs={259200000} variant="compact" />
      <NetworkStatusBanner connectionQuality="slow" dismissible />
      <NetworkRetryState onRetry={() => {}} />
      <DeviceFrame title="Preview">
        <MarkdownInline content="**Ready** [docs](https://example.com)" />
      </DeviceFrame>
      <LinkPreviewCard url="https://example.com" title="Example" />
      <ComposerCommandMenu items={[{ id: 'a', label: 'Action' }]} onSelect={() => {}} />
      <SectionAnchorBar items={[{ id: 'intro', label: 'Intro' }]} activeId="intro" onSelect={() => {}} />
      <Button asChild><a href="#ok">Native Slot Link</a></Button>
      <CopyButton value="copy-me" />
      <Field><FieldLabel htmlFor="f">Label</FieldLabel></Field>
      <InputGroup><InputGroupInput aria-label="Grouped" /></InputGroup>
      <Label htmlFor="sw">Toggle</Label>
      <Switch id="sw" defaultChecked />
      <Checkbox aria-label="Accept" defaultChecked="indeterminate" />
      <RadioGroup defaultValue="a" aria-label="Choice"><RadioGroupItem value="a" aria-label="A" /></RadioGroup>
      <Toggle aria-label="Bold" defaultPressed>B</Toggle>
      <ToggleGroup type="single" defaultValue="l"><ToggleGroupItem value="l">L</ToggleGroupItem></ToggleGroup>
      <Tabs defaultValue="t1"><TabsList><TabsTrigger value="t1">T1</TabsTrigger></TabsList><TabsContent value="t1">P1</TabsContent></Tabs>
      <Accordion type="single" collapsible><AccordionItem value="i1"><AccordionTrigger>Q1</AccordionTrigger><AccordionContent>A1</AccordionContent></AccordionItem></Accordion>
      <Collapsible><CollapsibleTrigger>More</CollapsibleTrigger><CollapsibleContent>Body</CollapsibleContent></Collapsible>
      <AspectRatio ratio={16 / 9}><div>16:9</div></AspectRatio>
      <Avatar><AvatarFallback>AB</AvatarFallback></Avatar>
      <Progress value={50} aria-label="Loading" />
      <Separator />
      <Breadcrumb><BreadcrumbList><BreadcrumbItem><BreadcrumbLink href="/">Home</BreadcrumbLink></BreadcrumbItem></BreadcrumbList></Breadcrumb>
      <ButtonGroup><Button>One</Button></ButtonGroup>
      <Item><ItemTitle>Row</ItemTitle></Item>
      <ToastProvider>
        <Toast open={false}><ToastTitle>Saved</ToastTitle><ToastDescription>Done</ToastDescription><ToastAction altText="Undo">Undo</ToastAction><ToastClose /></Toast>
        <ToastViewport />
      </ToastProvider>
    </main>
  );
}
`
  );

  run(tscBin, ['-p', 'tsconfig.json', '--noEmit', '--skipLibCheck', 'false'], zeroPeerViteFixture);
  console.log('✅ Fixture 3 TypeScript passed: tsc --noEmit --skipLibCheck false succeeded across all 59 zero-dependency leaves (zero @radix-ui/* and zero @base-ui/* installed, incl. native Button/Switch/Checkbox/Tabs/Accordion/Label/Avatar/Progress/Separator/RadioGroup/Toggle/ToggleGroup/Collapsible/AspectRatio/Breadcrumb/ButtonGroup/Item/Field/InputGroup/CopyButton/Toast, @abeta.dev/ui/pdf-canvas & feedback leaves).');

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
import { safeHttpUrl } from '@abeta.dev/ui/utils';
import { useDebounce } from '@abeta.dev/ui/hooks';
import { useToast } from '@abeta.dev/ui/hooks/use-toast';
import { Card, CardContent } from '@abeta.dev/ui/card';
import { Badge } from '@abeta.dev/ui/badge';
import { Input } from '@abeta.dev/ui/input';
import { Table, TableBody, TableRow, TableCell } from '@abeta.dev/ui/table';
import { DataTable } from '@abeta.dev/ui/data-table';
import { ResponsiveDialog } from '@abeta.dev/ui/responsive-dialog';
import { AccessibleTabBar } from '@abeta.dev/ui/accessible-tab-bar';
import { AppSplashScreen } from '@abeta.dev/ui/app-splash-screen';
import { EmptyState } from '@abeta.dev/ui/empty-state';
import { ErrorBoundary, ErrorState } from '@abeta.dev/ui/error-boundary';
import { ErrorState as LeafErrorState } from '@abeta.dev/ui/error-state';
import { InstallPwaBanner } from '@abeta.dev/ui/install-pwa-banner';
import { NetworkStatusBanner, NetworkRetryState } from '@abeta.dev/ui/network-status-banner';
import { RagBadge } from '@abeta.dev/ui/rag-badge';
import { ExpiryAlertStrip } from '@abeta.dev/ui/expiry-alert-strip';
import { RangeInputs } from '@abeta.dev/ui/range-inputs';
import { RangeSlider } from '@abeta.dev/ui/range-slider';
import { InfoTip } from '@abeta.dev/ui/info-tip';
import { Chip, ChipGroup } from '@abeta.dev/ui/chip';
import { NativeSelect } from '@abeta.dev/ui/native-select';
import { CountdownUndoToast } from '@abeta.dev/ui/countdown-undo-toast';
import { PdfCanvasViewer } from '@abeta.dev/ui/pdf-canvas';
import { MobileBottomNav } from '@abeta.dev/ui/mobile-bottom-nav';
import { Skeleton, SkeletonList } from '@abeta.dev/ui/skeleton';
import { Textarea } from '@abeta.dev/ui/textarea';
import { CountryPicker } from '@abeta.dev/ui/country-picker';
import { PercentageSplitEditor } from '@abeta.dev/ui/percentage-split-editor';
import { AsyncCombobox } from '@abeta.dev/ui/async-combobox';
import { DeltaPill } from '@abeta.dev/ui/delta-pill';
import { Sparkline } from '@abeta.dev/ui/sparkline';
import { DeviceFrame } from '@abeta.dev/ui/device-frame';
import { MarkdownInline } from '@abeta.dev/ui/markdown-inline';
import { LinkPreviewCard } from '@abeta.dev/ui/link-preview-card';
import { ComposerCommandMenu } from '@abeta.dev/ui/composer-command-menu';
import { SectionAnchorBar } from '@abeta.dev/ui/section-anchor-bar';
import { Button } from '@abeta.dev/ui/button';
import { CopyButton } from '@abeta.dev/ui/copy-button';
import { Field, FieldLabel } from '@abeta.dev/ui/field';
import { InputGroup, InputGroupInput } from '@abeta.dev/ui/input-group';
import { Label } from '@abeta.dev/ui/label';
import { Switch } from '@abeta.dev/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@abeta.dev/ui/tabs';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@abeta.dev/ui/accordion';
import { AspectRatio } from '@abeta.dev/ui/aspect-ratio';
import { Avatar, AvatarFallback } from '@abeta.dev/ui/avatar';
import { Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbLink } from '@abeta.dev/ui/breadcrumb';
import { ButtonGroup } from '@abeta.dev/ui/button-group';
import { Checkbox } from '@abeta.dev/ui/checkbox';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@abeta.dev/ui/collapsible';
import { Item, ItemTitle } from '@abeta.dev/ui/item';
import { Progress } from '@abeta.dev/ui/progress';
import { RadioGroup, RadioGroupItem } from '@abeta.dev/ui/radio-group';
import { Separator } from '@abeta.dev/ui/separator';
import { ToastProvider, ToastViewport, Toast, ToastTitle, ToastDescription, ToastClose } from '@abeta.dev/ui/toast';
import { Toggle } from '@abeta.dev/ui/toggle';
import { ToggleGroup, ToggleGroupItem } from '@abeta.dev/ui/toggle-group';

const DummyNavIcon = ({ className }) => React.createElement('span', { className });

export function ZeroPeerApp() {
  const [val] = useLocalStorage('zero-peer-key', 'ready');
  const debounced = useDebounce(val, 50);
  const { toasts } = useToast();
  const platform = usePlatform();
  const pwa = usePWAInstall();
  const queue = useOfflineQueue();
  const link = safeHttpUrl('https://example.com') ?? '#';

  return React.createElement(
    'main',
    { className: cn('p-4', 'space-y-4'), 'data-platform': platform.platformName, 'data-online': String(queue.isOnline), 'data-pwa': String(pwa.canInstall), 'data-link': link, 'data-toasts': String(toasts.length) },
    React.createElement(
      Card,
      null,
      React.createElement(
        CardContent,
        null,
        React.createElement('span', null, 'Zero-Radix Ready ', debounced),
        React.createElement(Badge, null, 'OK'),
        React.createElement(Input, { 'aria-label': 'Search', defaultValue: '' })
      )
    ),
    React.createElement(RagBadge, { status: 'verified', label: 'Healthy' }),
    React.createElement(AccessibleTabBar, {
      tabs: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
      value: 'a',
      onValueChange: () => {},
      ariaLabel: 'Zero peer tabs',
    }),
    React.createElement(RangeInputs, { min: 100, max: 500, scale: 100, onChange: () => {}, legend: 'Budget' }),
    React.createElement(RangeSlider, { label: 'Budget tier', stops: [0, 1000, 5000, 10000], value: [1000, 5000], onChange: () => {} }),
    React.createElement(InfoTip, { content: 'Helpful info' }),
    React.createElement(ChipGroup, { legend: 'Tags' }, React.createElement(Chip, { selected: true, onSelectedChange: () => {} }, 'Active')),
    React.createElement(NativeSelect, { label: 'Region', options: [{ value: 'in', label: 'India' }] }),
    React.createElement(CountdownUndoToast, { open: true, message: 'Archived', onUndo: () => {} }),
    React.createElement(ResponsiveDialog, { open: false, onOpenChange: () => {}, title: 'Modal' }, 'Body'),
    React.createElement(ExpiryAlertStrip, { title: 'Alerts', now: new Date('2026-06-01T00:00:00Z'), items: [] }),
    React.createElement(Table, null, React.createElement(TableBody, null, React.createElement(TableRow, null, React.createElement(TableCell, null, 'Cell')))),
    React.createElement(DataTable, { columns: [{ key: 'id', header: 'ID' }], data: [{ id: '1' }] }),
    React.createElement(PdfCanvasViewer, { file: '/invoice.pdf' }),
    React.createElement(Skeleton, { className: 'h-4 w-24' }),
    React.createElement(Textarea, { 'aria-label': 'Notes', defaultValue: '' }),
    React.createElement(CountryPicker, { label: 'Country', defaultValue: 'IN' }),
    React.createElement(PercentageSplitEditor, {
      legend: 'Split',
      options: [{ value: 'us', label: 'United States' }],
      defaultRows: [{ key: 'us', percentage: 100 }],
    }),
    React.createElement(AsyncCombobox, { label: 'Async Search', onSearch: async () => [] }),
    React.createElement(DeltaPill, { value: 12.4 }),
    React.createElement(Sparkline, { data: [4, 8, 6, 12], showLastDot: true }),
    React.createElement(MobileBottomNav, {
      items: [{ id: 'home', label: 'Home', icon: DummyNavIcon }],
      activeId: 'home',
      onChange: () => {},
    }),
    React.createElement(AppSplashScreen, { title: 'Workspace', message: 'Loading...' }),
    React.createElement(EmptyState, { title: 'Empty', headingAs: 'h2', actionLabel: 'Add', onAction: () => {} }),
    React.createElement(ErrorBoundary, null, React.createElement(ErrorState, { title: 'Err', actionLabel: 'Retry', onAction: () => {} }), React.createElement(LeafErrorState, { title: 'Leaf Err', actionLabel: 'Retry', onAction: () => {} })),
    React.createElement(InstallPwaBanner, { appName: 'Portal', storage: 'local', snoozeTtlMs: 259200000 }),
    React.createElement(NetworkStatusBanner, { connectionQuality: 'slow', dismissible: true }),
    React.createElement(NetworkRetryState, { onRetry: () => {} }),
    React.createElement(DeviceFrame, { title: 'Preview' }, React.createElement(MarkdownInline, { content: '**Hello**' })),
    React.createElement(LinkPreviewCard, { url: 'https://example.com', title: 'Example' }),
    React.createElement(ComposerCommandMenu, { items: [{ id: 'a', label: 'Action' }], onSelect: () => {} }),
    React.createElement(SectionAnchorBar, { items: [{ id: 'intro', label: 'Intro' }], activeId: 'intro', onSelect: () => {} }),
    React.createElement(Button, null, 'Native Button'),
    React.createElement(CopyButton, { value: 'hello' }),
    React.createElement(Field, null, React.createElement(FieldLabel, { htmlFor: 'zr-in' }, 'Field')),
    React.createElement(InputGroup, null, React.createElement(InputGroupInput, { id: 'zr-in', 'aria-label': 'Input' })),
    React.createElement(Label, { htmlFor: 'zr-sw' }, 'Switch'),
    React.createElement(Switch, { id: 'zr-sw', defaultChecked: true }),
    React.createElement(Checkbox, { 'aria-label': 'Check', defaultChecked: true }),
    React.createElement(RadioGroup, { defaultValue: 'a', 'aria-label': 'Radio' }, React.createElement(RadioGroupItem, { value: 'a', 'aria-label': 'A' })),
    React.createElement(Toggle, { 'aria-label': 'Toggle', defaultPressed: true }, 'T'),
    React.createElement(ToggleGroup, { type: 'single', defaultValue: 'a' }, React.createElement(ToggleGroupItem, { value: 'a' }, 'A')),
    React.createElement(Tabs, { defaultValue: 't1' }, React.createElement(TabsList, null, React.createElement(TabsTrigger, { value: 't1' }, 'Tab 1')), React.createElement(TabsContent, { value: 't1' }, 'Panel 1')),
    React.createElement(Accordion, { type: 'single', collapsible: true }, React.createElement(AccordionItem, { value: 'a1' }, React.createElement(AccordionTrigger, null, 'Q1'), React.createElement(AccordionContent, null, 'A1'))),
    React.createElement(Collapsible, null, React.createElement(CollapsibleTrigger, null, 'Expand'), React.createElement(CollapsibleContent, null, 'Inner')),
    React.createElement(AspectRatio, { ratio: 16 / 9 }, React.createElement('div', null, 'Ratio')),
    React.createElement(Avatar, null, React.createElement(AvatarFallback, null, 'AB')),
    React.createElement(Progress, { value: 60, 'aria-label': 'Progress' }),
    React.createElement(Separator, null),
    React.createElement(Breadcrumb, null, React.createElement(BreadcrumbList, null, React.createElement(BreadcrumbItem, null, React.createElement(BreadcrumbLink, { href: '/' }, 'Home')))),
    React.createElement(ButtonGroup, null, React.createElement(Button, null, 'Group')),
    React.createElement(Item, null, React.createElement(ItemTitle, null, 'Row')),
    React.createElement(
      ToastProvider,
      null,
      React.createElement(
        Toast,
        { open: false },
        React.createElement(ToastTitle, null, 'Saved'),
        React.createElement(ToastDescription, null, 'OK'),
        React.createElement(ToastClose, null)
      ),
      React.createElement(ToastViewport, null)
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
if (!html.includes('Zero-Radix Ready') || !html.includes('data-platform="desktop"') || !html.includes('data-online="true"') || !html.includes('data-toasts="0"') || !html.includes('PDF document viewer')) {
  throw new Error(\`Unexpected Vite SSR output: \${html.slice(0, 300)}\`);
}
console.log('✅ Fixture 3 passed: zero-Radix / zero-optional-peers tsc (--skipLibCheck false) + vite build + vite build --ssr + SSR renderToString verified.');
`
  );
  run('node', ['verify-ssr.mjs'], zeroPeerViteFixture);

  // Verify real Tailwind CSS v4 per-leaf @source isolation against the installed packed @abeta.dev/ui tarball
  const twEntryCss = join(root, 'node_modules', 'tailwindcss', 'index.css').replace(/\\/g, '/');
  const packedTokensCss = join(zeroPeerViteFixture, 'node_modules', '@abeta.dev', 'ui', 'dist', 'tokens-base.css').replace(/\\/g, '/');
  const packedUiDistDir = join(zeroPeerViteFixture, 'node_modules', '@abeta.dev', 'ui', 'dist').replace(/\\/g, '/');
  const compilePackedTw = (label, sourceDirs) => {
    const inCss = join(zeroPeerViteFixture, `tw-${label}.in.css`);
    const outCss = join(zeroPeerViteFixture, `tw-${label}.out.css`);
    const lines = [
      `@import "${twEntryCss}" source(none);`,
      `@import "${packedTokensCss}";`,
      ...sourceDirs.map((dir) => `@source "${dir}";`),
    ];
    writeFileSync(inCss, `${lines.join('\n')}\n`, 'utf8');
    run(tailwindBin, ['-i', inCss, '-o', outCss, '--minify'], zeroPeerViteFixture);
    return readFileSync(outCss, 'utf8');
  };
  const twBaseline = compilePackedTw('baseline', []);
  const twPdfLeaf = compilePackedTw('pdf-canvas', [`${packedUiDistDir}/leaves/pdf-canvas`]);
  const twErrorLeaf = compilePackedTw('error-state', [`${packedUiDistDir}/leaves/error-state`]);
  const twWholeDist = compilePackedTw('whole', [packedUiDistDir]);
  if (
    !twPdfLeaf.includes('max-h-\\[70vh\\]') ||
    !twPdfLeaf.includes('animate-spin') ||
    !twPdfLeaf.includes('bg-muted\\/20') ||
    twPdfLeaf.includes('sidebar-width')
  ) {
    throw new Error('Fixture 3 packed Tailwind v4 @source for dist/leaves/pdf-canvas failed utility emission or leaked sidebar-width.');
  }
  if (
    !twErrorLeaf.includes('rounded-2xl') ||
    !twErrorLeaf.includes('max-w-md') ||
    twErrorLeaf.includes('sidebar-width')
  ) {
    throw new Error('Fixture 3 packed Tailwind v4 @source for dist/leaves/error-state failed utility emission or leaked sidebar-width.');
  }
  if (!twWholeDist.includes('sidebar-width')) {
    throw new Error('Fixture 3 packed Tailwind v4 whole-dist baseline did not contain sidebar-width.');
  }
  const packedPdfDelta = twPdfLeaf.length - twBaseline.length;
  const packedWholeDelta = twWholeDist.length - twBaseline.length;
  if (packedPdfDelta <= 1024 || packedPdfDelta >= 20 * 1024 || packedWholeDelta <= packedPdfDelta * 5) {
    throw new Error(
      `Fixture 3 packed Tailwind v4 @source delta out of bounds: pdfDelta=${packedPdfDelta}B, wholeDelta=${packedWholeDelta}B`
    );
  }
  console.log(
    `✅ Fixture 3 Tailwind v4 packed tarball @source verified: pdf-canvas delta=+${(packedPdfDelta / 1024).toFixed(2)} KB vs whole-dist=+${(packedWholeDelta / 1024).toFixed(2)} KB (0 sidebar-width leaks).`
  );

  // ── Fixture 4: @abeta.dev/india/react WITHOUT qrcode installed (Node ESM + Vite SSR + esbuild) ──
  mkdirSync(join(indiaNoQrFixture, 'src'), { recursive: true });
  writeFileSync(
    join(indiaNoQrFixture, 'package.json'),
    `${JSON.stringify(
      {
        name: 'packed-india-react-no-qrcode-consumer',
        private: true,
        type: 'module',
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          'lucide-react': '^0.577.0',
          [corePackage.name]: `file:${coreTarball}`,
          [uiPackage.name]: `file:${uiTarball}`,
          [indiaPackage.name]: `file:${indiaTarball}`,
        },
        overrides: {
          [corePackage.name]: `file:${coreTarball}`,
          [uiPackage.name]: `file:${uiTarball}`,
          [indiaPackage.name]: `file:${indiaTarball}`,
        },
      },
      null,
      2
    )}\n`
  );

  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], indiaNoQrFixture);

  for (const forbidden of ['qrcode', '@radix-ui', '@base-ui']) {
    if (existsSync(join(indiaNoQrFixture, 'node_modules', forbidden))) {
      throw new Error(`Fixture 4 invariant violated: "${forbidden}" must NOT be installed.`);
    }
  }

  writeFileSync(
    join(indiaNoQrFixture, 'src', 'entry.mjs'),
    `import React from 'react';
import { renderToString } from 'react-dom/server';
import { AmountSummaryCardIndia, LanguageToggle, BilingualTooltip } from '@abeta.dev/india/react';

export function render() {
  return renderToString(
    React.createElement(
      'section',
      null,
      React.createElement(AmountSummaryCardIndia, {
        baseAmount: 50000,
        gstRate: 18,
        isIntraState: true,
        tdsPercentage: 2,
      }),
      React.createElement(LanguageToggle, null),
      React.createElement(
        BilingualTooltip,
        { englishText: 'GST', hindiText: 'जीएसटी' },
        React.createElement('span', null, 'Tax Info')
      )
    )
  );
}
`
  );

  // 4a. Node ESM direct import + renderToString without qrcode
  writeFileSync(
    join(indiaNoQrFixture, 'verify-esm.mjs'),
    `import { render } from './src/entry.mjs';
const html = render();
if (!html.includes('50,000') || !html.includes('Tax Info')) {
  throw new Error(\`Unexpected Fixture 4 Node ESM SSR HTML: \${html.slice(0, 300)}\`);
}
console.log('✅ Fixture 4a (Node ESM) passed: @abeta.dev/india/react renders cleanly with zero qrcode installed.');
`
  );
  run('node', ['verify-esm.mjs'], indiaNoQrFixture);

  // 4b. Vite SSR build + execution without qrcode
  run(viteBin, ['build', '--ssr', 'src/entry.mjs', '--outDir', 'dist/ssr'], indiaNoQrFixture);
  writeFileSync(
    join(indiaNoQrFixture, 'verify-vite-ssr.mjs'),
    `import { existsSync } from 'node:fs';
const entry = existsSync('./dist/ssr/entry.mjs') ? './dist/ssr/entry.mjs' : './dist/ssr/entry.js';
const { render } = await import(entry);
const html = render();
if (!html.includes('50,000') || !html.includes('Tax Info')) {
  throw new Error(\`Unexpected Fixture 4 Vite SSR HTML: \${html.slice(0, 300)}\`);
}
console.log('✅ Fixture 4b (Vite SSR) passed: @abeta.dev/india/react builds and renders cleanly without qrcode.');
`
  );
  run('node', ['verify-vite-ssr.mjs'], indiaNoQrFixture);

  // 4c. esbuild browser bundle without qrcode
  run(
    esbuildBin,
    [
      'src/entry.mjs',
      '--bundle',
      '--format=esm',
      '--platform=browser',
      '--outfile=dist/esbuild-bundle.mjs',
    ],
    indiaNoQrFixture
  );
  console.log('✅ Fixture 4c (esbuild) passed: @abeta.dev/india/react bundles cleanly with zero qrcode installed.');

  // ── Fixture 5: Standalone @abeta.dev/talent consumer (minimal peers only: @base-ui/react) ──
  mkdirSync(join(talentStandaloneFixture, 'src'), { recursive: true });
  writeFileSync(
    join(talentStandaloneFixture, 'package.json'),
    `${JSON.stringify(
      {
        name: 'packed-talent-standalone-consumer',
        private: true,
        type: 'module',
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          'lucide-react': '^0.577.0',
          '@base-ui/react': talentPackage.peerDependencies['@base-ui/react'],
          [corePackage.name]: `file:${coreTarball}`,
          [uiPackage.name]: `file:${uiTarball}`,
          [talentPackage.name]: `file:${talentTarball}`,
        },
        overrides: {
          [corePackage.name]: `file:${coreTarball}`,
          [uiPackage.name]: `file:${uiTarball}`,
          [talentPackage.name]: `file:${talentTarball}`,
        },
      },
      null,
      2
    )}\n`
  );

  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], talentStandaloneFixture);

  // Assert zero @radix-ui/* packages and none of the remaining optional @abeta.dev/ui peers were installed
  for (const forbidden of [
    '@radix-ui',
    'sonner',
    'input-otp',
    'react-resizable-panels',
    'cmdk',
    'vaul',
    'recharts',
    'qrcode',
  ]) {
    const parts = forbidden.split('/');
    if (existsSync(join(talentStandaloneFixture, 'node_modules', ...parts))) {
      throw new Error(`Fixture 5 invariant violated: optional peer "${forbidden}" should NOT be installed.`);
    }
  }

  writeFileSync(
    join(talentStandaloneFixture, 'index.html'),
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
    join(talentStandaloneFixture, 'src', 'app.mjs'),
    `import React from 'react';
import {
  CheckpointRunner,
  DiagnosticQuiz,
  ProofOfWorkCard,
  ProofOfWorkCertificate,
  PipelineKanban,
  MatchScoreGauge,
  RadarSweep,
  SalaryRangeDisplay,
} from '@abeta.dev/talent';

export function TalentApp() {
  return React.createElement(
    'main',
    null,
    React.createElement(CheckpointRunner, {
      title: 'Standalone Talent Verification',
      checkpoints: [{ id: '1', title: 'Leaf builds work', completed: true }],
    }),
    React.createElement(DiagnosticQuiz, {
      open: false,
      onOpenChange: () => {},
      questions: [{ id: 'q1', title: 'Track?', options: [{ label: 'FE', trackAffinity: 'frontend' }] }],
      onComplete: () => {},
    }),
    React.createElement(ProofOfWorkCard, { item: { title: 'Leaf PR', score: 99, verified: true } }),
    React.createElement(ProofOfWorkCertificate, {
      certificateId: 'CERT-1',
      recipientName: 'Ada Lovelace',
      projectTitle: 'Modular Packaging',
      issueDate: '2026-12-19',
    }),
    React.createElement(PipelineKanban, {
      columns: [{ id: 'c1', title: 'Offer', items: [{ id: 'i1', title: 'Candidate 1', score: 95 }] }],
    }),
    React.createElement(MatchScoreGauge, { score: 92 }),
    React.createElement(RadarSweep, { blips: [{ id: 'b1', x: 50, y: 50, label: 'Match' }] }),
    React.createElement(SalaryRangeDisplay, { min: 30, max: 45, currencySymbol: '₹', unit: 'L' })
  );
}
`
  );

  writeFileSync(
    join(talentStandaloneFixture, 'src', 'entry-client.mjs'),
    `import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { TalentApp } from './app.mjs';

const el = document.getElementById('root');
if (el) {
  hydrateRoot(el, React.createElement(TalentApp));
}
`
  );

  writeFileSync(
    join(talentStandaloneFixture, 'src', 'entry-server.mjs'),
    `import React from 'react';
import { renderToString } from 'react-dom/server';
import { TalentApp } from './app.mjs';

export function render() {
  return renderToString(React.createElement(TalentApp));
}
`
  );

  run(viteBin, ['build', '--outDir', 'dist/client'], talentStandaloneFixture);
  run(viteBin, ['build', '--ssr', 'src/entry-server.mjs', '--outDir', 'dist/server'], talentStandaloneFixture);

  writeFileSync(
    join(talentStandaloneFixture, 'verify-ssr.mjs'),
    `import { existsSync } from 'node:fs';
const ssrEntry = existsSync('./dist/server/entry-server.mjs')
  ? './dist/server/entry-server.mjs'
  : './dist/server/entry-server.js';
const { render } = await import(ssrEntry);
const html = render();
if (!html.includes('Standalone Talent Verification') || !html.includes('Ada Lovelace') || !html.includes('Candidate 1')) {
  throw new Error(\`Unexpected Fixture 5 Vite SSR output: \${html.slice(0, 300)}\`);
}
console.log('✅ Fixture 5 passed: standalone @abeta.dev/talent vite build + vite build --ssr + SSR renderToString verified with minimal peers only.');
`
  );
  run('node', ['verify-ssr.mjs'], talentStandaloneFixture);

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
  console.log(`✅ Packed external consumers verified all 9 tarballs across 5 fixtures: ${verifiedTarballs.join(', ')}.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
