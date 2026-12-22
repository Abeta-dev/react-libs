#!/usr/bin/env node
/**
 * check-exports.mjs
 *
 * Verifies:
 * 1. All UI components in src/components/ui/ are exported from src/index.ts (unless exempt).
 * 2. All India UI components in src/india/components/ are exported from src/india/react/index.ts.
 * 3. All India domain modules in src/india/ are exported from src/india/index.ts.
 * 4. Invariant: src/index.ts does NOT leak/re-export any India domain modules.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join, dirname, relative } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const UI_DIR = join(ROOT, 'src', 'components', 'ui');
const ENTRY_FILE = join(ROOT, 'src', 'index.ts');
const INDIA_DIR = join(ROOT, 'src', 'india');
const INDIA_ENTRY = join(INDIA_DIR, 'index.ts');
const INDIA_REACT_ENTRY = join(INDIA_DIR, 'react', 'index.ts');
const INDIA_COMPONENTS_DIR = join(INDIA_DIR, 'components');

function getFiles(dir, allFiles = []) {
  if (!existsSync(dir)) return allFiles;
  const files = readdirSync(dir);
  for (const file of files) {
    const name = join(dir, file);
    if (statSync(name).isDirectory()) {
      getFiles(name, allFiles);
    } else {
      if (file.endsWith('.tsx') && !file.endsWith('.test.tsx') && !file.endsWith('.stories.tsx')) {
        allFiles.push(name);
      }
    }
  }
  return allFiles;
}

const componentFiles = getFiles(UI_DIR);
const entryContent = readFileSync(ENTRY_FILE, 'utf8');

// Subpath exemptions (e.g. dedicated subpaths / client-only components)
const SUBPATH_EXEMPTIONS = ['components/ui/data-display/pdf-viewer'];

const missing = [];

for (const file of componentFiles) {
  const relPath = relative(join(ROOT, 'src'), file).replace(/\.tsx$/, '');
  const fileName = file.split('/').pop().replace(/\.tsx$/, '');
  
  if (SUBPATH_EXEMPTIONS.includes(relPath)) {
    continue;
  }
  
  // Check for export * from './path' or export { name } from './path' (must be active export, not comment)
  const exportPattern = new RegExp(`^\\s*export\\s+(?:\\*|\\{[^}]+\\})\\s+from\\s+['"]\\.\\/${relPath}['"]`, 'm');
  
  if (!exportPattern.test(entryContent)) {
    missing.push({
      file: relPath,
      name: fileName
    });
  }
}

if (missing.length > 0) {
  console.error('❌  MISSING UI EXPORTS FOUND');
  console.error('    The following components are defined but not exported from src/index.ts:\n');
  for (const m of missing) {
    console.error(`    - ${m.name} (${m.file}.tsx)`);
  }
  console.error('\n    Add them to src/index.ts to fix this error.');
  process.exit(1);
}

// ─── India React Component Exports ──────────────────────────────────────────
if (existsSync(INDIA_REACT_ENTRY) && existsSync(INDIA_COMPONENTS_DIR)) {
  const indiaReactContent = readFileSync(INDIA_REACT_ENTRY, 'utf8');
  const indiaComponents = getFiles(INDIA_COMPONENTS_DIR);
  const missingIndiaComponents = [];

  for (const file of indiaComponents) {
    const baseName = file.split('/').pop().replace(/\.tsx$/, '');
    const pattern = new RegExp(`^\\s*export\\s+.*from\\s+['"].*${baseName}['"]`, 'm');
    if (!pattern.test(indiaReactContent)) {
      missingIndiaComponents.push(baseName);
    }
  }

  if (missingIndiaComponents.length > 0) {
    console.error('❌  MISSING INDIA REACT EXPORTS FOUND');
    console.error('    The following components are missing from src/india/react/index.ts:\n');
    for (const name of missingIndiaComponents) {
      console.error(`    - ${name}`);
    }
    process.exit(1);
  }
}

// ─── India Pure Domain Exports ──────────────────────────────────────────────
if (existsSync(INDIA_ENTRY)) {
  const indiaContent = readFileSync(INDIA_ENTRY, 'utf8');
  const indiaModules = ['validators', 'tax', 'constants', 'locations'];
  for (const mod of indiaModules) {
    const pattern = new RegExp(`^\\s*export\\s+.*from\\s+['"]\\.\\/${mod}['"]`, 'm');
    if (!pattern.test(indiaContent)) {
      console.error(`❌  MISSING INDIA DOMAIN EXPORT: ${mod} is not exported in src/india/index.ts`);
      process.exit(1);
    }
  }
}

// ─── Domain Isolation Invariant ─────────────────────────────────────────────
if (/from\s+['"]\.\/india/i.test(entryContent)) {
  console.error('❌  DOMAIN LEAK: src/index.ts imports from ./india! Core must remain domain-neutral.');
  process.exit(1);
}

// ─── Analytics Client Isolation Invariant ──────────────────────────────────
if (/from\s+['"]\.\/lib\/analytics\/react/i.test(entryContent) || /from\s+['"]\.\/analytics\/react/i.test(entryContent)) {
  console.error('❌  CLIENT LEAK: src/index.ts must not import ./analytics/react! Analytics client must remain isolated.');
  process.exit(1);
}

const ANALYTICS_ENTRY = join(ROOT, 'src', 'lib', 'analytics', 'index.ts');
if (existsSync(ANALYTICS_ENTRY)) {
  const analyticsContent = readFileSync(ANALYTICS_ENTRY, 'utf8');
  if (/from\s+['"]\.\/react/i.test(analyticsContent)) {
    console.error('❌  BOUNDARY LEAK: src/lib/analytics/index.ts must not export ./react! Pure engine must be isolated from React.');
    process.exit(1);
  }
}

// ─── Scoped Monorepo Package Export Coverage (@abeta.dev/ui & @abeta.dev/india) ─
const PKG_UI_SRC = join(ROOT, 'packages', 'ui', 'src');
const PKG_UI_ENTRY = join(PKG_UI_SRC, 'index.ts');
const PKG_UI_MANIFEST = join(ROOT, 'packages', 'ui', 'package.json');
if (existsSync(PKG_UI_ENTRY)) {
  const pkgUiContent = readFileSync(PKG_UI_ENTRY, 'utf8');
  const pkgUiManifest = JSON.parse(readFileSync(PKG_UI_MANIFEST, 'utf8'));
  const pkgUiSubdirs = ['core', 'data-display', 'feedback', 'forms', 'layout', 'navigation', 'overlays'];
  // Heavy optional-peer, browser-worker, and standalone leaf-only modules isolated exclusively
  // to dedicated leaf subpaths so importing `@abeta.dev/ui` root stays free of heavy optional peers.
  const pkgUiLeafIsolated = {
    'core/calendar': './calendar',
    'core/date-range-picker': './date-range-picker',
    'data-display/carousel': './carousel',
    'data-display/chart': './chart',
    'data-display/pdf-canvas-viewer': './pdf-canvas',
    'data-display/pdf-controls': './pdf-canvas',
    'data-display/pdf-viewer': './pdf',
    'feedback/countdown-undo-toast': './countdown-undo-toast',
    'feedback/success-micro-interaction': './confetti',
    'forms/async-select': './async-select',
    'forms/chip': './chip',
    'forms/combobox': './combobox',
    'forms/form': './form',
    'forms/native-select': './native-select',
    'forms/range-slider': './range-slider',
    'overlays/command': './command',
    'overlays/drawer': './drawer',
    'overlays/info-tip': './info-tip',
  };
  const missingPkgUi = [];

  for (const [relMod, expectedSubpath] of Object.entries(pkgUiLeafIsolated)) {
    if (!pkgUiManifest.exports?.[expectedSubpath]) {
      console.error(`❌  ISOLATED OPTIONAL-PEER MODULE "${relMod}" is missing leaf export "${expectedSubpath}" in packages/ui/package.json!`);
      process.exit(1);
    }
  }

  for (const sub of pkgUiSubdirs) {
    const subFiles = getFiles(join(PKG_UI_SRC, sub));
    for (const file of subFiles) {
      const relPath = relative(PKG_UI_SRC, file).replace(/\.tsx$/, '');
      if (Object.prototype.hasOwnProperty.call(pkgUiLeafIsolated, relPath)) continue;
      const pattern = new RegExp(`^\\s*export\\s+(?:\\*|\\{[^}]+\\})\\s+from\\s+['"]\\.\\/${relPath}['"]`, 'm');
      if (!pattern.test(pkgUiContent)) {
        missingPkgUi.push(relPath);
      }
    }
  }

  if (missingPkgUi.length > 0) {
    console.error('❌  MISSING @abeta.dev/ui EXPORTS FOUND in packages/ui/src/index.ts:');
    for (const m of missingPkgUi) {
      console.error(`    - ${m}.tsx`);
    }
    process.exit(1);
  }
}

const PKG_INDIA_SRC = join(ROOT, 'packages', 'india', 'src');
const PKG_INDIA_ENTRY = join(PKG_INDIA_SRC, 'index.ts');
const PKG_INDIA_REACT_ENTRY = join(PKG_INDIA_SRC, 'react', 'index.ts');
if (existsSync(PKG_INDIA_ENTRY)) {
  const pkgIndiaContent = readFileSync(PKG_INDIA_ENTRY, 'utf8');
  for (const mod of ['validators', 'tax', 'constants', 'locations', 'whatsapp', 'upi']) {
    const pattern = new RegExp(`^\\s*export\\s+.*from\\s+['"]\\.\\/${mod}['"]`, 'm');
    if (!pattern.test(pkgIndiaContent)) {
      console.error(`❌  MISSING @abeta.dev/india DOMAIN EXPORT: ${mod} is not exported in packages/india/src/index.ts`);
      process.exit(1);
    }
  }
}
if (existsSync(PKG_INDIA_REACT_ENTRY)) {
  const pkgIndiaReactContent = readFileSync(PKG_INDIA_REACT_ENTRY, 'utf8');
  for (const file of getFiles(join(PKG_INDIA_SRC, 'components'))) {
    const baseName = file.split('/').pop().replace(/\.tsx$/, '');
    const pattern = new RegExp(`^\\s*export\\s+.*from\\s+['"].*${baseName}['"]`, 'm');
    if (!pattern.test(pkgIndiaReactContent)) {
      console.error(`❌  MISSING @abeta.dev/india/react EXPORT: ${baseName} is not exported in packages/india/src/react/index.ts`);
      process.exit(1);
    }
  }
}

console.log('✅  All UI components and scoped monorepo subpath exports are properly verified.');
process.exit(0);
