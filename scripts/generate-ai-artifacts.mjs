#!/usr/bin/env node
/**
 * scripts/generate-ai-artifacts.mjs
 *
 * Deterministically generates RAG-ready and Context-Graph-ready artifacts
 * published alongside Storybook on GitHub Pages (https://abeta-dev.github.io/react-libs/):
 *
 *   1. public/context-graph.json  — Typed JSON-LD / GraphRAG knowledge graph with stable URNs
 *                                   (packages -> subpaths -> exported symbols -> runtime boundaries
 *                                    -> peer dependencies -> deprecations -> ADRs -> skills -> examples).
 *   2. public/rag-chunks.jsonl    — Pre-chunked, URN-linked, SHA-256-stamped JSONL records ready for
 *                                   direct embedding into Pinecone, Weaviate, Qdrant, pgvector,
 *                                   LlamaIndex, LangChain, or GraphRAG pipelines.
 *   3. public/registry.json       — Compact machine-readable catalog of packages, subpaths, symbols,
 *                                   CSS delivery, skills, examples, deprecations, and AI endpoints.
 *
 * Usage:
 *   node scripts/generate-ai-artifacts.mjs          # Generate / update all 3 files
 *   node scripts/generate-ai-artifacts.mjs --check  # CI zero-drift verification mode
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const CHECK_MODE = process.argv.includes('--check');
const BASE_URL = 'https://abeta-dev.github.io/react-libs';
const REPO_BLOB_BASE = 'https://github.com/Abeta-dev/react-libs/blob/main';

const PACKAGE_DEFS = [
  {
    key: 'core',
    dir: 'packages/core',
    manifest: 'packages/core/package.json',
    readme: 'packages/core/README.md',
    skill: 'skills/react-libs-core/SKILL.md',
    role: 'Zero-bloat RSC/Node-safe utilities (cn, formatters, masking, HTML/URL sanitization, CWE-1236 CSV/XLSX, HTTP helpers, offline retry queue, platform/print) and SSR-hydration-safe pure React 18/19 hooks (./hooks) with zero Radix UI, Lucide, or optional-peer dependencies.',
    barrels: [
      { subpath: '.', file: 'packages/core/src/index.ts' },
      { subpath: './utils', file: 'packages/core/src/utils.ts' },
      { subpath: './hooks', file: 'packages/core/src/hooks/index.ts' },
      { subpath: './media', file: 'packages/core/src/media/index.ts' },
      { subpath: './vite', file: 'packages/core/src/vite.ts' },
    ],
  },
  {
    key: 'ui',
    dir: 'packages/ui',
    manifest: 'packages/ui/package.json',
    readme: 'packages/ui/README.md',
    skill: 'skills/react-libs-ui/SKILL.md',
    role: 'Primary accessible React 18/19 + Tailwind CSS v4 design system with zero @radix-ui/* dependencies and 100% leaf export parity: native zero-dependency core primitives (incl. ./toast) and a single optional @base-ui/react peer for floating overlays, menus, select, scroll-area, sidebar, and slider (zero heavy optional peers in root barrel, 99 zero-dependency leaf subpaths, isolated ./input-otp, ./resizable, ./sonner leaves so no consumer ever needs the root barrel), collision-free ./tokens-base.css adapter, dual CSS delivery, per-leaf dist/leaves/<leaf>/ Tailwind v4 @source isolation, CSP-safe sandboxed ./pdf & ./pdf-canvas viewers, flagship ./data-sheet Excel-like grid, ./utils & ./hooks Facades over @abeta.dev/core, and 132 standalone UI micro-bundles.',
    barrels: [
      { subpath: '.', file: 'packages/ui/src/index.ts' },
      { subpath: './utils', file: 'packages/ui/src/utils.ts' },
      { subpath: './hooks', file: 'packages/ui/src/hooks/index.ts' },
      { subpath: './pdf', file: 'packages/ui/src/data-display/pdf-viewer.tsx' },
      { subpath: './pdf-canvas', file: 'packages/ui/src/data-display/pdf-canvas-viewer.tsx' },
      { subpath: './hooks/use-toast', file: 'packages/ui/src/hooks/use-toast.ts' },
      { subpath: './button', file: 'packages/ui/src/forms/button.tsx' },
      { subpath: './dialog', file: 'packages/ui/src/overlays/dialog.tsx' },
      { subpath: './responsive-dialog', file: 'packages/ui/src/overlays/responsive-dialog.tsx' },
      { subpath: './accessible-tab-bar', file: 'packages/ui/src/navigation/accessible-tab-bar.tsx' },
      { subpath: './app-splash-screen', file: 'packages/ui/src/feedback/app-splash-screen.tsx' },
      { subpath: './error-boundary', file: 'packages/ui/src/feedback/error-boundary.tsx' },
      { subpath: './error-state', file: 'packages/ui/src/feedback/error-state.tsx' },
      { subpath: './empty-state', file: 'packages/ui/src/feedback/empty-state.tsx' },
      { subpath: './rag-badge', file: 'packages/ui/src/data-display/rag-badge.tsx' },
      { subpath: './switch', file: 'packages/ui/src/forms/switch.tsx' },
      { subpath: './tabs', file: 'packages/ui/src/navigation/tabs.tsx' },
      { subpath: './slider', file: 'packages/ui/src/forms/slider.tsx' },
      { subpath: './copy-button', file: 'packages/ui/src/feedback/copy-button.tsx' },
      { subpath: './install-pwa-banner', file: 'packages/ui/src/feedback/install-pwa-banner.tsx' },
      { subpath: './network-status-banner', file: 'packages/ui/src/feedback/network-status-banner.tsx' },
      { subpath: './expiry-alert-strip', file: 'packages/ui/src/feedback/expiry-alert-strip.tsx' },
      { subpath: './toast', file: 'packages/ui/src/feedback/toast.tsx' },
      { subpath: './field', file: 'packages/ui/src/forms/field.tsx' },
      { subpath: './input-group', file: 'packages/ui/src/forms/input-group.tsx' },
      { subpath: './range-inputs', file: 'packages/ui/src/forms/range-inputs.tsx' },
      { subpath: './range-slider', file: 'packages/ui/src/forms/range-slider.tsx' },
      { subpath: './data-sheet', file: 'packages/ui/src/data-sheet/index.ts' },
      { subpath: './info-tip', file: 'packages/ui/src/overlays/info-tip.tsx' },
      { subpath: './chip', file: 'packages/ui/src/forms/chip.tsx' },
      { subpath: './native-select', file: 'packages/ui/src/forms/native-select.tsx' },
      { subpath: './countdown-undo-toast', file: 'packages/ui/src/feedback/countdown-undo-toast.tsx' },
      { subpath: './card', file: 'packages/ui/src/layout/card.tsx' },
      { subpath: './badge', file: 'packages/ui/src/data-display/badge.tsx' },
      { subpath: './input', file: 'packages/ui/src/forms/input.tsx' },
      { subpath: './data-table', file: 'packages/ui/src/data-display/data-table.tsx' },
      { subpath: './table', file: 'packages/ui/src/data-display/table.tsx' },
      { subpath: './select', file: 'packages/ui/src/forms/select.tsx' },
      { subpath: './sheet', file: 'packages/ui/src/overlays/sheet.tsx' },
      { subpath: './popover', file: 'packages/ui/src/core/popover.tsx' },
      { subpath: './tooltip', file: 'packages/ui/src/overlays/tooltip.tsx' },
      { subpath: './command', file: 'packages/ui/src/overlays/command.tsx' },
      { subpath: './combobox', file: 'packages/ui/src/forms/combobox.tsx' },
      { subpath: './async-select', file: 'packages/ui/src/forms/async-select.tsx' },
      { subpath: './drawer', file: 'packages/ui/src/overlays/drawer.tsx' },
      { subpath: './calendar', file: 'packages/ui/src/core/calendar.tsx' },
      { subpath: './date-range-picker', file: 'packages/ui/src/core/date-range-picker.tsx' },
      { subpath: './chart', file: 'packages/ui/src/data-display/chart.tsx' },
      { subpath: './carousel', file: 'packages/ui/src/data-display/carousel.tsx' },
      { subpath: './form', file: 'packages/ui/src/forms/form.tsx' },
      { subpath: './confetti', file: 'packages/ui/src/feedback/success-micro-interaction.tsx' },
      { subpath: './mobile-bottom-nav', file: 'packages/ui/src/navigation/mobile-bottom-nav.tsx' },
      { subpath: './skeleton', file: 'packages/ui/src/feedback/skeleton.tsx' },
      { subpath: './label', file: 'packages/ui/src/forms/label.tsx' },
      { subpath: './textarea', file: 'packages/ui/src/forms/textarea.tsx' },
      { subpath: './country-picker', file: 'packages/ui/src/forms/country-picker.tsx' },
      { subpath: './percentage-split-editor', file: 'packages/ui/src/forms/percentage-split-editor.tsx' },
      { subpath: './async-combobox', file: 'packages/ui/src/forms/async-combobox.tsx' },
      { subpath: './delta-pill', file: 'packages/ui/src/data-display/delta-pill.tsx' },
      { subpath: './sparkline', file: 'packages/ui/src/data-display/sparkline.tsx' },
      { subpath: './device-frame', file: 'packages/ui/src/layout/device-frame.tsx' },
      { subpath: './markdown-inline', file: 'packages/ui/src/data-display/markdown-inline.tsx' },
      { subpath: './link-preview-card', file: 'packages/ui/src/data-display/link-preview-card.tsx' },
      { subpath: './composer-command-menu', file: 'packages/ui/src/overlays/composer-command-menu.tsx' },
      { subpath: './section-anchor-bar', file: 'packages/ui/src/navigation/section-anchor-bar.tsx' },
      { subpath: './accordion', file: 'packages/ui/src/data-display/accordion.tsx' },
      { subpath: './aspect-ratio', file: 'packages/ui/src/layout/aspect-ratio.tsx' },
      { subpath: './avatar', file: 'packages/ui/src/data-display/avatar.tsx' },
      { subpath: './breadcrumb', file: 'packages/ui/src/navigation/breadcrumb.tsx' },
      { subpath: './button-group', file: 'packages/ui/src/forms/button-group.tsx' },
      { subpath: './checkbox', file: 'packages/ui/src/forms/checkbox.tsx' },
      { subpath: './collapsible', file: 'packages/ui/src/data-display/collapsible.tsx' },
      { subpath: './item', file: 'packages/ui/src/core/item.tsx' },
      { subpath: './progress', file: 'packages/ui/src/feedback/progress.tsx' },
      { subpath: './radio-group', file: 'packages/ui/src/forms/radio-group.tsx' },
      { subpath: './separator', file: 'packages/ui/src/layout/separator.tsx' },
      { subpath: './toggle', file: 'packages/ui/src/forms/toggle.tsx' },
      { subpath: './toggle-group', file: 'packages/ui/src/forms/toggle-group.tsx' },
      { subpath: './alert-dialog', file: 'packages/ui/src/overlays/alert-dialog.tsx' },
      { subpath: './context-menu', file: 'packages/ui/src/overlays/context-menu.tsx' },
      { subpath: './dropdown-menu', file: 'packages/ui/src/overlays/dropdown-menu.tsx' },
      { subpath: './hover-card', file: 'packages/ui/src/overlays/hover-card.tsx' },
      { subpath: './menubar', file: 'packages/ui/src/navigation/menubar.tsx' },
      { subpath: './navigation-menu', file: 'packages/ui/src/navigation/navigation-menu.tsx' },
      { subpath: './scroll-area', file: 'packages/ui/src/layout/scroll-area.tsx' },
      { subpath: './sidebar', file: 'packages/ui/src/navigation/sidebar.tsx' },
      { subpath: './input-otp', file: 'packages/ui/src/forms/input-otp.tsx' },
      { subpath: './resizable', file: 'packages/ui/src/layout/resizable.tsx' },
      { subpath: './sonner', file: 'packages/ui/src/feedback/sonner.tsx' },
      { subpath: './confirm-dialog', file: 'packages/ui/src/overlays/confirm-dialog.tsx' },
      { subpath: './create-entity-panel', file: 'packages/ui/src/overlays/create-entity-panel.tsx' },
      { subpath: './diagnostic-quiz', file: 'packages/ui/src/overlays/diagnostic-quiz.tsx' },
      { subpath: './filter-select', file: 'packages/ui/src/forms/filter-select.tsx' },
      { subpath: './language-toggle', file: 'packages/ui/src/core/language-toggle.tsx' },
      { subpath: './persona-dropdown', file: 'packages/ui/src/navigation/persona-dropdown.tsx' },
      { subpath: './role-empty-state', file: 'packages/ui/src/feedback/role-empty-state.tsx' },
      { subpath: './active-filter-badge', file: 'packages/ui/src/data-display/ActiveFilterBadge.tsx' },
      { subpath: './alert', file: 'packages/ui/src/feedback/alert.tsx' },
      { subpath: './amount-summary-card', file: 'packages/ui/src/data-display/amount-summary-card.tsx' },
      { subpath: './banner', file: 'packages/ui/src/feedback/banner.tsx' },
      { subpath: './bilingual-tooltip', file: 'packages/ui/src/data-display/bilingual-tooltip.tsx' },
      { subpath: './detail-grid', file: 'packages/ui/src/layout/detail-grid.tsx' },
      { subpath: './empty', file: 'packages/ui/src/feedback/empty.tsx' },
      { subpath: './file-upload', file: 'packages/ui/src/forms/file-upload.tsx' },
      { subpath: './image-viewer', file: 'packages/ui/src/data-display/image-viewer.tsx' },
      { subpath: './info-list', file: 'packages/ui/src/data-display/info-list.tsx' },
      { subpath: './kbd', file: 'packages/ui/src/core/kbd.tsx' },
      { subpath: './kpi-card', file: 'packages/ui/src/data-display/kpi-card.tsx' },
      { subpath: './line-items-card', file: 'packages/ui/src/data-display/line-items-card.tsx' },
      { subpath: './loading-state', file: 'packages/ui/src/feedback/loading-state.tsx' },
      { subpath: './metric-ticker', file: 'packages/ui/src/data-display/metric-ticker.tsx' },
      { subpath: './multi-select', file: 'packages/ui/src/forms/multi-select.tsx' },
      { subpath: './onboarding-notice', file: 'packages/ui/src/feedback/onboarding-notice.tsx' },
      { subpath: './onboarding-panel', file: 'packages/ui/src/navigation/onboarding-panel.tsx' },
      { subpath: './page-header', file: 'packages/ui/src/layout/page-header.tsx' },
      { subpath: './pagination', file: 'packages/ui/src/navigation/pagination.tsx' },
      { subpath: './payment-ledger', file: 'packages/ui/src/data-display/payment-ledger.tsx' },
      { subpath: './progress-ring', file: 'packages/ui/src/feedback/progress-ring.tsx' },
      { subpath: './quota-card', file: 'packages/ui/src/data-display/quota-card.tsx' },
      { subpath: './reaction-bar', file: 'packages/ui/src/feedback/reaction-bar.tsx' },
      { subpath: './search-field', file: 'packages/ui/src/forms/search-field.tsx' },
      { subpath: './skill-tag-cloud', file: 'packages/ui/src/forms/skill-tag-cloud.tsx' },
      { subpath: './spinner', file: 'packages/ui/src/feedback/spinner.tsx' },
      { subpath: './status-badge', file: 'packages/ui/src/data-display/status-badge.tsx' },
      { subpath: './stepper', file: 'packages/ui/src/navigation/stepper.tsx' },
      { subpath: './timeline', file: 'packages/ui/src/data-display/timeline.tsx' },
      { subpath: './toaster', file: 'packages/ui/src/feedback/toaster.tsx' },
      { subpath: './typography', file: 'packages/ui/src/core/typography.tsx' },
      { subpath: './workspace-banner', file: 'packages/ui/src/feedback/workspace-banner.tsx' },
      { subpath: './checkpoint-runner', file: 'packages/ui/src/feedback/checkpoint-runner.tsx' },
      { subpath: './match-score-gauge', file: 'packages/ui/src/data-display/match-score-gauge.tsx' },
      { subpath: './pipeline-kanban', file: 'packages/ui/src/data-display/pipeline-kanban.tsx' },
      { subpath: './proof-of-work-card', file: 'packages/ui/src/data-display/proof-of-work-card.tsx' },
      { subpath: './proof-of-work-certificate', file: 'packages/ui/src/data-display/proof-of-work-certificate.tsx' },
      { subpath: './radar-sweep', file: 'packages/ui/src/data-display/radar-sweep.tsx' },
      { subpath: './salary-range-display', file: 'packages/ui/src/data-display/salary-range-display.tsx' },
    ],
  },
  {
    key: 'india',
    dir: 'packages/india',
    manifest: 'packages/india/package.json',
    readme: 'packages/india/README.md',
    skill: 'skills/react-libs-india/SKILL.md',
    role: 'Zero-bloat India statutory compliance engine (GSTIN, PAN, IFSC, FSSAI, Pincode, GST split, TDS, Lakhs/Crores, NPCI UPI URIs) with optional React FinTech standee cards.',
    barrels: [
      { subpath: '.', file: 'packages/india/src/index.ts' },
      { subpath: './react', file: 'packages/india/src/react/index.ts' },
      { subpath: './upi-qr', file: 'packages/india/src/upi-qr/index.tsx' },
    ],
  },
  {
    key: 'talent',
    dir: 'packages/talent',
    manifest: 'packages/talent/package.json',
    readme: 'packages/talent/README.md',
    skill: 'skills/react-libs-talent/SKILL.md',
    role: 'Talent assessment, verifiable credentials, print-optimized ProofOfWorkCertificate, CheckpointRunner, DiagnosticQuiz, and hiring pipeline UI.',
    barrels: [{ subpath: '.', file: 'packages/talent/src/index.ts' }],
  },
  {
    key: 'auth',
    dir: 'packages/auth',
    manifest: 'packages/auth/package.json',
    readme: 'packages/auth/README.md',
    skill: 'skills/react-libs-auth/SKILL.md',
    role: 'Security-first headless AuthClient (HttpOnly cookie refresh mutex, CSRF, cross-tab sync, createAuthenticatedFetch) plus React bindings and auth UI forms.',
    barrels: [
      { subpath: '.', file: 'packages/auth/src/index.ts' },
      { subpath: './core', file: 'packages/auth/src/core/index.ts' },
      { subpath: './react', file: 'packages/auth/src/react.ts' },
      { subpath: './impersonation-banner', file: 'packages/auth/src/components/impersonation-banner.tsx' },
      { subpath: './core/use-click-backpressure', file: 'packages/auth/src/core/use-click-backpressure.ts' },
    ],
  },
  {
    key: 'analytics',
    dir: 'packages/analytics',
    manifest: 'packages/analytics/package.json',
    readme: 'packages/analytics/README.md',
    skill: 'skills/react-libs-analytics/SKILL.md',
    role: 'Zero-bloat behavioral analytics engine with pluggable adapters (Console, HTTP, Google Analytics, Mixpanel), automatic PII sanitization, offline batching, and optional React 18/19 hooks.',
    barrels: [
      { subpath: '.', file: 'packages/analytics/src/index.ts' },
      { subpath: './react', file: 'packages/analytics/src/react/index.ts' },
    ],
  },
  {
    key: 'push',
    dir: 'packages/push',
    manifest: 'packages/push/package.json',
    readme: 'packages/push/README.md',
    skill: 'skills/react-libs-push/SKILL.md',
    role: 'Zero-dependency multi-platform Web Push (W3C VAPID RFC 8291/8292), isolated optional FCM Web adapter, Service Worker runtime, durable Notification Inbox + SSE hooks, and WCAG 2.2 AA React 18/19 push UI components.',
    barrels: [
      { subpath: '.', file: 'packages/push/src/index.ts' },
      { subpath: './fcm', file: 'packages/push/src/fcm/index.ts' },
      { subpath: './sw', file: 'packages/push/src/sw/index.ts' },
      { subpath: './react', file: 'packages/push/src/react/index.ts' },
    ],
  },
  {
    key: 'mcp',
    dir: 'packages/mcp',
    manifest: 'packages/mcp/package.json',
    readme: 'packages/mcp/README.md',
    skill: 'skills/react-libs-mcp/SKILL.md',
    role: 'Zero-dependency stdio Model Context Protocol (MCP) server and programmatic query SDK for live symbol lookup, RSC boundary checking, RAG search, and JSON-LD context graph traversal.',
    barrels: [{ subpath: '.', file: 'packages/mcp/src/index.ts' }],
  },
  {
    key: 'react-libs',
    dir: '.',
    manifest: 'package.json',
    readme: 'README.md',
    skill: 'skills/react-libs/SKILL.md',
    role: 'Legacy backward-compatible omnibus package re-exporting UI, India, Talent, Auth, and Analytics subpaths (deprecated for greenfield apps; scheduled sunset v1.0.0).',
    barrels: [
      { subpath: './analytics', file: 'src/lib/analytics/index.ts' },
      { subpath: './analytics/react', file: 'src/lib/analytics/react/index.ts' },
      { subpath: './utils', file: 'src/utils.ts' },
    ],
  },
];

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

function readJson(rel) {
  return JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
}

function inferSubpathRuntime(pkgName, subpath) {
  if (subpath.endsWith('.css')) return 'css';
  if (subpath === './pdf' || subpath === './pdf-canvas') return 'browser-worker-client';
  if (pkgName === '@abeta.dev/push' && subpath === './sw') return 'service-worker';
  if (
    subpath === './utils' ||
    subpath === './core' ||
    subpath === './analytics' ||
    (pkgName === '@abeta.dev/core' && (subpath === '.' || subpath === './utils' || subpath === './media' || subpath === './vite')) ||
    (pkgName === '@abeta.dev/india' && subpath === '.') ||
    (pkgName === '@abeta.dev/analytics' && subpath === '.') ||
    (pkgName === '@abeta.dev/push' && (subpath === '.' || subpath === './fcm')) ||
    (pkgName === '@abeta.dev/mcp' && subpath === '.') ||
    (pkgName === '@abeta.dev/react-libs' && subpath === './india')
  ) {
    return 'rsc-universal';
  }
  return 'client';
}

function extractExportedSymbols(relFile, visited = new Set()) {
  const abs = join(ROOT, relFile);
  if (!existsSync(abs) || visited.has(abs)) return [];
  visited.add(abs);
  const content = readFileSync(abs, 'utf8');
  const symbols = new Set();

  // Named re-exports: export { Foo, Bar as Baz, type Qux } from '...'
  const braceStartRe = /\bexport\s+\{|\bexport\s+type\s+\{/g;
  while (braceStartRe.exec(content) !== null) {
    const endIdx = content.indexOf('}', braceStartRe.lastIndex);
    if (endIdx === -1) break;
    const block = content.slice(braceStartRe.lastIndex, endIdx);
    braceStartRe.lastIndex = endIdx + 1;
    for (const part of block.split(',')) {
      const noLineComment = part.split('//')[0];
      const cleaned = noLineComment
        .replace(/\/\*[^*]*\*\//g, '')
        .trim()
        .replace(/^type\s+/, '')
        .trim();
      if (!cleaned) continue;
      const aliasParts = cleaned.split(/\s+as\s+/);
      const name = (aliasParts[1] || aliasParts[0]).trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
        symbols.add(name);
      }
    }
  }

  // Direct declarations: export function Foo / export const Foo / export class Foo
  let m;
  const declRe = /export\s+(?:async\s+function|function|const|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  while ((m = declRe.exec(content)) !== null) {
    symbols.add(m[1]);
  }

  // Star re-exports: export * from './validators' or Facade workspace re-exports '@abeta.dev/core*'
  const WORKSPACE_FACADE_MAP = {
    '@abeta.dev/core': 'packages/core/src/index.ts',
    '@abeta.dev/core/utils': 'packages/core/src/utils.ts',
    '@abeta.dev/core/hooks': 'packages/core/src/hooks/index.ts',
    '@abeta.dev/core/media': 'packages/core/src/media/index.ts',
  };
  const starRe = /export\s+\*\s+from\s+['"]([^'"]+)['"]/g;
  while ((m = starRe.exec(content)) !== null) {
    const spec = m[1];
    if (WORKSPACE_FACADE_MAP[spec]) {
      for (const sym of extractExportedSymbols(WORKSPACE_FACADE_MAP[spec], visited)) {
        symbols.add(sym);
      }
      continue;
    }
    if (!spec.startsWith('.')) continue;
    const dir = relFile.includes('/') ? relFile.slice(0, relFile.lastIndexOf('/')) : '.';
    const targetBase = join(dir, spec);
    for (const candidate of [`${targetBase}.ts`, `${targetBase}.tsx`, `${targetBase}/index.ts`, `${targetBase}/index.tsx`]) {
      if (existsSync(join(ROOT, candidate))) {
        for (const sym of extractExportedSymbols(candidate, visited)) {
          symbols.add(sym);
        }
        break;
      }
    }
  }

  return [...symbols].sort();
}

function parseFrontmatter(md) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (!fm) return {};
  const out = {};
  for (const line of fm[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    if (k && v) out[k] = v;
  }
  return out;
}

function splitMarkdownSections(md, minChars = 120) {
  const clean = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
  const lines = clean.split(/\r?\n/);
  const sections = [];
  let currentTitle = 'Overview';
  let buffer = [];

  for (const line of lines) {
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      const body = buffer.join('\n').trim();
      if (body.length >= minChars) {
        sections.push({ title: currentTitle, content: body });
      }
      currentTitle = h2[1].replace(/[`*_#]/g, '').trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  const tail = buffer.join('\n').trim();
  if (tail.length >= minChars) {
    sections.push({ title: currentTitle, content: tail });
  }
  return sections;
}

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

function buildArtifacts() {
  const rootPkg = readJson('package.json');
  const version = rootPkg.version;
  const deprecations = readJson('deprecations.json');

  const nodes = [];
  const edges = [];
  const nodeIds = new Set();
  const edgeKeys = new Set();

  function addNode(node) {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    nodes.push(node);
  }

  function addEdge(source, target, relation, metadata = {}) {
    const key = `${source}|${relation}|${target}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ source, target, relation, ...metadata });
  }

  const ecosystemUrn = 'urn:abeta:ecosystem:react-libs';
  addNode({
    id: ecosystemUrn,
    type: 'Ecosystem',
    label: '@abeta.dev React Ecosystem',
    version,
    homepage: `${BASE_URL}/`,
    repository: 'https://github.com/Abeta-dev/react-libs',
    aiEndpoints: {
      llmsTxt: `${BASE_URL}/llms.txt`,
      llmsFullTxt: `${BASE_URL}/llms-full.txt`,
      contextGraph: `${BASE_URL}/context-graph.json`,
      ragChunks: `${BASE_URL}/rag-chunks.jsonl`,
      registry: `${BASE_URL}/registry.json`,
    },
  });

  const registryPackages = [];
  const ragChunks = [];

  function pushChunk(chunk) {
    const content = chunk.content.trim();
    if (!content) return;
    ragChunks.push({
      id: chunk.id,
      urn: chunk.urn,
      version,
      package: chunk.package,
      subpath: chunk.subpath ?? null,
      runtime: chunk.runtime ?? 'documentation',
      category: chunk.category,
      title: chunk.title,
      url: chunk.url,
      source: chunk.source,
      symbols: chunk.symbols ?? [],
      content,
      sha256: sha256(`${chunk.id}|${version}|${content}`),
    });
  }

  // 1. Packages, Subpaths, Symbols, Peers, Skills
  for (const def of PACKAGE_DEFS) {
    const pkg = readJson(def.manifest);
    const pkgUrn = `urn:abeta:pkg:${pkg.name}`;
    const exportsMap = pkg.exports || {};
    const subpaths = [];
    const symbolMap = {};

    for (const barrel of def.barrels) {
      symbolMap[barrel.subpath] = extractExportedSymbols(barrel.file);
    }

    const peerMeta = pkg.peerDependenciesMeta || {};
    const peerDeps = Object.entries(pkg.peerDependencies || {}).map(([name, range]) => ({
      name,
      range,
      optional: Boolean(peerMeta[name]?.optional),
    }));

    addNode({
      id: pkgUrn,
      type: 'Package',
      name: pkg.name,
      version: pkg.version,
      deprecated: Boolean(pkg.deprecated),
      deprecationNotice: pkg.deprecated || null,
      description: pkg.description,
      role: def.role,
      directory: def.dir,
      keywords: pkg.keywords || [],
      engines: pkg.engines || {},
      npmUrl: `https://www.npmjs.com/package/${pkg.name}`,
      githubPackagesName: pkg.name.replace(/^@abeta\.dev\//, '@abeta-dev/'),
      docsUrl: `${REPO_BLOB_BASE}/${def.readme}`,
    });
    addEdge(ecosystemUrn, pkgUrn, 'contains_package');

    for (const [subpath, target] of Object.entries(exportsMap)) {
      const importPath = subpath === '.' ? pkg.name : `${pkg.name}/${subpath.slice(2)}`;
      const runtime = inferSubpathRuntime(pkg.name, subpath);
      const subpathUrn = `urn:abeta:subpath:${importPath}`;
      const exportedSymbols = symbolMap[subpath] || [];

      subpaths.push({
        subpath,
        importPath,
        runtime,
        useClientRequired: runtime === 'client' || runtime === 'browser-worker-client',
        rscSafe: runtime === 'rsc-universal',
        target,
        symbolCount: exportedSymbols.length,
        symbols: exportedSymbols,
      });

      addNode({
        id: subpathUrn,
        type: 'Subpath',
        package: pkg.name,
        subpath,
        importPath,
        runtime,
        rscSafe: runtime === 'rsc-universal',
        useClientRequired: runtime === 'client' || runtime === 'browser-worker-client',
        symbolCount: exportedSymbols.length,
      });
      addEdge(pkgUrn, subpathUrn, 'exports_subpath', { runtime });

      // Add high-signal exported symbols (value exports — uppercase components or camelCase API functions)
      const valueSymbols = exportedSymbols.filter(
        (s) => !s.endsWith('Props') && !s.endsWith('Options') && !s.endsWith('Result') && !s.endsWith('Config')
      );
      for (const sym of valueSymbols) {
        const symUrn = `urn:abeta:symbol:${pkg.name}:${sym}`;
        addNode({
          id: symUrn,
          type: 'Symbol',
          name: sym,
          package: pkg.name,
          importPath,
          runtime,
          rscSafe: runtime === 'rsc-universal',
        });
        addEdge(subpathUrn, symUrn, 'exports_symbol');
      }
    }

    // Internal @abeta.dev dependencies
    for (const [depName, range] of Object.entries(pkg.dependencies || {})) {
      if (depName.startsWith('@abeta.dev/')) {
        addEdge(pkgUrn, `urn:abeta:pkg:${depName}`, 'depends_on', { range });
      }
    }
    for (const peer of peerDeps) {
      if (peer.name.startsWith('@abeta.dev/')) {
        addEdge(pkgUrn, `urn:abeta:pkg:${peer.name}`, peer.optional ? 'optional_peer' : 'requires_peer', {
          range: peer.range,
        });
      }
    }

    // Portable Agent Skill node
    if (def.skill && existsSync(join(ROOT, def.skill))) {
      const skillRaw = readFileSync(join(ROOT, def.skill), 'utf8');
      const fm = parseFrontmatter(skillRaw);
      const skillUrn = `urn:abeta:skill:${fm.name || def.key}`;
      addNode({
        id: skillUrn,
        type: 'AgentSkill',
        name: fm.name || `react-libs-${def.key}`,
        description: fm.description || '',
        path: def.skill,
        url: `${REPO_BLOB_BASE}/${def.skill}`,
      });
      addEdge(skillUrn, pkgUrn, 'skill_covers');

      pushChunk({
        id: `skill-${slugify(fm.name || def.key)}`,
        urn: skillUrn,
        package: pkg.name,
        subpath: '.',
        runtime: 'documentation',
        category: 'agent-skill',
        title: `AI Agent Skill: ${fm.name || def.key}`,
        url: `${REPO_BLOB_BASE}/${def.skill}`,
        source: def.skill,
        symbols: Object.values(symbolMap).flat().slice(0, 40),
        content: skillRaw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim(),
      });
    }

    // Package overview + subpath contract chunk for RAG
    const subpathLines = subpaths.map(
      (s) =>
        `- \`${s.importPath}\` [runtime: ${s.runtime}, rscSafe: ${s.rscSafe}]${
          s.symbolCount > 0 ? ` — exports (${s.symbolCount}): ${s.symbols.slice(0, 20).join(', ')}${s.symbolCount > 20 ? ', ...' : ''}` : ''
        }`
    );
    pushChunk({
      id: `pkg-${def.key}-contract`,
      urn: pkgUrn,
      package: pkg.name,
      subpath: '.',
      runtime: pkg.name === '@abeta.dev/india' ? 'rsc-universal' : 'client',
      category: 'package-contract',
      title: `${pkg.name}@${pkg.version} — Package Contract, Subpaths & Runtime Boundaries`,
      url: `${REPO_BLOB_BASE}/${def.readme}`,
      source: def.manifest,
      symbols: Object.values(symbolMap).flat(),
      content: [
        `Package: ${pkg.name}@${pkg.version}`,
        `Role: ${def.role}`,
        pkg.deprecated ? `Deprecation Notice: ${pkg.deprecated}` : 'Status: Active modular scoped package',
        `Install: npm install ${pkg.name}`,
        `Peer Dependencies: ${peerDeps.map((p) => `${p.name}@${p.range}${p.optional ? ' (optional)' : ''}`).join(', ') || 'none'}`,
        '',
        'Exported Subpaths & Runtime Boundaries:',
        ...subpathLines,
      ].join('\n'),
    });

    // Chunk package README sections for rich recipe retrieval
    if (def.key !== 'react-libs' && existsSync(join(ROOT, def.readme))) {
      const readmeMd = readFileSync(join(ROOT, def.readme), 'utf8');
      for (const sec of splitMarkdownSections(readmeMd, 160)) {
        pushChunk({
          id: `readme-${def.key}-${slugify(sec.title)}`,
          urn: pkgUrn,
          package: pkg.name,
          subpath: '.',
          runtime: pkg.name === '@abeta.dev/india' ? 'rsc-universal' : 'client',
          category: 'package-guide',
          title: `${pkg.name} — ${sec.title}`,
          url: `${REPO_BLOB_BASE}/${def.readme}`,
          source: def.readme,
          symbols: Object.values(symbolMap).flat().slice(0, 25),
          content: sec.content.slice(0, 2800),
        });
      }
    }

    registryPackages.push({
      name: pkg.name,
      version: pkg.version,
      deprecated: Boolean(pkg.deprecated),
      description: pkg.description,
      role: def.role,
      directory: def.dir,
      npmUrl: `https://www.npmjs.com/package/${pkg.name}`,
      githubPackagesName: pkg.name.replace(/^@abeta\.dev\//, '@abeta-dev/'),
      docsUrl: `${REPO_BLOB_BASE}/${def.readme}`,
      skillPath: def.skill,
      peerDependencies: peerDeps,
      subpaths: subpaths.map((s) => ({
        subpath: s.subpath,
        importPath: s.importPath,
        runtime: s.runtime,
        useClientRequired: s.useClientRequired,
        rscSafe: s.rscSafe,
        symbolCount: s.symbolCount,
        symbols: s.symbols,
      })),
    });
  }

  // 2. Deprecation & Sunset Windows
  for (const dep of deprecations.entries || []) {
    const depUrn = `urn:abeta:deprecation:${dep.id}`;
    addNode({
      id: depUrn,
      type: 'DeprecationWindow',
      label: dep.symbol,
      scope: dep.scope,
      deprecatedSince: dep.deprecatedSince,
      removeIn: dep.removeIn,
      status: dep.status,
      replacement: dep.replacement,
      migrationDoc: `${REPO_BLOB_BASE}/${dep.migrationDoc}`,
    });
    addEdge(ecosystemUrn, depUrn, 'enforces_deprecation');
    if (dep.symbol === '@abeta.dev/react-libs') {
      addEdge('urn:abeta:pkg:@abeta.dev/react-libs', depUrn, 'has_deprecation_window');
      for (const targetPkg of [
        '@abeta.dev/ui',
        '@abeta.dev/india',
        '@abeta.dev/talent',
        '@abeta.dev/auth',
        '@abeta.dev/analytics',
      ]) {
        addEdge('urn:abeta:pkg:@abeta.dev/react-libs', `urn:abeta:pkg:${targetPkg}`, 'deprecated_in_favor_of', {
          removeIn: dep.removeIn,
        });
      }
    }
  }

  pushChunk({
    id: 'policy-deprecation-windows',
    urn: 'urn:abeta:deprecation:omnibus-react-libs-package',
    package: '@abeta.dev/react-libs',
    subpath: null,
    runtime: 'documentation',
    category: 'governance-policy',
    title: 'Strict Deprecation Windows & Sunset Policy',
    url: `${REPO_BLOB_BASE}/deprecations.json`,
    source: 'deprecations.json',
    symbols: (deprecations.entries || []).map((e) => e.symbol),
    content: [
      deprecations.policy?.description || '',
      '',
      ...(deprecations.entries || []).map(
        (e) =>
          `- ${e.symbol} [${e.scope}, status=${e.status}]: deprecated since v${e.deprecatedSince}, scheduled removal v${e.removeIn}. Replace with: ${e.replacement} (${e.migrationDoc}).`
      ),
    ].join('\n'),
  });

  // 3. Architecture Decision Records (ADRs)
  const adrDir = join(ROOT, 'docs', 'adr');
  const adrList = [];
  if (existsSync(adrDir)) {
    for (const file of readdirSync(adrDir).filter((f) => f.endsWith('.md')).sort()) {
      const rel = `docs/adr/${file}`;
      const raw = readFileSync(join(ROOT, rel), 'utf8');
      const titleMatch = /^#\s+(.+)$/m.exec(raw);
      const title = titleMatch ? titleMatch[1].trim() : basename(file, '.md');
      const idNum = file.slice(0, 4);
      const adrUrn = `urn:abeta:adr:${idNum}`;
      addNode({
        id: adrUrn,
        type: 'ADR',
        idNumber: idNum,
        title,
        path: rel,
        url: `${REPO_BLOB_BASE}/${rel}`,
      });
      addEdge(ecosystemUrn, adrUrn, 'governed_by_adr');
      adrList.push({ id: idNum, title, path: rel, url: `${REPO_BLOB_BASE}/${rel}` });

      pushChunk({
        id: `adr-${idNum}`,
        urn: adrUrn,
        package: '@abeta.dev/react-libs',
        subpath: null,
        runtime: 'documentation',
        category: 'adr',
        title,
        url: `${REPO_BLOB_BASE}/${rel}`,
        source: rel,
        symbols: [],
        content: raw.trim().slice(0, 3200),
      });
    }
  }

  // 3B. Architecture & Integration Recipes (docs/recipes/*.md)
  const recipesDir = join(ROOT, 'docs', 'recipes');
  const recipeList = [];
  if (existsSync(recipesDir)) {
    for (const file of readdirSync(recipesDir).filter((f) => f.endsWith('.md')).sort()) {
      const rel = `docs/recipes/${file}`;
      const raw = readFileSync(join(ROOT, rel), 'utf8');
      const titleMatch = /^#\s+(.+)$/m.exec(raw);
      const title = titleMatch ? titleMatch[1].trim() : basename(file, '.md');
      const slug = slugify(basename(file, '.md'));
      const recipeUrn = `urn:abeta:recipe:${slug}`;
      addNode({
        id: recipeUrn,
        type: 'Recipe',
        slug,
        title,
        path: rel,
        url: `${REPO_BLOB_BASE}/${rel}`,
      });
      addEdge(ecosystemUrn, recipeUrn, 'provides_recipe');
      if (slug === 'vite-and-dual-app-architecture') {
        for (const targetPkg of [
          '@abeta.dev/core',
          '@abeta.dev/ui',
          '@abeta.dev/auth',
          '@abeta.dev/push',
          '@abeta.dev/analytics',
        ]) {
          addEdge(recipeUrn, `urn:abeta:pkg:${targetPkg}`, 'demonstrates_package');
        }
      }
      recipeList.push({ slug, title, path: rel, url: `${REPO_BLOB_BASE}/${rel}` });

      for (const sec of splitMarkdownSections(raw, 140)) {
        pushChunk({
          id: `recipe-${slug}-${slugify(sec.title)}`,
          urn: recipeUrn,
          package: slug === 'vite-and-dual-app-architecture' ? '@abeta.dev/core' : '@abeta.dev/react-libs',
          subpath: slug === 'vite-and-dual-app-architecture' ? './vite' : null,
          runtime: 'documentation',
          category: 'architecture-recipe',
          title: `${title}: ${sec.title}`,
          url: `${REPO_BLOB_BASE}/${rel}`,
          source: rel,
          symbols:
            slug === 'vite-and-dual-app-architecture'
              ? ['abetaVitePlugin', 'SidebarProvider', 'VapidPushAdapter', 'FcmPushAdapter', 'PdfCanvasViewer', 'lazyWithRetry', 'createChunkRecoveryHandler']
              : [],
          content: sec.content.slice(0, 3000),
        });
      }
    }
  }

  // 4. Runnable Starter Examples
  const examples = [
    {
      id: 'nextjs-app-router',
      path: 'examples/nextjs-app-router',
      readme: 'examples/nextjs-app-router/README.md',
      title: 'Next.js App Router + Tailwind CSS v4 Starter',
      packages: ['@abeta.dev/core', '@abeta.dev/ui', '@abeta.dev/india'],
    },
    {
      id: 'vite-react-19',
      path: 'examples/vite-react-19',
      readme: 'examples/vite-react-19/README.md',
      title: 'Vite + React 19 Starter (@abeta.dev/*, Tailwind CSS v4 + Vite 6/7/8)',
      packages: ['@abeta.dev/core', '@abeta.dev/ui', '@abeta.dev/india', '@abeta.dev/talent'],
    },
  ];

  for (const ex of examples) {
    const exUrn = `urn:abeta:example:${ex.id}`;
    addNode({
      id: exUrn,
      type: 'StarterExample',
      title: ex.title,
      path: ex.path,
      url: `${REPO_BLOB_BASE}/${ex.path}`,
      packages: ex.packages,
    });
    addEdge(ecosystemUrn, exUrn, 'provides_example');
    for (const pkgName of ex.packages) {
      addEdge(exUrn, `urn:abeta:pkg:${pkgName}`, 'demonstrates_package');
    }
    if (existsSync(join(ROOT, ex.readme))) {
      pushChunk({
        id: `example-${ex.id}`,
        urn: exUrn,
        package: ex.packages[0],
        subpath: null,
        runtime: 'example',
        category: 'starter-template',
        title: ex.title,
        url: `${REPO_BLOB_BASE}/${ex.readme}`,
        source: ex.readme,
        symbols: [],
        content: readFileSync(join(ROOT, ex.readme), 'utf8').trim(),
      });
    }
  }

  // 5. Curated full reference chunks from public/llms-full.txt (verified TypeScript recipes + pitfalls)
  const llmsFullPath = join(ROOT, 'public', 'llms-full.txt');
  if (existsSync(llmsFullPath)) {
    const llmsFull = readFileSync(llmsFullPath, 'utf8');
    for (const sec of splitMarkdownSections(llmsFull, 160)) {
      const lower = sec.title.toLowerCase();
      let pkg = '@abeta.dev/react-libs';
      let urn = ecosystemUrn;
      let runtime = 'documentation';
      if (lower.includes('india')) {
        pkg = '@abeta.dev/india';
        urn = 'urn:abeta:pkg:@abeta.dev/india';
        runtime = 'rsc-universal';
      } else if (lower.includes('auth')) {
        pkg = '@abeta.dev/auth';
        urn = 'urn:abeta:pkg:@abeta.dev/auth';
        runtime = 'rsc-universal';
      } else if (lower.includes('talent')) {
        pkg = '@abeta.dev/talent';
        urn = 'urn:abeta:pkg:@abeta.dev/talent';
        runtime = 'client';
      } else if (lower.includes('ui') || lower.includes('css') || lower.includes('theme') || lower.includes('token')) {
        pkg = '@abeta.dev/ui';
        urn = 'urn:abeta:pkg:@abeta.dev/ui';
        runtime = 'client';
      }
      pushChunk({
        id: `llms-full-${slugify(sec.title)}`,
        urn,
        package: pkg,
        subpath: null,
        runtime,
        category: 'verified-recipe',
        title: `Verified Reference: ${sec.title}`,
        url: `${BASE_URL}/llms-full.txt`,
        source: 'public/llms-full.txt',
        symbols: [],
        content: sec.content.slice(0, 3200),
      });
    }
  }

  // 6. Mandatory Grounding Chain Docs (AGENTS.md -> architecture -> flows -> patterns)
  const groundingDocs = [
    {
      step: 1,
      id: 'urn:abeta:doc:agents',
      path: 'AGENTS.md',
      title: 'Agent Handbook & Mandatory Grounding Protocol',
      category: 'grounding-protocol',
      chunk: false,
    },
    {
      step: 2,
      id: 'urn:abeta:doc:architecture',
      path: 'docs/architecture.md',
      title: 'System Architecture & Package Boundaries',
      category: 'architecture',
      chunk: true,
    },
    {
      step: 3,
      id: 'urn:abeta:doc:flows',
      path: 'docs/flows.md',
      title: 'End-to-End Runtime, Build & Governance Flows',
      category: 'flow',
      chunk: true,
    },
    {
      step: 4,
      id: 'urn:abeta:doc:patterns',
      path: 'docs/patterns.md',
      title: 'Engineering Patterns & Guardrails',
      category: 'pattern',
      chunk: true,
    },
  ];

  for (let i = 0; i < groundingDocs.length; i++) {
    const doc = groundingDocs[i];
    if (!existsSync(join(ROOT, doc.path))) continue;
    addNode({
      id: doc.id,
      type: 'GroundingDoc',
      groundingOrder: doc.step,
      title: doc.title,
      path: doc.path,
      url: `${REPO_BLOB_BASE}/${doc.path}`,
    });
    addEdge(ecosystemUrn, doc.id, 'requires_grounding_doc', { order: doc.step });
    if (i > 0) {
      addEdge(groundingDocs[i - 1].id, doc.id, 'next_grounding_step', { order: doc.step });
    }
    if (doc.chunk) {
      const raw = readFileSync(join(ROOT, doc.path), 'utf8');
      for (const sec of splitMarkdownSections(raw, 140)) {
        pushChunk({
          id: `${slugify(doc.path)}-${slugify(sec.title)}`,
          urn: doc.id,
          package: '@abeta.dev/react-libs',
          subpath: null,
          runtime: 'documentation',
          category: doc.category,
          title: `${doc.title}: ${sec.title}`,
          url: `${REPO_BLOB_BASE}/${doc.path}`,
          source: doc.path,
          symbols: [],
          content: sec.content.slice(0, 2800),
        });
      }
    }
  }
  addEdge('urn:abeta:doc:patterns', ecosystemUrn, 'next_grounding_step', {
    order: 5,
    note: 'Resolve CodeGraph / MCP symbols next, then perform source reads only for verification.',
  });

  // 7. Product truth & Design tokens chunks
  for (const [docFile, cat, titlePrefix, targetUrn] of [
    ['PRODUCT.md', 'product-truth', 'Product Truth', ecosystemUrn],
    ['DESIGN.md', 'design-system', 'Design System Tokens', 'urn:abeta:pkg:@abeta.dev/ui'],
  ]) {
    const abs = join(ROOT, docFile);
    if (!existsSync(abs)) continue;
    const raw = readFileSync(abs, 'utf8');
    for (const sec of splitMarkdownSections(raw, 180)) {
      pushChunk({
        id: `${slugify(docFile)}-${slugify(sec.title)}`,
        urn: targetUrn,
        package: docFile === 'DESIGN.md' ? '@abeta.dev/ui' : '@abeta.dev/react-libs',
        subpath: docFile === 'DESIGN.md' ? './theme.css' : null,
        runtime: 'documentation',
        category: cat,
        title: `${titlePrefix}: ${sec.title}`,
        url: `${REPO_BLOB_BASE}/${docFile}`,
        source: docFile,
        symbols: [],
        content: sec.content.slice(0, 2800),
      });
    }
  }

  // Deduplicate chunk IDs deterministically
  const seenChunkIds = new Set();
  const dedupedChunks = [];
  for (const ch of ragChunks) {
    let id = ch.id;
    let n = 2;
    while (seenChunkIds.has(id)) {
      id = `${ch.id}-${n++}`;
    }
    seenChunkIds.add(id);
    dedupedChunks.push({ ...ch, id });
  }

  const groundingOrder = [
    'AGENTS.md',
    'docs/architecture.md',
    'docs/flows.md',
    'docs/patterns.md',
    'CodeGraph / @abeta.dev/mcp symbols (public/context-graph.json, graphify-out/graph.json)',
    'source reads only for verification',
  ];

  const contextGraph = {
    '@context': {
      abeta: 'https://abeta-dev.github.io/react-libs/vocab#',
      id: '@id',
      type: '@type',
      urn: 'abeta:urn',
      importPath: 'abeta:importPath',
      runtime: 'abeta:runtime',
      rscSafe: 'abeta:rscSafe',
      removeIn: 'abeta:removeIn',
    },
    schemaVersion: '1.0.0',
    version,
    baseUrl: BASE_URL,
    repository: 'https://github.com/Abeta-dev/react-libs',
    howToConnect: {
      ragChunksUrl: `${BASE_URL}/rag-chunks.jsonl`,
      llmsTxtUrl: `${BASE_URL}/llms.txt`,
      llmsFullTxtUrl: `${BASE_URL}/llms-full.txt`,
      registryUrl: `${BASE_URL}/registry.json`,
      groundingOrder,
      joinKey: 'Join external app import specifiers (e.g. "@abeta.dev/ui/button", "@abeta.dev/india", "@abeta.dev/auth/core") directly to node.importPath or URN "urn:abeta:subpath:<importPath>" and "urn:abeta:symbol:<package>:<symbol>".',
    },
    stats: {
      packages: registryPackages.length,
      nodes: nodes.length,
      edges: edges.length,
      ragChunks: dedupedChunks.length,
      deprecations: (deprecations.entries || []).length,
      adrs: adrList.length,
      recipes: recipeList.length,
      groundingDocs: groundingDocs.length,
    },
    nodes,
    edges,
  };

  const registry = {
    schemaVersion: '1.0.0',
    version,
    homepage: `${BASE_URL}/`,
    repository: 'https://github.com/Abeta-dev/react-libs',
    groundingOrder,
    aiEndpoints: {
      llmsTxt: `${BASE_URL}/llms.txt`,
      llmsFullTxt: `${BASE_URL}/llms-full.txt`,
      contextGraph: `${BASE_URL}/context-graph.json`,
      ragChunks: `${BASE_URL}/rag-chunks.jsonl`,
      registry: `${BASE_URL}/registry.json`,
    },
    packages: registryPackages,
    deprecations: deprecations.entries || [],
    adrs: adrList,
    recipes: recipeList,
    examples: examples.map(({ id, title, path, packages }) => ({
      id,
      title,
      path,
      url: `${REPO_BLOB_BASE}/${path}`,
      packages,
    })),
  };

  const files = [
    {
      rel: 'public/context-graph.json',
      content: JSON.stringify(contextGraph, null, 2) + '\n',
    },
    {
      rel: 'public/rag-chunks.jsonl',
      content: dedupedChunks.map((c) => JSON.stringify(c)).join('\n') + '\n',
    },
    {
      rel: 'public/registry.json',
      content: JSON.stringify(registry, null, 2) + '\n',
    },
  ];

  return { files, stats: contextGraph.stats };
}

function main() {
  const { files, stats } = buildArtifacts();

  if (CHECK_MODE) {
    let drifted = false;
    for (const f of files) {
      const abs = join(ROOT, f.rel);
      if (!existsSync(abs)) {
        console.error(`❌ [AI-ARTIFACTS] Missing generated file: ${f.rel}. Run "npm run generate:ai-artifacts".`);
        drifted = true;
        continue;
      }
      const existing = readFileSync(abs, 'utf8');
      if (existing !== f.content) {
        console.error(`❌ [AI-ARTIFACTS] ${f.rel} is out of date with repository state. Run "npm run generate:ai-artifacts".`);
        drifted = true;
      } else {
        console.log(`✅ [AI-ARTIFACTS] ${f.rel} is synchronized (sha256:${sha256(f.content)})`);
      }
    }
    if (drifted) process.exit(1);
    console.log(
      `✨ All AI / RAG / Context-Graph artifacts verified zero-drift (${stats.nodes} nodes, ${stats.edges} edges, ${stats.ragChunks} RAG chunks).`
    );
    process.exit(0);
  }

  for (const f of files) {
    writeFileSync(join(ROOT, f.rel), f.content, 'utf8');
    console.log(`📝 Generated ${f.rel} (${(Buffer.byteLength(f.content, 'utf8') / 1024).toFixed(1)} KB, sha256:${sha256(f.content)})`);
  }
  console.log(
    `\n✨ Generated AI / RAG / Context-Graph artifacts: ${stats.packages} packages, ${stats.nodes} graph nodes, ${stats.edges} edges, ${stats.ragChunks} pre-chunked RAG records.`
  );
}

main();
