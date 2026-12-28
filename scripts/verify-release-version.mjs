#!/usr/bin/env node
/**
 * Verify immutable release metadata for both published packages.
 *
 * The root package must name an exact @abeta.dev/auth workspace version so its
 * tarball can only be published after that matching auth artifact is available.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.cwd());
const uiCoreOnly = process.argv.includes('--ui-core-only');

function parseNonNegativeInt(part) {
  if (!part || part.length > 10) return null;
  for (let i = 0; i < part.length; i += 1) {
    const code = part.charCodeAt(i);
    if (code < 48 || code > 57) return null;
  }
  return Number(part);
}

function parseSemver(version) {
  const trimmed = String(version).trim();
  const core = trimmed.split('-')[0] ?? '';
  const parts = core.split('.');
  if (parts.length !== 3) return null;
  const nums = parts.map(parseNonNegativeInt);
  if (nums.some((n) => n === null)) return null;
  return nums;
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

const COMPARATOR_OPS = ['>=', '<=', '>', '<', '^', '='];

function satisfiesComparator(ver, comp) {
  const trimmed = comp.trim();
  if (!trimmed) return false;
  let op = '=';
  let rawVer = trimmed;
  for (const candidate of COMPARATOR_OPS) {
    if (trimmed.startsWith(candidate)) {
      op = candidate;
      rawVer = trimmed.slice(candidate.length);
      break;
    }
  }
  const target = parseSemver(rawVer);
  if (!target) return false;
  const cmp = compareSemver(ver, target);
  if (op === '=') return cmp === 0;
  if (op === '>=') return cmp >= 0;
  if (op === '<=') return cmp <= 0;
  if (op === '>') return cmp > 0;
  if (op === '<') return cmp < 0;
  if (op === '^') {
    if (cmp < 0) return false;
    if (target[0] > 0) return ver[0] === target[0];
    if (target[1] > 0) return ver[0] === 0 && ver[1] === target[1];
    return ver[0] === 0 && ver[1] === 0 && ver[2] === target[2];
  }
  return false;
}

function satisfiesRange(version, range) {
  const parsed = parseSemver(version);
  if (!parsed || typeof range !== 'string' || !range.trim()) return false;
  const parts = range.trim().split(/\s+/);
  return parts.length > 0 && parts.every((part) => satisfiesComparator(parsed, part));
}

function verifyInternalRange(manifest, section, name, range, lockstepVersion) {
  if (typeof range !== 'string' || !range.trim()) {
    fail(`${manifest} ${section}['${name}'] must declare a non-empty SemVer range.`);
  }
  const trimmed = range.trim();
  if (trimmed.includes('||')) {
    fail(
      `${manifest} ${section}['${name}']="${range}" must not use '||' union ranges that can pull older sibling versions.`
    );
  }
  if (section === 'dependencies' && trimmed === lockstepVersion) {
    return;
  }
  const floorMatch = /^>=\s*v?(\d+\.\d+\.\d+)(?:\s|$)/.exec(trimmed);
  if (floorMatch?.[1] !== lockstepVersion) {
    fail(
      `${manifest} ${section}['${name}']="${range}" must start at the lockstep version (>=${lockstepVersion} <0.MINOR+1.0 while on 0.x).`
    );
  }
  if (!satisfiesRange(lockstepVersion, trimmed)) {
    fail(`${manifest} ${section}['${name}']="${range}" does not satisfy ${lockstepVersion}.`);
  }
  // While on 0.x every minor release may break, so a sibling range must not
  // admit the next minor (e.g. ui 0.42 must not accept core 0.43).
  const [major, minor] = lockstepVersion.split('.').map(Number);
  if (major === 0) {
    const expectedUpper = `<0.${minor + 1}.0`;
    if (!trimmed.split(/\s+/).includes(expectedUpper)) {
      fail(
        `${manifest} ${section}['${name}']="${range}" must cap at the next 0.x minor (>=${lockstepVersion} ${expectedUpper}).`
      );
    }
  }
}

function verifyUiCoreCompatibility() {
  const corePackage = readJson('packages/core/package.json');
  const uiPackage = readJson('packages/ui/package.json');
  const section = uiPackage.dependencies?.[corePackage.name]
    ? 'dependencies'
    : 'peerDependencies';
  const range =
    uiPackage.dependencies?.[corePackage.name] ??
    uiPackage.peerDependencies?.[corePackage.name];
  if (!range) {
    fail(
      `${uiPackage.name} must declare ${corePackage.name} in dependencies or peerDependencies.`
    );
  }
  verifyInternalRange('packages/ui/package.json', section, corePackage.name, range, corePackage.version);
  console.log(
    `✅ ${uiPackage.name}@${uiPackage.version} ${section}['${corePackage.name}']="${range}" satisfies lockstep ${corePackage.version}.`
  );
}

/**
 * Internal `@abeta.dev/*` dependency/peer ranges must start at the current lockstep version.
 * A stale floor (e.g. ui 0.41 declaring core >=0.31.0) lets npm install an older
 * sibling that lacks symbols the newer package imports, so the app fails at import.
 */
function verifyInternalPeerFloors(manifests, lockstepVersion) {
  for (const manifest of manifests) {
    const pkgJson = readJson(manifest);
    for (const section of ['dependencies', 'peerDependencies', 'devDependencies']) {
      for (const [name, range] of Object.entries(pkgJson[section] ?? {})) {
        if (!name.startsWith('@abeta.dev/')) continue;
        verifyInternalRange(manifest, section, name, range, lockstepVersion);
      }
    }
  }
  console.log(`✅ Internal @abeta.dev/* dependency/peer ranges start at the lockstep version ${lockstepVersion}.`);
}

