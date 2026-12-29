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
 * 5. Optional `--verify-build`: packs local workspace `@abeta.dev/*` tarballs into an isolated
 *    temp copy of `examples/vite-react-19`, runs `tsc --noEmit` and `vite build`, and asserts
 *    zero `MODULE_LEVEL_DIRECTIVE` warnings and zero `rollupOptions`/`rolldownOptions` conflicts.
 */

import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(process.cwd());
const EXAMPLES_DIR = join(ROOT, 'examples');
const PACKAGES_DIR = join(ROOT, 'packages');
const NPM_BIN = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const TSC_BIN = join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');
const VITE_BIN = join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite');
const TRANSITIVE_PACKED_DEPS = ['class-variance-authority', 'clsx', 'tailwind-merge'];

const DIRECTIVE_WARNING_RE =
  /MODULE_LEVEL_DIRECTIVE|Module level directives cause errors when bundled|module level directive/i;
const ROLLDOWN_CONFLICT_RE = /\brollupOptions\b|\brolldownOptions\b/i;
const EXPECTED_VITE_EXAMPLE_CSS_MARKERS = [
  ['@abeta.dev/ui/theme.css', '--primary'],
  ['@abeta.dev/ui/theme.css', 'hover-elevate'],
  ['@abeta.dev/ui/dist/leaves/dialog', 'backdrop-blur'],
  ['@abeta.dev/ui/dist/leaves/proof-of-work-certificate', 'print\\:shadow-none'],
  ['@abeta.dev/india/dist', 'text-\\[11px\\]'],
  ['@abeta.dev/ui/dist/leaves/pipeline-kanban', 'min-w-\\[280px\\]'],
  ['@abeta.dev/talent/dist', '-rotate-90'],
];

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

function validateDeclaredWorkspaceDeps(exName, declaredDeps, workspaceMap) {
  for (const dep of declaredDeps) {
    if (!dep.startsWith('@abeta.dev/')) continue;
    if (dep === '@abeta.dev/react-libs') {
      fail(`examples/${exName}/package.json depends on deprecated omnibus @abeta.dev/react-libs.`);
    } else if (!workspaceMap.has(dep)) {
      fail(`examples/${exName}/package.json references unknown workspace package "${dep}".`);
    }
  }
}

function scanExampleImports(exName, exDir, declaredDeps, workspaceMap) {
  const files = walkFiles(exDir);
  const importRe = /(?:from|@import|import)\s+['"](@abeta\.dev\/[^'"]+)['"]/g;
  const usedSpecs = new Set();
  let importsVerified = 0;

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
        fail(
          `${rel} imports undeclared subpath "${spec}". Valid exports for ${pkgName}: ${[...ws.exportKeys].join(', ')}`
        );
        continue;
      }
      usedSpecs.add(spec);
      importsVerified++;
    }
  }

  return { usedSpecs, importsVerified };
}

function verifyCompiledPeerCoverage(exName, usedSpecs, runtimeDeps, workspaceMap) {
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
    return;
  }
  pass(
    `examples/${exName}: package.json deps, @abeta.dev/* specifiers, and compiled peer coverage verified.`
  );
}

function verifyExampleStatic(exName, workspaceMap) {
  const exDir = join(EXAMPLES_DIR, exName);
  const exPkg = JSON.parse(readFileSync(join(exDir, 'package.json'), 'utf8'));
  const runtimeDeps = new Set(Object.keys(exPkg.dependencies || {}));
  const declaredDeps = new Set([
    ...runtimeDeps,
    ...Object.keys(exPkg.devDependencies || {}),
  ]);

  validateDeclaredWorkspaceDeps(exName, declaredDeps, workspaceMap);
  const { usedSpecs, importsVerified } = scanExampleImports(
    exName,
    exDir,
    declaredDeps,
    workspaceMap
  );
  verifyCompiledPeerCoverage(exName, usedSpecs, runtimeDeps, workspaceMap);
  return importsVerified;
}

function runCommandSync(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...process.env, CI: 'true' },
  });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return {
    status: result.status,
    error: result.error,
    stdout,
    stderr,
    combined: `${stdout}\n${stderr}`.trim(),
  };
}

function collectWorkspacePackagesForExample(exPkg, workspaceMap) {
  const queue = [
    ...Object.keys(exPkg.dependencies || {}),
    ...Object.keys(exPkg.devDependencies || {}),
  ].filter((name) => workspaceMap.has(name));
  const resolved = new Set();

  while (queue.length > 0) {
    const pkgName = queue.shift();
    if (!pkgName || resolved.has(pkgName)) continue;
    resolved.add(pkgName);
    const ws = workspaceMap.get(pkgName);
    if (!ws) continue;
    for (const dep of [
      ...Object.keys(ws.pkg.dependencies || {}),
      ...Object.keys(ws.pkg.peerDependencies || {}),
    ]) {
      if (workspaceMap.has(dep) && !resolved.has(dep)) {
        queue.push(dep);
      }
    }
  }

  return [...resolved].sort();
}

