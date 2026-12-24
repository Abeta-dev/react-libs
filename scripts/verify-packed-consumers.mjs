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
 *     — proving all 99 zero-dependency subpaths (96 UI component leaves incl. native Button, Switch,
 *     Checkbox, Tabs, Accordion, Label, Avatar, Progress, Separator, RadioGroup, Toggle, ToggleGroup,
 *     Collapsible, AspectRatio, Breadcrumb, ButtonGroup, Item, Field, InputGroup, CopyButton, Toast,
 *     Alert, Banner, Empty, Kbd, Pagination, Spinner, Stepper, Timeline, Toaster, Typography,
 *     `@abeta.dev/ui/pdf-canvas` & `@abeta.dev/ui/error-state` plus `@abeta.dev/ui/utils`,
 *     `@abeta.dev/ui/hooks`, `@abeta.dev/ui/hooks/use-toast`), `@abeta.dev/ui/tokens-base.css`,
 *     and per-leaf Tailwind v4 `@source` scanning build and typecheck cleanly with zero `@radix-ui/*`,
 *     `@base-ui/*`, `sonner`, `date-fns`, `input-otp`, `react-resizable-panels`, `qrcode`, or heavy optional peers installed.
 *   - Fixture 4: `@abeta.dev/india/react` WITHOUT `qrcode` installed — verifying non-QR imports
 *     (`AmountSummaryCardIndia`, `LanguageToggle`, `BilingualTooltip`) succeed cleanly in
 *     Node ESM, Vite SSR (`vite build --ssr`), AND esbuild (`esbuild --bundle`).
 *   - Fixture 5: Standalone `@abeta.dev/talent` + Base-UI-only overlay leaf consumer installing ONLY
 *     minimal peers (`@abeta.dev/core`, `@abeta.dev/ui`, `@base-ui/react`, `lucide-react`, `react`, `react-dom`)
 *     — proving `vite build`, `vite build --ssr`, and SSR `renderToString` succeed for `@abeta.dev/talent` AND
 *     all 8 Base UI overlay leaves (`dropdown-menu`, `alert-dialog`, `context-menu`, `menubar`, `navigation-menu`,
 *     `hover-card`, `scroll-area`, `sidebar`) without installing `@radix-ui/*`, `sonner`, `input-otp`,
 *     `react-resizable-panels`, or any other optional `@abeta.dev/ui` peers.
 *   - Fixture 6: Dual-surface Vite 8 + Tailwind CSS v4 + `@tailwindcss/vite` + `@vitejs/plugin-react`
 *     internal SSO SPA under `base: '/admin/'` installing packed `@abeta.dev/{core,ui,auth,push,analytics}`
 *     + workspace-resolved peers (`ZERO` `next`, `ZERO` `@radix-ui/*`) — verifying strict TS (`--skipLibCheck false`),
 *     `abetaVitePlugin()` `enforce: "post"` before `tailwindcss()`/`react()` with zero `MODULE_LEVEL_DIRECTIVE` or
 *     `rollupOptions`/`rolldownOptions` warnings, AST browser safety (`0` unguarded `process` accesses & `0` `node:` leaks),
 *     lazy code splitting + Tailwind v4 CSS output (`--abeta-` tokens + utilities), and Vite SSR `renderToString`.
 */

import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findUnguardedProcessAccesses } from './process-safety-checker.mjs';

const root = resolve(process.cwd());
const scratch = mkdtempSync(join(tmpdir(), 'react-libs-packed-consumer-'));
const tarballs = join(scratch, 'tarballs');
const indiaFixture = join(scratch, 'fixture-india-backend');
const fullFixture = join(scratch, 'fixture-full-react');
const zeroPeerViteFixture = join(scratch, 'fixture-zero-peer-vite');
const indiaNoQrFixture = join(scratch, 'fixture-india-no-qrcode');
const talentStandaloneFixture = join(scratch, 'fixture-talent-standalone');
const viteTailwindSubpathSsoFixture = join(scratch, 'fixture-vite-tailwind-subpath-sso');

const viteBin = join(root, 'node_modules', '.bin', 'vite');
const tscBin = join(root, 'node_modules', '.bin', 'tsc');
const esbuildBin = join(root, 'node_modules', '.bin', 'esbuild');
const tailwindBin = join(root, 'node_modules', '.bin', 'tailwindcss');

const FIXTURE6_FORBIDDEN_WARN_RE =
  /MODULE_LEVEL_DIRECTIVE|Module level directives cause errors when bundled|module level directive|rollupOptions|rolldownOptions/i;
const FIXTURE6_FORBIDDEN_DEPS = ['next', '@radix-ui', 'firebase', 'qrcode', 'react-pdf'];