function readJson(relativePath) {
  const path = join(root, relativePath);
  if (!existsSync(path)) throw new Error(`${relativePath} not found`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

function verifyTopChangelogEntry(relativePath, expectedVersion) {
  const path = join(root, relativePath);
  if (!existsSync(path)) throw new Error(`${relativePath} not found`);
  const content = readFileSync(path, 'utf8');
  const headingRegex = /^##\s+\[v?([0-9]+\.[0-9]+\.[0-9]+[^\]]*)\]\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/m;
  const match = headingRegex.exec(content);
  if (!match?.[1] || !match[2]) {
    throw new Error(`${relativePath} must have a top Keep-a-Changelog heading '## [x.y.z] - YYYY-MM-DD'`);
  }
  const topVersion = match[1].trim();
  if (topVersion !== expectedVersion) {
    throw new Error(`${relativePath} top release (${topVersion}) does not match expected version (${expectedVersion})`);
  }
  const afterHeading = content.slice(match.index + match[0].length);
  const nextReleaseIdx = afterHeading.search(/^##\s+\[/m);
  const sectionBody = (nextReleaseIdx === -1 ? afterHeading : afterHeading.slice(0, nextReleaseIdx)).trim();
  if (!/^-\s+\S+/m.test(sectionBody)) {
    throw new Error(`${relativePath} section [${topVersion}] must contain at least one non-empty bullet point`);
  }
  return { version: topVersion, date: match[2] };
}

function fail(message) {
  console.error(`❌ ${message}`);
  process.exit(1);
}

try {
  if (uiCoreOnly) {
    verifyUiCoreCompatibility();
    process.exit(0);
  }

  const rootPackage = readJson('package.json');
  const authPackage = readJson('packages/auth/package.json');
  const requiredAuthVersion = rootPackage.dependencies?.[authPackage.name];

  const rootEntry = verifyTopChangelogEntry('CHANGELOG.md', rootPackage.version);
  console.log(`✅ CHANGELOG.md top entry [${rootEntry.version}] - ${rootEntry.date} verified (non-empty).`);

  const scopedPackages = [
    { manifest: 'packages/core/package.json', changelog: 'packages/core/CHANGELOG.md' },
    { manifest: 'packages/auth/package.json', changelog: 'packages/auth/CHANGELOG.md' },
    { manifest: 'packages/ui/package.json', changelog: 'packages/ui/CHANGELOG.md' },
    { manifest: 'packages/india/package.json', changelog: 'packages/india/CHANGELOG.md' },
    { manifest: 'packages/talent/package.json', changelog: 'packages/talent/CHANGELOG.md' },
    { manifest: 'packages/analytics/package.json', changelog: 'packages/analytics/CHANGELOG.md' },
    { manifest: 'packages/push/package.json', changelog: 'packages/push/CHANGELOG.md' },
    { manifest: 'packages/mcp/package.json', changelog: 'packages/mcp/CHANGELOG.md' },
  ];

  for (const pkg of scopedPackages) {
    const pkgJson = readJson(pkg.manifest);
    if (pkgJson.version !== rootPackage.version) {
      fail(`${pkg.manifest} version ${pkgJson.version} is out of lockstep with root package.json version ${rootPackage.version}.`);
    }
    const pkgEntry = verifyTopChangelogEntry(pkg.changelog, pkgJson.version);
    console.log(`✅ ${pkgJson.name}@${pkgJson.version} changelog [${pkgEntry.version}] - ${pkgEntry.date} verified.`);
  }

  const migrationPath = join(root, 'MIGRATION.md');
  if (!existsSync(migrationPath)) {
    fail('MIGRATION.md not found');
  }
  const migrationContent = readFileSync(migrationPath, 'utf8');
  const migrationPattern = new RegExp(`^##\\s+Upgrading\\s+to\\s+v${rootPackage.version.replaceAll('.', '\\.')}\\b`, 'm');
  if (!migrationPattern.test(migrationContent)) {
    fail(`MIGRATION.md is missing an '## Upgrading to v${rootPackage.version}' section.`);
  }
  console.log(`✅ MIGRATION.md includes '## Upgrading to v${rootPackage.version}'.`);
  if (requiredAuthVersion !== authPackage.version) {
    fail(`${rootPackage.name} must depend on ${authPackage.name} with the exact workspace version ${authPackage.version}; found ${requiredAuthVersion ?? 'no dependency'}.`);
  }
  console.log(`✅ ${rootPackage.name}@${rootPackage.version} pins ${authPackage.name}@${authPackage.version}.`);
  verifyUiCoreCompatibility();
  verifyInternalPeerFloors(
    scopedPackages.map((pkg) => pkg.manifest),
    rootPackage.version
  );

  const refType = process.env.GITHUB_REF_TYPE;
  const refName = process.env.GITHUB_REF_NAME;
  const githubRef = process.env.GITHUB_REF ?? '';
  const isTagBuild = refType === 'tag' || githubRef.startsWith('refs/tags/') || Boolean(refName && /^v?\d+\.\d+\.\d+/.test(refName));
  if (isTagBuild && refName && refName.replace(/^v/, '') !== rootPackage.version) {
    fail(`Git tag ${refName} does not match root package version ${rootPackage.version}.`);
  }
  if (isTagBuild && refName) console.log(`✅ Git tag ${refName} matches the root package version.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
