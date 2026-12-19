#!/usr/bin/env node
/**
 * scripts/check-examples.mjs
 *
 * Automated Starter Template Verification Gate.
 *
 * Verifies every starter template under `examples/*`:
 * 1. Declares valid `@abeta.dev/*` dependencies in its `package.json` matching existing workspace packages.
 * 2. Every `@abeta.dev/*` JS/TS import specifier and CSS `@import` used in `examples/*`
 *    resolves to a real declared entry in the corresponding workspace `package.json` `exports` map.
 * 3. Every required & optional peer dependency actually imported by the compiled `dist/*` JS/DTS
 *    artifacts of each used `@abeta.dev/*` subpath (transitively across workspace packages) is
 *    explicitly declared in the example's `package.json` `dependencies`.
 * 4. Zero imports from deprecated `@abeta.dev/react-libs`.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const EXAMPLES_DIR = join(ROOT, 'examples');
const PACKAGES_DIR = join(ROOT, 'packages');

let hasError = false;

function pass(msg) {
  console.log(`✅ [EXAMPLES] ${msg}`);
}

function fail(msg) {
  console.error(`❌ [EXAMPLES] ${msg}`);
  hasError = true;
}

function toPackageName(specifier) {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0];
}

function loadWorkspaceExportMap() {
  const map = new Map();
  for (const dir of readdirSync(PACKAGES_DIR)) {
    const pkgJsonPath = join(PACKAGES_DIR, dir, 'package.json');
    if (!existsSync(pkgJsonPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    const exportMap = new Map();
    for (const [sub, target] of Object.entries(pkg.exports || {})) {
      const fullSpec = sub === '.' ? pkg.name : `${pkg.name}/${sub.slice(2)}`;
      exportMap.set(fullSpec, target);
    }
    map.set(pkg.name, { dir, pkg, exportKeys: new Set(exportMap.keys()), exportMap });
  }
  return map;
}

function extractBareSpecifiers(filePath) {
  if (!existsSync(filePath)) return [];
  const content = readFileSync(filePath, 'utf8');
  const found = new Set();
  const re = /(?:from\s+|import\s+|require\()['"]([^'"./][^'"]*)['"]/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    if (!m[1].startsWith('node:')) {
      found.add(m[1]);
    }
  }
  return [...found];
}

/**
 * Recursively collects all external peer packages imported by compiled JS/DTS files
 * for a given `@abeta.dev/*` export specifier.
 */
function collectRequiredPeersForSpecifier(spec, workspaceMap, visited = new Set(), peers = new Set()) {
  if (visited.has(spec)) return peers;
  visited.add(spec);

  const pkgName = toPackageName(spec);
  const ws = workspaceMap.get(pkgName);
  if (!ws) return peers;

  const target = ws.exportMap.get(spec);
  if (!target || typeof target === 'string') return peers;

  const pkgDir = join(PACKAGES_DIR, ws.dir);
  const directDeps = new Set(Object.keys(ws.pkg.dependencies || {}));
  const declaredPeers = new Set(Object.keys(ws.pkg.peerDependencies || {}));
  const candidateFiles = [target.import?.default, target.import?.types].filter(Boolean);

  for (const relOut of candidateFiles) {
    const absOut = join(pkgDir, relOut);
    if (!existsSync(absOut)) continue;
    for (const rawImport of extractBareSpecifiers(absOut)) {
      const importedPkg = toPackageName(rawImport);
      if (importedPkg === pkgName || directDeps.has(importedPkg)) continue;

      if (workspaceMap.has(importedPkg)) {
        if (declaredPeers.has(importedPkg)) {
          peers.add(importedPkg);
        }
        collectRequiredPeersForSpecifier(rawImport, workspaceMap, visited, peers);
      } else if (declaredPeers.has(importedPkg)) {
        peers.add(importedPkg);
      }
    }
  }

  return peers;
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry === 'dist') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walkFiles(full, out);
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx') || entry.endsWith('.css')) {
      out.push(full);
    }
  }
  return out;
}