function packWorkspaceTarballs(pkgNames, workspaceMap, tarballsDir) {
  const tarballMap = {};
  for (const pkgName of pkgNames) {
    const ws = workspaceMap.get(pkgName);
    const pkgDir = join(PACKAGES_DIR, ws.dir);
    if (!existsSync(join(pkgDir, 'dist'))) {
      throw new Error(
        `Missing compiled dist/ for ${pkgName} (packages/${ws.dir}/dist). Run "npm run build:packages" first.`
      );
    }
    const res = runCommandSync(
      NPM_BIN,
      ['pack', '--ignore-scripts', '--json', '--pack-destination', tarballsDir],
      pkgDir
    );
    if (res.error || res.status !== 0) {
      throw new Error(`npm pack failed for ${pkgName}: ${res.error?.message || res.combined}`);
    }
    const parsed = JSON.parse(res.stdout);
    const filename = Array.isArray(parsed) ? parsed[0]?.filename : undefined;
    if (!filename) {
      throw new Error(`npm pack returned no tarball filename for ${pkgName}`);
    }
    tarballMap[pkgName] = join(tarballsDir, filename);
  }
  return tarballMap;
}

function unpackTarball(tarballPath, destDir) {
  mkdirSync(destDir, { recursive: true });
  const res = runCommandSync('tar', ['-xzf', tarballPath, '--strip-components=1', '-C', destDir], ROOT);
  if (res.error || res.status !== 0) {
    throw new Error(`tar extraction failed for ${tarballPath}: ${res.error?.message || res.combined}`);
  }
}

function linkWorkspaceDep(tempExampleDir, pkgName) {
  const srcPath = join(ROOT, 'node_modules', ...pkgName.split('/'));
  if (!existsSync(srcPath)) {
    throw new Error(`Required workspace dependency "${pkgName}" missing at ${srcPath}. Run "npm ci" first.`);
  }
  const destPath = join(tempExampleDir, 'node_modules', ...pkgName.split('/'));
  if (existsSync(destPath)) return;
  mkdirSync(dirname(destPath), { recursive: true });
  symlinkSync(srcPath, destPath, process.platform === 'win32' ? 'junction' : 'dir');
}

function installOfflineExampleDeps(tempExampleDir, exPkg, tarballPaths) {
  for (const [pkgName, tarballPath] of Object.entries(tarballPaths)) {
    unpackTarball(tarballPath, join(tempExampleDir, 'node_modules', ...pkgName.split('/')));
  }

  const declaredThirdPartyDeps = [
    ...Object.keys(exPkg.dependencies || {}),
    ...Object.keys(exPkg.devDependencies || {}),
  ].filter((dep) => !(dep in tarballPaths));

  const workspaceLinks = new Set([...TRANSITIVE_PACKED_DEPS, ...declaredThirdPartyDeps]);
  for (const dep of workspaceLinks) {
    linkWorkspaceDep(tempExampleDir, dep);
  }
}

