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