function runCapture(command, args, cwd = root, options = {}) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: 'pipe', ...options });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  if (result.error) {
    if (stdout) process.stderr.write(stdout);
    if (stderr) process.stderr.write(stderr);
    throw result.error;
  }
  if (result.status !== 0) {
    if (stdout) process.stderr.write(stdout);
    if (stderr) process.stderr.write(stderr);
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`);
  }
  return { stdout, stderr, combined: `${stdout}\n${stderr}` };
}

function run(command, args, cwd = root, options = {}) {
  return runCapture(command, args, cwd, options).stdout;
}

function readWorkspaceDepVersion(pkgName) {
  const pkgPath = join(root, 'node_modules', ...pkgName.split('/'), 'package.json');
  if (!existsSync(pkgPath)) {
    throw new Error(`Workspace dependency "${pkgName}" missing at ${pkgPath}`);
  }
  return JSON.parse(readFileSync(pkgPath, 'utf8')).version;
}

function unpackTarball(tarballPath, destDir) {
  mkdirSync(destDir, { recursive: true });
  run('tar', ['-xzf', tarballPath, '--strip-components=1', '-C', destDir]);
}

function linkWorkspaceDep(fixtureDir, pkgName) {
  const srcPath = join(root, 'node_modules', ...pkgName.split('/'));
  if (!existsSync(srcPath)) {
    throw new Error(`Fixture 6 workspace dependency missing: ${pkgName}`);
  }
  const destPath = join(fixtureDir, 'node_modules', ...pkgName.split('/'));
  mkdirSync(dirname(destPath), { recursive: true });
  symlinkSync(srcPath, destPath, process.platform === 'win32' ? 'junction' : 'dir');
}

function isForbiddenFixture6Dep(depName) {
  return FIXTURE6_FORBIDDEN_DEPS.some(
    (forbidden) => depName === forbidden || depName.startsWith(`${forbidden}/`)
  );
}

function assertTarballNoForbiddenDeps(fixtureDir, pkgName) {
  const pkgJsonPath = join(fixtureDir, 'node_modules', ...pkgName.split('/'), 'package.json');
  const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  for (const field of ['dependencies', 'optionalDependencies']) {
    for (const depName of Object.keys(pkgJson[field] || {})) {
      if (isForbiddenFixture6Dep(depName)) {
        throw new Error(
          `Fixture 6 invariant violated: unpacked tarball "${pkgName}" declares forbidden "${depName}" in ${field}.`
        );
      }
    }
  }
}

function installFixture6Deps(fixtureDir, localTarballs) {
  const runtimeWorkspaceDeps = [
    'react',
    'react-dom',
    'lucide-react',
    '@base-ui/react',
    '@tanstack/react-table',
    'pdfjs-dist',
  ];
  const devWorkspaceDeps = [
    'tailwindcss',
    '@tailwindcss/vite',
    '@vitejs/plugin-react',
    'vite',
    'typescript',
    '@types/react',
    '@types/react-dom',
    '@types/node',
  ];
  const transitivePackedDeps = ['class-variance-authority', 'clsx', 'tailwind-merge'];

  mkdirSync(join(fixtureDir, 'src'), { recursive: true });
  writeFileSync(
    join(fixtureDir, 'package.json'),
    `${JSON.stringify(
      {
        name: 'packed-vite-tailwind-subpath-sso-consumer',
        private: true,
        type: 'module',
        dependencies: {
          ...Object.fromEntries(Object.entries(localTarballs).map(([k, v]) => [k, `file:${v}`])),
          ...Object.fromEntries(runtimeWorkspaceDeps.map((dep) => [dep, readWorkspaceDepVersion(dep)])),
        },
        devDependencies: Object.fromEntries(
          devWorkspaceDeps.map((dep) => [dep, readWorkspaceDepVersion(dep)])
        ),
      },
      null,
      2
    )}\n`
  );

  for (const [pkgName, tarballPath] of Object.entries(localTarballs)) {
    unpackTarball(tarballPath, join(fixtureDir, 'node_modules', ...pkgName.split('/')));
    assertTarballNoForbiddenDeps(fixtureDir, pkgName);
  }
  for (const dep of [...transitivePackedDeps, ...runtimeWorkspaceDeps, ...devWorkspaceDeps]) {
    linkWorkspaceDep(fixtureDir, dep);
  }
  for (const forbidden of FIXTURE6_FORBIDDEN_DEPS) {
    if (existsSync(join(fixtureDir, 'node_modules', ...forbidden.split('/')))) {
      throw new Error(`Fixture 6 invariant violated: "${forbidden}" must NOT be installed.`);
    }
  }
}

function writeFixture6Config(fixtureDir) {
  writeFileSync(
    join(fixtureDir, 'tsconfig.json'),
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
          skipLibCheck: false,
          noEmit: true,
        },
        include: ['vite.config.ts', 'src/**/*.ts', 'src/**/*.tsx'],
      },
      null,
      2
    )}\n`
  );

  writeFileSync(
    join(fixtureDir, 'vite.config.ts'),
    `import { createLogger, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { abetaVitePlugin } from '@abeta.dev/core/vite';

const baseLogger = createLogger();
const FORBIDDEN_WARN_RE = ${FIXTURE6_FORBIDDEN_WARN_RE.toString()};

const strictLogger = {
  ...baseLogger,
  warn(msg: string, options?: Parameters<typeof baseLogger.warn>[1]) {
    baseLogger.warn(msg, options);
    if (FORBIDDEN_WARN_RE.test(msg)) {
      throw new Error(\`Strict Vite logger caught forbidden warning: \${msg}\`);
    }
  },
  warnOnce(msg: string, options?: Parameters<typeof baseLogger.warnOnce>[1]) {
    baseLogger.warnOnce(msg, options);
    if (FORBIDDEN_WARN_RE.test(msg)) {
      throw new Error(\`Strict Vite logger caught forbidden warning: \${msg}\`);
    }
  },
};

export default defineConfig({
  base: '/admin/',
  customLogger: strictLogger,
  plugins: [abetaVitePlugin(), tailwindcss(), react()],
});
`
  );
}

