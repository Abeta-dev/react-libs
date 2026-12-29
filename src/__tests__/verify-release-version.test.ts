import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../scripts/verify-release-version.mjs');

function runUiCoreCheck(coreVersion: string, uiCoreRange: string): { status: number | null; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'verify-release-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'packages/core'), { recursive: true });
  mkdirSync(join(dir, 'packages/ui'), { recursive: true });
  writeFileSync(join(dir, 'packages/core/package.json'), JSON.stringify({ name: '@abeta.dev/core', version: coreVersion }));
  writeFileSync(
    join(dir, 'packages/ui/package.json'),
    JSON.stringify({ name: '@abeta.dev/ui', version: coreVersion, peerDependencies: { '@abeta.dev/core': uiCoreRange } })
  );
  const result = spawnSync(process.execPath, [SCRIPT, '--ui-core-only'], { cwd: dir, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const dirs: string[] = [];

describe('scripts/verify-release-version.mjs internal range check', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('accepts the canonical >=X.Y.Z <0.(Y+1).0 range', () => {
    const result = runUiCoreCheck('0.42.0', '>=0.42.0 <0.43.0');
    expect(result.status).toBe(0);
  });

  it.each([
    ['>=0.42.0 <1.0.0', 'uncapped 0.x range'],
    ['>=0.42.0 <0.43.0 <1.0.0', 'extra trailing comparator'],
    ['>= 0.42.0 < 0.43.0', 'non-canonical spacing'],
    ['>=0.41.0 <0.43.0', 'stale floor'],
    ['>=0.42.0 <0.43.0 || >=0.30.0', 'union range'],
  ])('rejects %s (%s) and names the expected range', (range) => {
    const result = runUiCoreCheck('0.42.0', range);
    expect(result.status).toBe(1);
    expect(result.output).toContain('must be exactly ">=0.42.0 <0.43.0"');
  });

  it('caps at the next major from 1.0.0', () => {
    expect(runUiCoreCheck('1.2.3', '>=1.2.3 <2.0.0').status).toBe(0);
    const result = runUiCoreCheck('1.2.3', '>=1.2.3 <1.3.0');
    expect(result.status).toBe(1);
    expect(result.output).toContain('must be exactly ">=1.2.3 <2.0.0"');
  });
});