function run() {
  console.log('🧪 Verifying Runnable Starter Templates (examples/*)...\n');

  if (!existsSync(EXAMPLES_DIR)) {
    fail('examples/ directory missing.');
    process.exit(1);
  }

  const workspaceMap = loadWorkspaceExportMap();
  const exampleDirs = readdirSync(EXAMPLES_DIR).filter((d) =>
    existsSync(join(EXAMPLES_DIR, d, 'package.json'))
  );

  if (exampleDirs.length === 0) {
    fail('No starter examples with package.json found under examples/.');
    process.exit(1);
  }

  let totalImportsVerified = 0;

  for (const exName of exampleDirs) {
    const exDir = join(EXAMPLES_DIR, exName);
    const exPkg = JSON.parse(readFileSync(join(exDir, 'package.json'), 'utf8'));
    const runtimeDeps = new Set(Object.keys(exPkg.dependencies || {}));
    const declaredDeps = new Set([
      ...runtimeDeps,
      ...Object.keys(exPkg.devDependencies || {}),
    ]);

    for (const dep of declaredDeps) {
      if (!dep.startsWith('@abeta.dev/')) continue;
      if (dep === '@abeta.dev/react-libs') {
        fail(`examples/${exName}/package.json depends on deprecated omnibus @abeta.dev/react-libs.`);
      } else if (!workspaceMap.has(dep)) {
        fail(`examples/${exName}/package.json references unknown workspace package "${dep}".`);
      }
    }

    const files = walkFiles(exDir);
    const importRe = /(?:from|@import|import)\s+['"](@abeta\.dev\/[^'"]+)['"]/g;
    const usedSpecs = new Set();

    for (const file of files) {
      const rel = relative(ROOT, file).replace(/\\/g, '/');
      const content = readFileSync(file, 'utf8');
      let m;
      while ((m = importRe.exec(content)) !== null) {
        const spec = m[1];
        const pkgName = toPackageName(spec);
        if (pkgName === '@abeta.dev/react-libs') {
          fail(`${rel} imports deprecated omnibus "${spec}".`);
          continue;
        }
        const ws = workspaceMap.get(pkgName);
        if (!ws) {
          fail(`${rel} imports unknown package "${pkgName}" (specifier "${spec}").`);
          continue;
        }
        if (!declaredDeps.has(pkgName)) {
          fail(`${rel} imports "${spec}" but "${pkgName}" is not listed in examples/${exName}/package.json.`);
          continue;
        }
        if (!ws.exportKeys.has(spec)) {
          fail(`${rel} imports undeclared subpath "${spec}". Valid exports for ${pkgName}: ${[...ws.exportKeys].join(', ')}`);
          continue;
        }
        usedSpecs.add(spec);
        totalImportsVerified++;
      }
    }

    // Verify every peer dependency required by the compiled dist/* outputs of used subpaths
    const missingPeers = new Set();
    for (const spec of usedSpecs) {
      const neededPeers = collectRequiredPeersForSpecifier(spec, workspaceMap);
      for (const peer of neededPeers) {
        if (!runtimeDeps.has(peer)) {
          missingPeers.add(`${peer} (required by ${spec})`);
        }
      }
    }
    if (missingPeers.size > 0) {
      fail(
        `examples/${exName}/package.json is missing required runtime peer dependencies: ${[...missingPeers].sort().join(', ')}`
      );
    } else {
      pass(
        `examples/${exName}: package.json deps, @abeta.dev/* specifiers, and compiled peer coverage verified.`
      );
    }
  }

  if (hasError) {
    console.error('\n❌ Starter Template Verification Gate failed!');
    process.exit(1);
  }
  console.log(`\n✨ Verified ${exampleDirs.length} starter templates (${totalImportsVerified} @abeta.dev/* import specifiers).`);
}

run();