function prepareTempExample(exDir, tempExampleDir, tarballPaths) {
  cpSync(exDir, tempExampleDir, {
    recursive: true,
    filter: (src) => {
      const rel = relative(exDir, src);
      if (!rel) return true;
      const relParts = rel.split(sep);
      return !relParts.includes('node_modules') && !relParts.includes('dist');
    },
  });

  const tarballFileMap = Object.fromEntries(
    Object.entries(tarballPaths).map(([pkgName, tarballPath]) => [pkgName, `file:${tarballPath}`])
  );
  const pkgJsonPath = join(tempExampleDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  for (const field of ['dependencies', 'devDependencies']) {
    if (!pkg[field]) continue;
    for (const [dep] of Object.entries(pkg[field])) {
      if (tarballFileMap[dep]) {
        pkg[field][dep] = tarballFileMap[dep];
      }
    }
  }
  pkg.overrides = { ...(pkg.overrides || {}), ...tarballFileMap };
  writeFileSync(pkgJsonPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

function verifyBuildDiagnostics(viteResult, tempExampleDir) {
  if (viteResult.error || viteResult.status !== 0) {
    fail(`examples/vite-react-19 vite build failed:\n${viteResult.error?.message || viteResult.combined}`);
    return;
  }

  const lines = viteResult.combined.split(/\r?\n/).filter(Boolean);
  const directiveWarnings = lines.filter((line) => DIRECTIVE_WARNING_RE.test(line));
  const conflictWarnings = lines.filter((line) => ROLLDOWN_CONFLICT_RE.test(line));

  if (directiveWarnings.length > 0) {
    fail(
      `examples/vite-react-19 vite build emitted MODULE_LEVEL_DIRECTIVE warnings:\n${directiveWarnings.join('\n')}`
    );
  }
  if (conflictWarnings.length > 0) {
    fail(
      `examples/vite-react-19 vite build emitted rollupOptions/rolldownOptions conflict warnings:\n${conflictWarnings.join('\n')}`
    );
  }

  const distDir = join(tempExampleDir, 'dist');
  const assetsDir = join(distDir, 'assets');
  const assets = existsSync(assetsDir) ? readdirSync(assetsDir) : [];
  const jsAssets = assets.filter((f) => f.endsWith('.js'));
  const cssAssets = assets.filter((f) => f.endsWith('.css'));

  if (!existsSync(join(distDir, 'index.html')) || jsAssets.length < 2 || cssAssets.length < 1) {
    fail(
      `examples/vite-react-19 dist/ output incomplete (js chunks=${jsAssets.length}, css assets=${cssAssets.length}).`
    );
    return;
  }

  const combinedCss = cssAssets.map((f) => readFileSync(join(assetsDir, f), 'utf8')).join('\n');
  const missingCssMarkers = EXPECTED_VITE_EXAMPLE_CSS_MARKERS.filter(
    ([, marker]) => !combinedCss.includes(marker)
  );
  if (missingCssMarkers.length > 0) {
    const formatted = missingCssMarkers.map(([src, marker]) => `${marker} (${src})`).join(', ');
    fail(`examples/vite-react-19 emitted CSS is missing required tokens/utilities: ${formatted}.`);
  }

  if (directiveWarnings.length === 0 && conflictWarnings.length === 0 && missingCssMarkers.length === 0) {
    pass(
      `examples/vite-react-19: offline packed-tarball tsc --noEmit + vite build succeeded (0 directive warnings, 0 rolldown/rollup conflicts, ${jsAssets.length} JS chunks, ${cssAssets.length} CSS asset with all ${EXPECTED_VITE_EXAMPLE_CSS_MARKERS.length} verified tokens/utilities).`
    );
  }
}

function verifyViteExampleBuild(workspaceMap) {
  const exDir = join(EXAMPLES_DIR, 'vite-react-19');
  const exPkg = JSON.parse(readFileSync(join(exDir, 'package.json'), 'utf8'));
  const requiredWorkspacePkgs = collectWorkspacePackagesForExample(exPkg, workspaceMap);
  const tempRoot = realpathSync(mkdtempSync(join(tmpdir(), 'abeta-check-examples-')));

  try {
    if (!existsSync(TSC_BIN) || !existsSync(VITE_BIN)) {
      throw new Error(`Missing workspace binaries (${TSC_BIN} / ${VITE_BIN}). Run "npm ci" first.`);
    }

    const tarballsDir = join(tempRoot, 'tarballs');
    const tempExampleDir = join(tempRoot, 'vite-react-19');
    mkdirSync(tarballsDir);

    const tarballPaths = packWorkspaceTarballs(requiredWorkspacePkgs, workspaceMap, tarballsDir);
    prepareTempExample(exDir, tempExampleDir, tarballPaths);
    installOfflineExampleDeps(tempExampleDir, exPkg, tarballPaths);

    const tscRes = runCommandSync(TSC_BIN, ['--noEmit'], tempExampleDir);
    if (tscRes.error || tscRes.status !== 0) {
      fail(`examples/vite-react-19 tsc --noEmit failed:\n${tscRes.error?.message || tscRes.combined}`);
      return;
    }

    const viteRes = runCommandSync(VITE_BIN, ['build'], tempExampleDir);
    verifyBuildDiagnostics(viteRes, tempExampleDir);
  } catch (err) {
    fail(`examples/vite-react-19 build verification error: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

function run() {
  const verifyBuild = process.argv.includes('--verify-build');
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
    totalImportsVerified += verifyExampleStatic(exName, workspaceMap);
  }

  if (verifyBuild && !hasError) {
    console.log('\n🔨 Running --verify-build (packed-tarball tsc + vite build on examples/vite-react-19)...');
    verifyViteExampleBuild(workspaceMap);
  }

  if (hasError) {
    console.error('\n❌ Starter Template Verification Gate failed!');
    process.exit(1);
  }
  console.log(
    `\n✨ Verified ${exampleDirs.length} starter templates (${totalImportsVerified} @abeta.dev/* import specifiers).`
  );
}

run();
