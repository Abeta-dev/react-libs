import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@abeta\.dev\/ui$/, replacement: path.resolve(rootDir, 'packages/ui/src/index.ts') },
      { find: /^@abeta\.dev\/ui\/utils$/, replacement: path.resolve(rootDir, 'packages/ui/src/utils.ts') },
      { find: /^@abeta\.dev\/ui\/hooks$/, replacement: path.resolve(rootDir, 'packages/ui/src/hooks/index.ts') },
      { find: /^@abeta\.dev\/ui\/card$/, replacement: path.resolve(rootDir, 'packages/ui/src/layout/card.tsx') },
      { find: /^@abeta\.dev\/ui\/badge$/, replacement: path.resolve(rootDir, 'packages/ui/src/data-display/badge.tsx') },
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
      'packages/ui/src/**/__tests__/**/*.test.{ts,tsx}',
      'packages/india/src/**/__tests__/**/*.test.{ts,tsx}',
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
      include: [
        'src/components/ui/**',
        'src/lib/**',
        'src/hooks/**',
        'src/india/**',
        'src/utils.ts',
        'packages/ui/src/data-display/rag-badge.tsx',
        'packages/ui/src/feedback/expiry-alert-strip.tsx',
        'packages/ui/src/feedback/network-status-banner.tsx',
        'packages/ui/src/feedback/error-boundary.tsx',
        'packages/ui/src/navigation/accessible-tab-bar.tsx',
        'packages/ui/src/overlays/responsive-dialog.tsx',
        'packages/ui/src/hooks/use-focus-trap.ts',
        'packages/ui/src/hooks/use-keyed-async-resource.ts',
        'packages/ui/src/hooks/use-mutation-action.ts',
        'packages/ui/src/hooks/use-offline-queue.ts',
        'packages/ui/src/lib/html.ts',
        'packages/ui/src/lib/url.ts',
        'packages/ui/src/lib/spreadsheet.ts',
        'packages/ui/src/lib/status-helpers.ts',
        'packages/ui/src/lib/xlsx-writer.ts',
        'packages/ui/src/lib/http.ts',
        'packages/ui/src/lib/offline-retry-queue.ts',
        'packages/ui/src/lib/print.ts',
        'packages/india/src/**',
        'packages/auth/src/**',
        'packages/analytics/src/**',
        'packages/push/src/**',
        'packages/mcp/src/**',
      ],
      exclude: [
        'src/**/*.stories.{ts,tsx}',
        'src/stories/**',
        'src/test/**',
        'src/**/*.d.ts',
        'packages/mcp/src/cli.ts',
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