function writeFixture6StylesAndHtml(fixtureDir) {
  writeFileSync(
    join(fixtureDir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Abeta Internal SSO Admin</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/entry-client.tsx"></script>
  </body>
</html>
`
  );

  writeFileSync(
    join(fixtureDir, 'src', 'index.css'),
    `@import "tailwindcss";
@import "@abeta.dev/ui/tokens-base.css";
@source "../node_modules/@abeta.dev/ui/dist/leaves/button";
@source "../node_modules/@abeta.dev/ui/dist/leaves/card";
@source "../node_modules/@abeta.dev/ui/dist/leaves/data-sheet";
@source "../node_modules/@abeta.dev/ui/dist/leaves/pdf-canvas";
@source "../node_modules/@abeta.dev/ui/dist/leaves/sidebar";
@source "../node_modules/@abeta.dev/auth/dist";
@source "../node_modules/@abeta.dev/push/dist";
`
  );
}

function buildFixture6AuthAdapterSource() {
  return `const stubAuthAdapter: AuthClientAdapter = {
  login: async () => { throw new Error('stub'); },
  signup: async () => ({ status: 'activation_required', accepted: true }),
  inspectActivation: async () => ({ status: 'valid' }),
  completeActivation: async () => undefined,
  resendActivation: async () => ({ status: 'activation_required', accepted: true }),
  inspectInvitation: async () => ({ status: 'valid', requiresLogin: true }),
  acceptInvitation: async () => ({ accepted: true }),
  forgotPassword: async () => undefined,
  inspectPasswordReset: async () => ({ status: 'valid' }),
  resetPassword: async () => undefined,
  changePassword: async () => undefined,
  me: async () => ({ id: 'ops_1', email: 'ops@example.test', name: 'Ops Admin' }),
  refresh: async () => null,
  logout: async () => undefined,
};
const stubCsrf: CsrfProvider = { getToken: async () => 'csrf-token' };`;
}

function buildFixture6InternalShellPreamble() {
  const adapterSource = buildFixture6AuthAdapterSource();
  return `import * as React from 'react';
import { AuthClient, type AuthClientAdapter, type CsrfProvider } from '@abeta.dev/auth/core';
import { AuthClientProvider } from '@abeta.dev/auth/react';
import { AuthProvider, MockAuthAdapter, OAuthButtonGroup } from '@abeta.dev/auth';
import { PushClient, VapidPushAdapter, createBffPushTransport } from '@abeta.dev/push';
import { PushProvider, NotificationBellInbox } from '@abeta.dev/push/react';
import { ConsoleAdapter } from '@abeta.dev/analytics';
import { AnalyticsProvider, PageViewTracker } from '@abeta.dev/analytics/react';
import { SidebarProvider, Sidebar, SidebarContent, SidebarInset, SidebarMenu, SidebarMenuItem, SidebarMenuButton } from '@abeta.dev/ui/sidebar';
import { DataSheet, createSheetColumns } from '@abeta.dev/ui/data-sheet';
import { PdfCanvasViewer, type PdfJsLike } from '@abeta.dev/ui/pdf-canvas';

const ssrSafePdfjsLib: PdfJsLike = {
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: () => ({
    promise: new Promise(() => {}),
    destroy: () => Promise.resolve(),
  }),
};

interface AuditRow {
  id: string;
  actor: string;
  status: string;
}

const AUDIT_ROWS: AuditRow[] = [
  { id: 'AUD-1', actor: 'ops@example.test', status: 'verified' },
];
const AUDIT_COLUMNS = createSheetColumns<AuditRow>([
  { id: 'id', header: 'Audit ID', accessor: 'id' },
  { id: 'actor', header: 'Actor', accessor: 'actor' },
  { id: 'status', header: 'Status', accessor: 'status' },
]);

${adapterSource}`;
}

function writeFixture6InternalShell(fixtureDir) {
  const preamble = buildFixture6InternalShellPreamble();
  writeFileSync(
    join(fixtureDir, 'src', 'internal-shell.tsx'),
    `${preamble}

export default function InternalShell() {
  const authClient = React.useMemo(() => new AuthClient({ adapter: stubAuthAdapter, csrf: stubCsrf }), []);
  const oauthAdapter = React.useMemo(() => new MockAuthAdapter({ latencyMs: 0 }), []);
  const pushClient = React.useMemo(
    () =>
      new PushClient({
        adapter: new VapidPushAdapter({ serviceWorkerUrl: '/admin/sw.js' }),
        transport: createBffPushTransport({ baseUrl: 'https://api.example.test' }),
      }),
    []
  );
  const analyticsConfig = React.useMemo(
    () => ({ appId: 'admin-sso', adapters: [new ConsoleAdapter()] }),
    []
  );

  return (
    <AnalyticsProvider config={analyticsConfig}>
      <PageViewTracker
        pageTitle="Internal SSO Console"
        path="/admin/console"
        metadata={{ surface: 'internal', tenant: 'ops', roles: ['admin'] }}
      />
      <AuthClientProvider client={authClient}>
        <AuthProvider adapter={oauthAdapter}>
          <PushProvider client={pushClient} autoInit={false}>
            <SidebarProvider cookieName="admin_sidebar_state" cookiePath="/admin" defaultOpen>
              <Sidebar>
                <SidebarContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton>Internal SSO Console</SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarContent>
              </Sidebar>
              <SidebarInset className="p-4 space-y-4">
                <header className="flex items-center justify-between gap-4">
                  <h2 className="text-lg font-semibold">Internal SSO Console</h2>
                  <NotificationBellInbox enableStream={false} channelScope="admin:ops" />
                </header>
                <OAuthButtonGroup providers={['google', 'linkedin']} />
                <DataSheet columns={AUDIT_COLUMNS} data={AUDIT_ROWS} caption="SSO audit ledger" />
                <PdfCanvasViewer
                  file="/admin/docs/handbook.pdf"
                  pdfjsLib={ssrSafePdfjsLib}
                  workerSrc="http://localhost:5173/assets/pdf.worker.min.mjs"
                />
              </SidebarInset>
            </SidebarProvider>
          </PushProvider>
        </AuthProvider>
      </AuthClientProvider>
    </AnalyticsProvider>
  );
}
`
  );
}

function writeFixture6Entries(fixtureDir) {
  writeFileSync(
    join(fixtureDir, 'src', 'entry-client.tsx'),
    `import './index.css';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { createChunkRecoveryHandler } from '@abeta.dev/core';
import { lazyWithRetry } from '@abeta.dev/core/hooks';
import { Button } from '@abeta.dev/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@abeta.dev/ui/card';

const recovery = createChunkRecoveryHandler({ storageKey: 'admin:chunk-recovery' });
if (typeof window !== 'undefined') {
  recovery.attachWindowListeners();
}
const LazyInternalShell = lazyWithRetry(() => import('./internal-shell'), {
  recoveryHandler: recovery,
});

export function PublicSsoApp() {
  return (
    <main className="p-6 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Abeta Admin Gateway</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button type="button">Open SSO Console</Button>
          <React.Suspense fallback={<p>Loading internal shell…</p>}>
            <LazyInternalShell />
          </React.Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

const mount = typeof document !== 'undefined' ? document.getElementById('root') : null;
if (mount) {
  createRoot(mount).render(<PublicSsoApp />);
}
`
  );

  writeFileSync(
    join(fixtureDir, 'src', 'entry-server.tsx'),
    `import { renderToString } from 'react-dom/server';
import { createChunkRecoveryHandler } from '@abeta.dev/core';
import { Button } from '@abeta.dev/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@abeta.dev/ui/card';
import InternalShell from './internal-shell';

export function render(): string {
  const recovery = createChunkRecoveryHandler({ storageKey: 'admin:chunk-recovery' });
  const detach = recovery.attachWindowListeners();
  detach();
  return renderToString(
    <main className="p-6 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Abeta Admin Gateway</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button type="button">Open SSO Console</Button>
          <InternalShell />
        </CardContent>
      </Card>
    </main>
  );
}
`
  );
}

function writeFixture6Typecheck(fixtureDir) {
  writeFileSync(
    join(fixtureDir, 'src', 'typecheck.ts'),
    `import type { Plugin } from 'vite';
import * as pdfjsLib from 'pdfjs-dist';
import {
  AnalyticsEngine,
  GoogleAnalyticsAdapter,
  FirebaseAnalyticsAdapter,
  loadGtagScript,
} from '@abeta.dev/analytics';
import type { AnalyticsEngineLike, AnalyticsProviderProps } from '@abeta.dev/analytics/react';
import { parsePushPayload } from '@abeta.dev/push/sw';
import { abetaVitePlugin } from '@abeta.dev/core/vite';
import type { PdfCanvasViewerProps } from '@abeta.dev/ui/pdf-canvas';

export const p: Plugin = abetaVitePlugin();
export const pdfViewerTypecheck: PdfCanvasViewerProps = {
  file: '/admin/docs/handbook.pdf',
  pdfjsLib,
  workerSrc: 'http://localhost:5173/assets/pdf.worker.min.mjs',
};
export const analyticsEngineTypecheck: AnalyticsProviderProps['engine'] = new AnalyticsEngine({
  appId: 'typecheck-admin',
  adapters: [
    new GoogleAnalyticsAdapter({ measurementId: 'G-TYPECHECK1' }),
    new FirebaseAnalyticsAdapter({ analytics: {}, analyticsSdk: { logEvent: () => {} } }),
  ],
});
export const analyticsEngineLikeTypecheck: AnalyticsEngineLike = analyticsEngineTypecheck;
export const gtagLoaderTypecheck: Promise<boolean> = loadGtagScript('G-TYPECHECK1', {
  consentGranted: false,
});
export const pushParserTypecheck = parsePushPayload({
  data: null,
  waitUntil: () => undefined,
});
`
  );
}

function verifyFixture6BuildArtifacts(fixtureDir) {
  const assetsDir = join(fixtureDir, 'dist', 'assets');
  const assetFiles = readdirSync(assetsDir);
  const jsFiles = assetFiles.filter((f) => f.endsWith('.js'));
  const cssFiles = assetFiles.filter((f) => f.endsWith('.css'));

  if (jsFiles.length < 2 || !jsFiles.some((f) => /internal-shell/i.test(f))) {
    throw new Error(
      `Fixture 6 expected code-split lazy internal-shell chunk (>= 2 JS files), got ${jsFiles.length}: ${jsFiles.join(', ')}`
    );
  }
  const indexHtml = readFileSync(join(fixtureDir, 'dist', 'index.html'), 'utf8');
  if (
    !/<script[^>]+src="\/admin\/assets\/[^"]+\.js"/i.test(indexHtml) ||
    !/<link[^>]+href="\/admin\/assets\/[^"]+\.css"/i.test(indexHtml) ||
    /\b(?:src|href)="\/assets\//i.test(indexHtml)
  ) {
    throw new Error(
      `Fixture 6 dist/index.html failed strict base "/admin/" asset rewrite check: ${indexHtml.slice(0, 400)}`
    );
  }

  const nodeSpecifierRe = /['"`]node:[a-z][a-z0-9_/-]*['"`]/i;
  for (const jsFile of jsFiles) {
    const source = readFileSync(join(assetsDir, jsFile), 'utf8');
    const processIssues = findUnguardedProcessAccesses(source, jsFile);
    if (processIssues.length > 0) {
      const sample = processIssues
        .slice(0, 3)
        .map((i) => `${jsFile}:${i.line}:${i.column} (${i.text}: ${i.lineText})`)
        .join('; ');
      throw new Error(`Fixture 6 browser chunk ${jsFile} has ${processIssues.length} unguarded process access(es): ${sample}`);
    }
    const nodeMatch = nodeSpecifierRe.exec(source);
    if (nodeMatch) {
      throw new Error(`Fixture 6 browser chunk ${jsFile} leaked Node specifier ${nodeMatch[0]}`);
    }
  }

  if (cssFiles.length === 0) {
    throw new Error('Fixture 6 emitted zero CSS files under dist/assets/.');
  }
  const combinedCss = cssFiles.map((f) => readFileSync(join(assetsDir, f), 'utf8')).join('\n');
  if (!combinedCss.includes('--abeta-surface') || !combinedCss.includes('--abeta-accent-hover')) {
    throw new Error('Fixture 6 emitted CSS is missing --abeta-* tokens from @abeta.dev/ui/tokens-base.css.');
  }
  const expectedUtilities = [
    ['@abeta.dev/push/dist', 'max-w-\\[calc\\(100vw-2rem\\)\\]'],
    ['@abeta.dev/auth/dist', 'gap-2\\.5'],
    ['@abeta.dev/auth/dist', 'min-h-\\[44px\\]'],
    ['@abeta.dev/ui/dist/leaves/data-sheet', 'sm\\:shadow-\\[1px_0_0_0\\]'],
    ['@abeta.dev/ui/dist/leaves/sidebar', '--sidebar-width'],
    ['@abeta.dev/ui/dist/leaves/pdf-canvas', 'max-h-\\[70vh\\]'],
    ['@abeta.dev/ui/dist/leaves/button', 'border-button-outline'],
    ['@abeta.dev/ui/dist/leaves/card', 'text-card-foreground'],
  ];
  for (const [sourcePkg, expectedUtility] of expectedUtilities) {
    if (!combinedCss.includes(expectedUtility)) {
      throw new Error(
        `Fixture 6 emitted CSS is missing scanned Tailwind v4 utility "${expectedUtility}" from ${sourcePkg}.`
      );
    }
  }
  console.log(
    `✅ Fixture 6 Checks 3 & 4 passed: ${jsFiles.length} code-split JS chunks verified (${jsFiles.join(', ')}; 0 unguarded process, 0 node: leaks) + ${cssFiles.length} CSS file(s) with --abeta-* tokens & all ${expectedUtilities.length} per-package Tailwind v4 @source utilities.`
  );
}

function verifyFixture6Ssr(fixtureDir) {
  const ssrBuild = runCapture(
    viteBin,
    ['build', '--ssr', 'src/entry-server.tsx', '--outDir', 'dist-ssr'],
    fixtureDir
  );
  if (FIXTURE6_FORBIDDEN_WARN_RE.test(ssrBuild.combined)) {
    throw new Error(`Fixture 6 SSR build emitted forbidden warning:\n${ssrBuild.combined}`);
  }
  const expectedSsrMarkers = [
    'Abeta Admin Gateway',
    'Internal SSO Console',
    'sidebar-wrapper',
    'PDF document viewer',
    'SSO audit ledger',
    'AUD-1',
    'ops@example.test',
    'Third-party authentication options',
    'Google',
    'LinkedIn',
    'Notifications',
  ];
  writeFileSync(
    join(fixtureDir, 'verify-ssr.mjs'),
    `import { existsSync } from 'node:fs';
const ssrEntry = existsSync('./dist-ssr/entry-server.mjs')
  ? './dist-ssr/entry-server.mjs'
  : './dist-ssr/entry-server.js';
const { render } = await import(ssrEntry);
const html = render();
if (typeof html !== 'string' || html.length === 0) {
  throw new Error(\`Unexpected Fixture 6 Vite SSR output: \${String(html).slice(0, 400)}\`);
}
if (html.includes('PDF engine not configured')) {
  throw new Error('Fixture 6 Vite SSR rendered fallback "PDF engine not configured" instead of PdfCanvasDocument.');
}
const expectedMarkers = ${JSON.stringify(expectedSsrMarkers)};
const missingMarkers = expectedMarkers.filter((marker) => !html.includes(marker));
if (missingMarkers.length > 0) {
  throw new Error(\`Fixture 6 Vite SSR output missing markers [\${missingMarkers.join(', ')}]: \${html.slice(0, 400)}\`);
}
console.log(\`✅ Fixture 6 Check 5 passed: Vite SSR build + renderToString succeeded (\${html.length} chars, all \${expectedMarkers.length} SSR markers verified, zero DOM global crashes).\`);
`
  );
  const ssrOut = run('node', ['verify-ssr.mjs'], fixtureDir, { timeout: 15_000 });
  if (ssrOut.trim()) {
    console.log(ssrOut.trim());
  }
}

function runFixture6ViteTailwindSubpathSso(fixtureDir, localTarballs) {
  installFixture6Deps(fixtureDir, localTarballs);
  writeFixture6Config(fixtureDir);
  writeFixture6StylesAndHtml(fixtureDir);
  writeFixture6InternalShell(fixtureDir);
  writeFixture6Entries(fixtureDir);
  writeFixture6Typecheck(fixtureDir);

  run(tscBin, ['-p', 'tsconfig.json', '--noEmit', '--skipLibCheck', 'false'], fixtureDir);
  console.log('✅ Fixture 6 Check 1 passed: tsc --noEmit --skipLibCheck false succeeded (incl. strict Plugin = abetaVitePlugin()).');

  const clientBuild = runCapture(viteBin, ['build'], fixtureDir);
  if (FIXTURE6_FORBIDDEN_WARN_RE.test(clientBuild.combined)) {
    throw new Error(`Fixture 6 client build emitted forbidden warning:\n${clientBuild.combined}`);
  }
  console.log('✅ Fixture 6 Check 2 passed: Vite 8 client build (base: "/admin/" + @tailwindcss/vite + abetaVitePlugin() first) exited 0 with 0 directive/conflict warnings.');

  verifyFixture6BuildArtifacts(fixtureDir);
  verifyFixture6Ssr(fixtureDir);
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
const coreVite = await import(\`\${corePkgName}/vite\`);
const sampleHash = coreMedia.rgbaToThumbHash(8, 8, new Uint8Array(8 * 8 * 4).fill(255));
const sampleB64 = coreMedia.encodeThumbHashBase64(sampleHash);
const samplePngUrl = coreMedia.thumbHashToDataUrl(coreMedia.decodeThumbHashBase64(sampleB64));
const vitePlugin = coreVite.abetaVitePlugin();
const viteRollupPatch = vitePlugin.config();
const viteRolldownPatch = vitePlugin.config.call({ meta: { rolldownVersion: '1.4.0' } });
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
  !samplePngUrl.startsWith('data:image/png;base64,') ||
  vitePlugin.name !== '@abeta.dev/core:vite' ||
  vitePlugin.enforce !== 'post' ||
  typeof viteRollupPatch.build?.rollupOptions?.onwarn !== 'function' ||
  viteRollupPatch.build?.rolldownOptions !== undefined ||
  typeof viteRolldownPatch.build?.rolldownOptions?.onLog !== 'function' ||
  viteRolldownPatch.build?.rollupOptions !== undefined
) {
  throw new Error(\`\${corePkgName} failed pure utility, validator, media, or vite verification.\`);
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
for (const pkgName of [corePkgName, \`\${corePkgName}/utils\`, \`\${corePkgName}/media\`, \`\${corePkgName}/vite\`, indiaPkgName, analyticsPkgName, pushPkgName, mcpPkgName]) {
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

  const uiClientLeafSubpaths = Object.entries(uiPackage.exports)
    .filter(([sub, target]) => typeof target !== 'string' && sub !== '.' && sub !== './utils' && sub !== './pdf')
    .map(([sub]) => `${uiPackage.name}/${sub.slice(2)}`);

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
const uiClientLeafSubpaths = ${JSON.stringify(uiClientLeafSubpaths)};

const startsWithClientDirective = (source) =>
  ["'", '"'].some((quote) => source.trimStart().startsWith(\`\${quote}use client\${quote}\`));
const containsClientDirective = (source) => /['"]use client['"]/.test(source);

// 1. Verify runtime ESM imports across all 9 packages + ALL @abeta.dev/ui leaf subpaths
const importTargets = [
  corePkgName,
  \`\${corePkgName}/utils\`,
  \`\${corePkgName}/hooks\`,
  \`\${corePkgName}/media\`,
  \`\${corePkgName}/vite\`,
  uiPkgName,
  \`\${uiPkgName}/utils\`,
  ...uiClientLeafSubpaths,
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
  ...uiClientLeafSubpaths,
  \`\${uiPkgName}/pdf\`,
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
  \`\${corePkgName}/vite\`,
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
import {
  abetaVitePlugin,
  createUseClientOnLog,
  createUseClientOnWarn,
  isUseClientDirectiveWarning,
  type AbetaVitePlugin,
} from '@abeta.dev/core/vite';
import { ErrorState, type ErrorStateProps } from '@abeta.dev/ui/error-boundary';
import { ErrorState as LeafErrorState, type ErrorStateProps as LeafErrorStateProps } from '@abeta.dev/ui/error-state';
import { SkeletonList } from '@abeta.dev/ui/skeleton';
import { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator } from '@abeta.dev/ui/input-otp';
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
  type ResizablePanelGroupProps,
} from '@abeta.dev/ui/resizable';
import {
  Toaster as LeafSonnerDefault,
  SonnerToaster,
  Sonner,
  type SonnerTheme,
  type ToasterProps as LeafSonnerProps,
  type SonnerToasterProps,
} from '@abeta.dev/ui/sonner';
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
const vitePluginRef: AbetaVitePlugin = abetaVitePlugin();
const viteOnWarnRef = createUseClientOnWarn();
const viteOnLogRef = createUseClientOnLog();
const viteDirectiveCheck: boolean = isUseClientDirectiveWarning({ code: 'MODULE_LEVEL_DIRECTIVE', message: 'test' });
const refreshErr = new AuthRefreshError('expired');
const errProps: ErrorStateProps = { title: 'Oops', description: 'Retry' };
const leafErrProps: LeafErrorStateProps = { title: 'Leaf Oops', description: 'Retry' };
const resizableProps: ResizablePanelGroupProps = { orientation: 'horizontal' };
const sonnerTheme: SonnerTheme = 'system';
const sonnerProps: SonnerToasterProps = { theme: sonnerTheme };
const leafSonnerProps: LeafSonnerProps = sonnerProps;
void resizableProps;
void leafSonnerProps;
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
void vitePluginRef;
void viteOnWarnRef;
void viteOnLogRef;
void viteDirectiveCheck;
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
      <InputOTP maxLength={4}>
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
        </InputOTPGroup>
        <InputOTPSeparator />
      </InputOTP>
      <ResizablePanelGroup {...resizableProps}>
        <ResizablePanel defaultSize={50}>Left</ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={50}>Right</ResizablePanel>
      </ResizablePanelGroup>
      <LeafSonnerDefault {...leafSonnerProps} />
      <SonnerToaster {...sonnerProps} />
      <Sonner {...sonnerProps} />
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

  // Strict TypeScript check with --skipLibCheck false covering ALL 99 zero-dependency subpaths incl. native primitives + Toast, Alert, Banner, Empty, Kbd, Pagination, Spinner, Stepper, Timeline, Toaster, Typography, error-state, range-slider, data/input leaves, content/layout leaves, hooks/use-toast, pdf-canvas & feedback leaves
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
import { ActiveFilterBadge } from '@abeta.dev/ui/active-filter-badge';
import { Alert, AlertTitle, AlertDescription } from '@abeta.dev/ui/alert';
import { AmountSummaryCard } from '@abeta.dev/ui/amount-summary-card';
import { Banner } from '@abeta.dev/ui/banner';
import { BilingualTooltip } from '@abeta.dev/ui/bilingual-tooltip';
import { DetailGrid } from '@abeta.dev/ui/detail-grid';
import { Empty, EmptyHeader, EmptyTitle } from '@abeta.dev/ui/empty';
import { FileUpload } from '@abeta.dev/ui/file-upload';
import { ImageViewer } from '@abeta.dev/ui/image-viewer';
import { InfoList } from '@abeta.dev/ui/info-list';
import { Kbd, KbdGroup } from '@abeta.dev/ui/kbd';
import { KPICard } from '@abeta.dev/ui/kpi-card';
import { LineItemsCard } from '@abeta.dev/ui/line-items-card';
import { LoadingState } from '@abeta.dev/ui/loading-state';
import { MetricTicker } from '@abeta.dev/ui/metric-ticker';
import { MultiSelect } from '@abeta.dev/ui/multi-select';
import { OnboardingNotice } from '@abeta.dev/ui/onboarding-notice';
import { OnboardingPanel } from '@abeta.dev/ui/onboarding-panel';
import { PageHeader } from '@abeta.dev/ui/page-header';
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@abeta.dev/ui/pagination';
import { PaymentLedger } from '@abeta.dev/ui/payment-ledger';
import { ProgressRing } from '@abeta.dev/ui/progress-ring';
import { QuotaCard } from '@abeta.dev/ui/quota-card';
import { ReactionBar } from '@abeta.dev/ui/reaction-bar';
import { SearchField } from '@abeta.dev/ui/search-field';
import { SkillTagCloud } from '@abeta.dev/ui/skill-tag-cloud';
import { Spinner } from '@abeta.dev/ui/spinner';
import { StatusBadge } from '@abeta.dev/ui/status-badge';
import { Stepper } from '@abeta.dev/ui/stepper';
import { Timeline } from '@abeta.dev/ui/timeline';
import { Toaster } from '@abeta.dev/ui/toaster';
import { Typography } from '@abeta.dev/ui/typography';
import { WorkspaceBanner } from '@abeta.dev/ui/workspace-banner';
import { CheckpointRunner } from '@abeta.dev/ui/checkpoint-runner';
import { MatchScoreGauge } from '@abeta.dev/ui/match-score-gauge';
import { PipelineKanban } from '@abeta.dev/ui/pipeline-kanban';
import { ProofOfWorkCard } from '@abeta.dev/ui/proof-of-work-card';
import { ProofOfWorkCertificate } from '@abeta.dev/ui/proof-of-work-certificate';
import { RadarSweep } from '@abeta.dev/ui/radar-sweep';
import { SalaryRangeDisplay } from '@abeta.dev/ui/salary-range-display';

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
      <ActiveFilterBadge label="Status: Active" onClear={() => {}} />
      <Alert><AlertTitle>Note</AlertTitle><AlertDescription>Ready</AlertDescription></Alert>
      <AmountSummaryCard baseAmount={1000} />
      <Banner title="Notice" />
      <BilingualTooltip active={false} />
      <DetailGrid><div>Detail</div></DetailGrid>
      <Empty><EmptyHeader><EmptyTitle>None</EmptyTitle></EmptyHeader></Empty>
      <FileUpload />
      <ImageViewer file="/sample.png" alt="Sample" />
      <InfoList items={[{ label: 'Key', value: 'Val' }]} />
      <KbdGroup><Kbd>K</Kbd></KbdGroup>
      <KPICard title="ARR" value="$100k" />
      <LineItemsCard items={[]} />
      <LoadingState label="Loading" />
      <MetricTicker items={[{ label: 'Users', value: 42 }]} />
      <MultiSelect options={[{ label: 'A', value: 'a' }]} />
      <OnboardingNotice message="Welcome" />
      <OnboardingPanel activeStep={0} steps={[{ title: 'Step 1' }]} title="Setup">Body</OnboardingPanel>
      <PageHeader title="Title" />
      <Pagination><PaginationContent><PaginationItem><PaginationLink href="#1">1</PaginationLink></PaginationItem></PaginationContent></Pagination>
      <PaymentLedger ledgerEntries={[]} />
      <ProgressRing percentage={80} />
      <QuotaCard title="Storage" used={10} total={100} />
      <ReactionBar initialClaps={1} showReadingProgress={false} />
      <SearchField aria-label="Filter" />
      <SkillTagCloud tags={[{ name: 'React' }]} />
      <Spinner />
      <StatusBadge status="success" label="OK" />
      <Stepper steps={[{ title: 'Start' }]} activeStep={0} />
      <Timeline items={[{ title: 'Created', timestamp: 'Now' }]} />
      <Toaster />
      <Typography variant="h2">Heading</Typography>
      <WorkspaceBanner title="Workspace" />
      <CheckpointRunner checkpoints={[{ id: '1', title: 'Done', completed: true }]} />
      <MatchScoreGauge score={90} />
      <PipelineKanban columns={[{ id: 'c1', title: 'Open', items: [] }]} />
      <ProofOfWorkCard item={{ title: 'PR', verified: true }} />
      <ProofOfWorkCertificate certificateId="C1" recipientName="Ada" projectTitle="UI" issueDate="2026-12-23" />
      <RadarSweep blips={[{ id: 'b1', x: 50, y: 50, label: 'Hit' }]} />
      <SalaryRangeDisplay min={10} max={20} />
    </main>
  );
}
`
  );

  run(tscBin, ['-p', 'tsconfig.json', '--noEmit', '--skipLibCheck', 'false'], zeroPeerViteFixture);
  console.log('✅ Fixture 3 TypeScript passed: tsc --noEmit --skipLibCheck false succeeded across all 99 zero-dependency leaves (zero @radix-ui/*, zero @base-ui/*, zero sonner/input-otp/react-resizable-panels installed).');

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
import { ActiveFilterBadge } from '@abeta.dev/ui/active-filter-badge';
import { Alert, AlertTitle, AlertDescription } from '@abeta.dev/ui/alert';
import { AmountSummaryCard } from '@abeta.dev/ui/amount-summary-card';
import { Banner } from '@abeta.dev/ui/banner';
import { BilingualTooltip } from '@abeta.dev/ui/bilingual-tooltip';
import { DetailGrid } from '@abeta.dev/ui/detail-grid';
import { Empty, EmptyHeader, EmptyTitle } from '@abeta.dev/ui/empty';
import { FileUpload } from '@abeta.dev/ui/file-upload';
import { ImageViewer } from '@abeta.dev/ui/image-viewer';
import { InfoList } from '@abeta.dev/ui/info-list';
import { Kbd, KbdGroup } from '@abeta.dev/ui/kbd';
import { KPICard } from '@abeta.dev/ui/kpi-card';
import { LineItemsCard } from '@abeta.dev/ui/line-items-card';
import { LoadingState } from '@abeta.dev/ui/loading-state';
import { MetricTicker } from '@abeta.dev/ui/metric-ticker';
import { MultiSelect } from '@abeta.dev/ui/multi-select';
import { OnboardingNotice } from '@abeta.dev/ui/onboarding-notice';
import { OnboardingPanel } from '@abeta.dev/ui/onboarding-panel';
import { PageHeader } from '@abeta.dev/ui/page-header';
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from '@abeta.dev/ui/pagination';
import { PaymentLedger } from '@abeta.dev/ui/payment-ledger';
import { ProgressRing } from '@abeta.dev/ui/progress-ring';
import { QuotaCard } from '@abeta.dev/ui/quota-card';
import { ReactionBar } from '@abeta.dev/ui/reaction-bar';
import { SearchField } from '@abeta.dev/ui/search-field';
import { SkillTagCloud } from '@abeta.dev/ui/skill-tag-cloud';
import { Spinner } from '@abeta.dev/ui/spinner';
import { StatusBadge } from '@abeta.dev/ui/status-badge';
import { Stepper } from '@abeta.dev/ui/stepper';
import { Timeline } from '@abeta.dev/ui/timeline';
import { Toaster } from '@abeta.dev/ui/toaster';
import { Typography } from '@abeta.dev/ui/typography';
import { WorkspaceBanner } from '@abeta.dev/ui/workspace-banner';
import { CheckpointRunner } from '@abeta.dev/ui/checkpoint-runner';
import { MatchScoreGauge } from '@abeta.dev/ui/match-score-gauge';
import { PipelineKanban } from '@abeta.dev/ui/pipeline-kanban';
import { ProofOfWorkCard } from '@abeta.dev/ui/proof-of-work-card';
import { ProofOfWorkCertificate } from '@abeta.dev/ui/proof-of-work-certificate';
import { RadarSweep } from '@abeta.dev/ui/radar-sweep';
import { SalaryRangeDisplay } from '@abeta.dev/ui/salary-range-display';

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
    ),
    React.createElement(ActiveFilterBadge, { label: 'Active', onClear: () => {} }),
    React.createElement(Alert, null, React.createElement(AlertTitle, null, 'Note'), React.createElement(AlertDescription, null, 'OK')),
    React.createElement(AmountSummaryCard, { baseAmount: 1000 }),
    React.createElement(Banner, { title: 'Notice' }),
    React.createElement(BilingualTooltip, { active: false }),
    React.createElement(DetailGrid, null, React.createElement('div', null, 'Detail')),
    React.createElement(Empty, null, React.createElement(EmptyHeader, null, React.createElement(EmptyTitle, null, 'None'))),
    React.createElement(FileUpload, null),
    React.createElement(ImageViewer, { file: '/sample.png', alt: 'Sample' }),
    React.createElement(InfoList, { items: [{ label: 'K', value: 'V' }] }),
    React.createElement(KbdGroup, null, React.createElement(Kbd, null, 'K')),
    React.createElement(KPICard, { title: 'ARR', value: '$100k' }),
    React.createElement(LineItemsCard, { items: [] }),
    React.createElement(LoadingState, { label: 'Loading' }),
    React.createElement(MetricTicker, { items: [{ label: 'U', value: 1 }] }),
    React.createElement(MultiSelect, { options: [{ label: 'A', value: 'a' }] }),
    React.createElement(OnboardingNotice, { message: 'Welcome' }),
    React.createElement(OnboardingPanel, { activeStep: 0, steps: [{ title: 'Step 1' }], title: 'Setup' }, 'Body'),
    React.createElement(PageHeader, { title: 'Header' }),
    React.createElement(Pagination, null, React.createElement(PaginationContent, null, React.createElement(PaginationItem, null, React.createElement(PaginationLink, { href: '#1' }, '1')))),
    React.createElement(PaymentLedger, { ledgerEntries: [] }),
    React.createElement(ProgressRing, { percentage: 80 }),
    React.createElement(QuotaCard, { title: 'Storage', used: 10, total: 100 }),
    React.createElement(ReactionBar, { initialClaps: 1, showReadingProgress: false }),
    React.createElement(SearchField, { 'aria-label': 'Filter' }),
    React.createElement(SkillTagCloud, { tags: [{ name: 'React' }] }),
    React.createElement(Spinner, null),
    React.createElement(StatusBadge, { status: 'success', label: 'OK' }),
    React.createElement(Stepper, { steps: [{ title: 'Start' }], activeStep: 0 }),
    React.createElement(Timeline, { items: [{ title: 'Created', timestamp: 'Now' }] }),
    React.createElement(Toaster, null),
    React.createElement(Typography, { variant: 'h2' }, 'Heading'),
    React.createElement(WorkspaceBanner, { title: 'Workspace' }),
    React.createElement(CheckpointRunner, { checkpoints: [{ id: '1', title: 'Done', completed: true }] }),
    React.createElement(MatchScoreGauge, { score: 90 }),
    React.createElement(PipelineKanban, { columns: [{ id: 'c1', title: 'Open', items: [] }] }),
    React.createElement(ProofOfWorkCard, { item: { title: 'PR', verified: true } }),
    React.createElement(ProofOfWorkCertificate, { certificateId: 'C1', recipientName: 'Ada', projectTitle: 'UI', issueDate: '2026-12-23' }),
    React.createElement(RadarSweep, { blips: [{ id: 'b1', x: 50, y: 50, label: 'Hit' }] }),
    React.createElement(SalaryRangeDisplay, { min: 10, max: 20 })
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

  writeFileSync(
    join(zeroPeerViteFixture, 'vite.config.mjs'),
    `import { abetaVitePlugin } from '@abeta.dev/core/vite';

export default {
  plugins: [abetaVitePlugin()],
};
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
        devDependencies: {
          '@types/react': '^19.0.0',
          '@types/react-dom': '^19.0.0',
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
    join(talentStandaloneFixture, 'tsconfig.json'),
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
    join(talentStandaloneFixture, 'src', 'typecheck.tsx'),
    `import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogTitle } from '@abeta.dev/ui/alert-dialog';
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from '@abeta.dev/ui/context-menu';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@abeta.dev/ui/dropdown-menu';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '@abeta.dev/ui/hover-card';
import { Menubar, MenubarMenu, MenubarTrigger, MenubarContent, MenubarItem, MenubarSeparator } from '@abeta.dev/ui/menubar';
import { NavigationMenu, NavigationMenuList, NavigationMenuItem, NavigationMenuLink } from '@abeta.dev/ui/navigation-menu';
import { ScrollArea, ScrollBar } from '@abeta.dev/ui/scroll-area';
import { SidebarProvider, Sidebar, SidebarContent, SidebarMenu, SidebarMenuItem, SidebarMenuButton } from '@abeta.dev/ui/sidebar';
import { ConfirmDialog } from '@abeta.dev/ui/confirm-dialog';
import { CreateEntityPanel } from '@abeta.dev/ui/create-entity-panel';
import { DiagnosticQuiz } from '@abeta.dev/ui/diagnostic-quiz';
import { FilterSelect } from '@abeta.dev/ui/filter-select';
import { LanguageToggle } from '@abeta.dev/ui/language-toggle';
import { PersonaDropdown } from '@abeta.dev/ui/persona-dropdown';
import { RoleEmptyState } from '@abeta.dev/ui/role-empty-state';

export function BaseUiIsolatedLeafTypecheck() {
  return (
    <main>
      <AlertDialog>
        <AlertDialogTrigger>Delete</AlertDialogTrigger>
        <AlertDialogContent><AlertDialogTitle>Confirm</AlertDialogTitle></AlertDialogContent>
      </AlertDialog>
      <ContextMenu>
        <ContextMenuTrigger>Right click</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Copy</ContextMenuItem>
          <ContextMenuSeparator orientation="vertical" className={(s) => (s.orientation === 'vertical' ? 'w-px' : 'h-px')} />
        </ContextMenuContent>
      </ContextMenu>
      <DropdownMenu>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Edit</DropdownMenuItem>
          <DropdownMenuSeparator orientation="horizontal" className={(s) => (s.orientation === 'vertical' ? 'w-px' : 'h-px')} />
        </DropdownMenuContent>
      </DropdownMenu>
      <HoverCard>
        <HoverCardTrigger>@abeta</HoverCardTrigger>
        <HoverCardContent>Profile</HoverCardContent>
      </HoverCard>
      <Menubar>
        <MenubarMenu>
          <MenubarTrigger>File</MenubarTrigger>
          <MenubarContent>
            <MenubarItem>New</MenubarItem>
            <MenubarSeparator className={(s) => (s.orientation === 'vertical' ? 'w-px' : 'h-px')} />
          </MenubarContent>
        </MenubarMenu>
      </Menubar>
      <NavigationMenu>
        <NavigationMenuList>
          <NavigationMenuItem>
            <NavigationMenuLink href="#docs">Docs</NavigationMenuLink>
          </NavigationMenuItem>
        </NavigationMenuList>
      </NavigationMenu>
      <ScrollArea className="h-24">
        <div>Scroll</div>
        <ScrollBar />
      </ScrollArea>
      <SidebarProvider defaultOpen>
        <Sidebar>
          <SidebarContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton>Overview</SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarContent>
        </Sidebar>
      </SidebarProvider>
      <ConfirmDialog open={false} onOpenChange={() => {}} title="Delete?" onConfirm={() => {}} />
      <CreateEntityPanel open={false} onOpenChange={() => {}} title="Create">Body</CreateEntityPanel>
      <DiagnosticQuiz open={false} onOpenChange={() => {}} questions={[]} onComplete={() => {}} />
      <FilterSelect options={[{ value: 'all', label: 'All' }]} value="all" onChange={() => {}} />
      <LanguageToggle language="en" setLanguage={() => {}} />
      <PersonaDropdown personas={[{ id: 'admin', title: 'Admin' }]} activePersonaId="admin" onSelectPersona={() => {}} />
      <RoleEmptyState title="No records" />
    </main>
  );
}
`
  );

  run(tscBin, ['-p', 'tsconfig.json', '--noEmit', '--skipLibCheck', 'false'], talentStandaloneFixture);
  console.log('✅ Fixture 5 TypeScript passed: tsc --noEmit --skipLibCheck false succeeded across all 8 Base UI overlays + 7 Base UI composite leaves with ONLY @base-ui/react installed.');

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
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogTitle } from '@abeta.dev/ui/alert-dialog';
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from '@abeta.dev/ui/context-menu';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@abeta.dev/ui/dropdown-menu';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '@abeta.dev/ui/hover-card';
import { Menubar, MenubarMenu, MenubarTrigger, MenubarContent, MenubarItem } from '@abeta.dev/ui/menubar';
import { NavigationMenu, NavigationMenuList, NavigationMenuItem, NavigationMenuLink } from '@abeta.dev/ui/navigation-menu';
import { ScrollArea, ScrollBar } from '@abeta.dev/ui/scroll-area';
import { SidebarProvider, Sidebar, SidebarContent, SidebarMenu, SidebarMenuItem, SidebarMenuButton } from '@abeta.dev/ui/sidebar';
import { ConfirmDialog } from '@abeta.dev/ui/confirm-dialog';
import { CreateEntityPanel } from '@abeta.dev/ui/create-entity-panel';
import { DiagnosticQuiz as LeafDiagnosticQuiz } from '@abeta.dev/ui/diagnostic-quiz';
import { FilterSelect } from '@abeta.dev/ui/filter-select';
import { LanguageToggle } from '@abeta.dev/ui/language-toggle';
import { PersonaDropdown } from '@abeta.dev/ui/persona-dropdown';
import { RoleEmptyState } from '@abeta.dev/ui/role-empty-state';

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
    React.createElement(SalaryRangeDisplay, { min: 30, max: 45, currencySymbol: '₹', unit: 'L' }),
    React.createElement(AlertDialog, null, React.createElement(AlertDialogTrigger, null, 'Delete'), React.createElement(AlertDialogContent, null, React.createElement(AlertDialogTitle, null, 'Confirm'))),
    React.createElement(ContextMenu, null, React.createElement(ContextMenuTrigger, null, 'Right click'), React.createElement(ContextMenuContent, null, React.createElement(ContextMenuItem, null, 'Copy'))),
    React.createElement(DropdownMenu, null, React.createElement(DropdownMenuTrigger, null, 'Actions'), React.createElement(DropdownMenuContent, null, React.createElement(DropdownMenuItem, null, 'Edit'))),
    React.createElement(HoverCard, null, React.createElement(HoverCardTrigger, null, '@abeta'), React.createElement(HoverCardContent, null, 'Profile')),
    React.createElement(Menubar, null, React.createElement(MenubarMenu, null, React.createElement(MenubarTrigger, null, 'File'), React.createElement(MenubarContent, null, React.createElement(MenubarItem, null, 'New')))),
    React.createElement(NavigationMenu, null, React.createElement(NavigationMenuList, null, React.createElement(NavigationMenuItem, null, React.createElement(NavigationMenuLink, { href: '#docs' }, 'Docs')))),
    React.createElement(ScrollArea, { className: 'h-24' }, React.createElement('div', null, 'Scrollable Overlay Leaf'), React.createElement(ScrollBar, null)),
    React.createElement(SidebarProvider, { defaultOpen: true }, React.createElement(Sidebar, null, React.createElement(SidebarContent, null, React.createElement(SidebarMenu, null, React.createElement(SidebarMenuItem, null, React.createElement(SidebarMenuButton, null, 'Overview')))))),
    React.createElement(ConfirmDialog, { open: false, onOpenChange: () => {}, title: 'Confirm', onConfirm: () => {} }),
    React.createElement(CreateEntityPanel, { open: false, onOpenChange: () => {}, title: 'New Item' }, 'Body'),
    React.createElement(LeafDiagnosticQuiz, { open: false, onOpenChange: () => {}, questions: [], onComplete: () => {} }),
    React.createElement(FilterSelect, { options: [{ value: 'all', label: 'All Items' }], value: 'all', onChange: () => {} }),
    React.createElement(LanguageToggle, { language: 'en', setLanguage: () => {} }),
    React.createElement(PersonaDropdown, { personas: [{ id: 'admin', title: 'Workspace Admin' }], activePersonaId: 'admin', onSelectPersona: () => {} }),
    React.createElement(RoleEmptyState, { title: 'Empty Composite State' })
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
if (!html.includes('Standalone Talent Verification') || !html.includes('Ada Lovelace') || !html.includes('Candidate 1') || !html.includes('Scrollable Overlay Leaf') || !html.includes('Overview')) {
  throw new Error(\`Unexpected Fixture 5 Vite SSR output: \${html.slice(0, 300)}\`);
}
console.log('✅ Fixture 5 passed: standalone @abeta.dev/talent + all 8 Base UI overlay leaves (dropdown-menu, alert-dialog, context-menu, menubar, navigation-menu, hover-card, scroll-area, sidebar) vite build + SSR renderToString verified with ONLY @base-ui/react (zero sonner/input-otp/react-resizable-panels/Radix).');
`
  );
  run('node', ['verify-ssr.mjs'], talentStandaloneFixture);

  // ── Fixture 6: Dual-Surface Vite 8 + Tailwind CSS v4 + Subpath Internal SSO SPA ──
  runFixture6ViteTailwindSubpathSso(viteTailwindSubpathSsoFixture, {
    [corePackage.name]: coreTarball,
    [uiPackage.name]: uiTarball,
    [authPackage.name]: authTarball,
    [pushPackage.name]: pushTarball,
    [analyticsPackage.name]: analyticsTarball,
  });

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
  console.log(`✅ Packed external consumers verified all 9 tarballs across 6 fixtures: ${verifiedTarballs.join(', ')}.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
