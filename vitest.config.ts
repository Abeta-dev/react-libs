import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const LEGACY_UI_DIR = 'src/components/ui';

/** Drops block and line comments so JSDoc text cannot look like code. */
function stripComments(source: string): string {
  let out = '';
  let index = 0;
  while (index < source.length) {
    const start = source.indexOf('/*', index);
    if (start === -1) {
      out += source.slice(index);
      break;
    }
    out += source.slice(index, start);
    const end = source.indexOf('*/', start + 2);
    index = end === -1 ? source.length : end + 2;
  }
  return out
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
}

/**
 * True when a legacy `src/components/ui` file only re-exports code from
 * `packages/<name>/src` and has no code of its own (no functions, arrows,
 * classes, JSX or hook calls). Anything else counts as an implementation.
 */
export function isPackageReexportShim(source: string): boolean {
  const code = stripComments(source);
  const reexportsPackage = /from\s+["'](?:\.\.\/)+packages\/[^"']+["']/.test(code);
  const hasOwnCode = /=>|\bfunction\b|\bclass\b|\breturn\b|<[A-Za-z]|\buse[A-Z]\w*\(/.test(code);
  return reexportsPackage && !hasOwnCode;
}

/**
 * Legacy `src/components/ui` files that are pure re-exports of `packages/*` code,
 * listed when Vitest starts so the list cannot go stale. They are excluded from
 * coverage because the code they point at is measured under `packages/*`; every
 * other file in that tree ships its own implementation and stays measured.
 */
export function listLegacyUiShims(root: string = rootDir): string[] {
  const shims: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') walk(full);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name) || /\.(?:test|stories)\.tsx?$/.test(entry.name) || entry.name.endsWith('.d.ts')) {
        continue;
      }
      if (isPackageReexportShim(fs.readFileSync(full, 'utf8'))) {
        shims.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };
  walk(path.join(root, LEGACY_UI_DIR));
  return shims.sort();
}

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@abeta\.dev\/core\/utils$/, replacement: path.resolve(rootDir, 'packages/core/src/utils.ts') },
      { find: /^@abeta\.dev\/core\/hooks$/, replacement: path.resolve(rootDir, 'packages/core/src/hooks/index.ts') },
      { find: /^@abeta\.dev\/core\/media$/, replacement: path.resolve(rootDir, 'packages/core/src/media/index.ts') },
      { find: /^@abeta\.dev\/core\/vite$/, replacement: path.resolve(rootDir, 'packages/core/src/vite.ts') },
      { find: /^@abeta\.dev\/core$/, replacement: path.resolve(rootDir, 'packages/core/src/index.ts') },
      { find: /^@abeta\.dev\/ui$/, replacement: path.resolve(rootDir, 'packages/ui/src/index.ts') },
      { find: /^@abeta\.dev\/ui\/utils$/, replacement: path.resolve(rootDir, 'packages/ui/src/utils.ts') },
      { find: /^@abeta\.dev\/ui\/hooks$/, replacement: path.resolve(rootDir, 'packages/ui/src/hooks/index.ts') },
      { find: /^@abeta\.dev\/ui\/card$/, replacement: path.resolve(rootDir, 'packages/ui/src/layout/card.tsx') },
      { find: /^@abeta\.dev\/ui\/badge$/, replacement: path.resolve(rootDir, 'packages/ui/src/data-display/badge.tsx') },
      { find: /^@abeta\.dev\/ui\/button$/, replacement: path.resolve(rootDir, 'packages/ui/src/forms/button.tsx') },
      { find: /^@abeta\.dev\/ui\/dialog$/, replacement: path.resolve(rootDir, 'packages/ui/src/overlays/dialog.tsx') },
      { find: /^@abeta\.dev\/ui\/proof-of-work-certificate$/, replacement: path.resolve(rootDir, 'packages/ui/src/data-display/proof-of-work-certificate.tsx') },
      { find: /^@abeta\.dev\/ui\/pipeline-kanban$/, replacement: path.resolve(rootDir, 'packages/ui/src/data-display/pipeline-kanban.tsx') },
      { find: /^@abeta\.dev\/auth\/core$/, replacement: path.resolve(rootDir, 'packages/auth/src/core/index.ts') },
      { find: /^@abeta\.dev\/auth\/impersonation-banner$/, replacement: path.resolve(rootDir, 'packages/auth/src/components/impersonation-banner.tsx') },
      { find: /^@abeta\.dev\/talent$/, replacement: path.resolve(rootDir, 'packages/talent/src/index.ts') },
      { find: /^@abeta\.dev\/analytics\/react$/, replacement: path.resolve(rootDir, 'packages/analytics/src/react/index.ts') },
      { find: /^@abeta\.dev\/analytics$/, replacement: path.resolve(rootDir, 'packages/analytics/src/index.ts') },
      { find: /^@abeta\.dev\/push\/react$/, replacement: path.resolve(rootDir, 'packages/push/src/react/index.ts') },
      { find: /^@abeta\.dev\/push$/, replacement: path.resolve(rootDir, 'packages/push/src/index.ts') },
      { find: /^@abeta\.dev\/india$/, replacement: path.resolve(rootDir, 'packages/india/src/index.ts') },
    ],
  },
  test: {
    globals: true,
    environment: 'jsdom',
    // Controlled worker concurrency matching standard 2-vCPU CI runners to prevent process contention
    maxWorkers: 2,
    testTimeout: 20000,
    hookTimeout: 20000,
    setupFiles: ['./src/test/setup.ts'],
    include: [
      'src/**/__tests__/**/*.test.{ts,tsx}',
      'src/**/*.test.{ts,tsx}',
      'packages/core/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/ui/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/india/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/talent/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/auth/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/analytics/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/push/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/mcp/src/**/__tests__/**/*.test.{ts,tsx}',
    ],
    exclude: [
      'src/**/*.stories.{ts,tsx}',
      'node_modules/**',
    ],
    coverage: {
      provider: 'v8',
      clean: false,
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: './coverage',
      // Measure the code that ships: every package's src tree plus the legacy
      // root tree. In src/components/ui only the pure re-exports of packages/*
      // are excluded (see listLegacyUiShims); its own implementations stay in.
      include: [
        'src/components/ui/**',
        'src/lib/**',
        'src/hooks/**',
        'src/india/**',
        'src/utils.ts',
        'packages/*/src/**',
      ],
      exclude: [
        'src/**/*.stories.{ts,tsx}',
        'src/stories/**',
        'src/test/**',
        'src/**/*.d.ts',
        'src/**/__tests__/**',
        'src/**/*.test.{ts,tsx}',
        ...listLegacyUiShims(),
        'packages/mcp/src/cli.ts',
        'packages/*/src/**/*.stories.{ts,tsx}',
        'packages/*/src/**/__tests__/**',
        'packages/*/src/**/*.test.{ts,tsx}',
        'packages/*/src/**/*.d.ts',
        '**/*.css',
        'node_modules/**',
      ],
      thresholds: {
        statements: 80,
        branches: 70,
        functions: 80,
        lines: 80,
      },
    },
  },
});