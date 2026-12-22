import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import axe from 'axe-core';
import {
  ImpersonationBanner,
  type ImpersonationBannerProps,
  type ImpersonationClaim,
} from '@abeta.dev/auth/impersonation-banner';
import { ImpersonationBanner as ReactBarrelBanner } from '../react';
import { ImpersonationBanner as RootBarrelBanner } from '../index';

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUTH_PKG_DIR = join(__dirname, '../..');
const AUTH_DIST_DIR = join(AUTH_PKG_DIR, 'dist');

const baseClaim: ImpersonationClaim = {
  actorId: 'ops_42',
  actorEmail: 'ops@example.com',
  subjectId: 'usr_target_100',
  mode: 'read_only',
  reason: 'Support ticket #4812',
  expiresAt: 1_800_000_000_000,
};

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^\S\r\n])\/\/[^\r\n]*/gm, '$1');
}

describe('@abeta.dev/auth/impersonation-banner leaf subpath', () => {
  it('exports the exact same ImpersonationBanner reference as @abeta.dev/auth and @abeta.dev/auth/react', () => {
    expect(ImpersonationBanner).toBe(ReactBarrelBanner);
    expect(ImpersonationBanner).toBe(RootBarrelBanner);
  });

  it('shows the acting operator by default (showActor=true) for 100% backward compatibility', async () => {
    const props: ImpersonationBannerProps = {
      claim: baseClaim,
      subjectLabel: 'Acme Workspace',
      nowMs: 1_799_999_000_000,
    };

    const { container, rerender } = render(<ImpersonationBanner {...props} />);

    const actorSlot = container.querySelector('[data-slot="impersonation-actor"]');
    expect(actorSlot).toBeInTheDocument();
    expect(actorSlot).toHaveTextContent('(actor: ops@example.com)');
    expect(screen.getByText('Acme Workspace')).toBeInTheDocument();

    rerender(<ImpersonationBanner {...props} showActor={true} actorLabel="Support Lead" />);
    expect(container.querySelector('[data-slot="impersonation-actor"]')).toHaveTextContent(
      '(actor: Support Lead)'
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('hides the acting operator cleanly when showActor={false} without invoking actorFormat', async () => {
    const actorFormat = vi.fn((actor: string) => `(by ${actor})`);
    const onExit = vi.fn();

    const { container } = render(
      <ImpersonationBanner
        claim={baseClaim}
        subjectLabel="Acme Workspace"
        actorLabel="Support Lead"
        showActor={false}
        labels={{ actorFormat }}
        nowMs={1_799_999_000_000}
        onExit={onExit}
      />
    );

    expect(container.querySelector('[data-slot="impersonation-actor"]')).toBeNull();
    expect(screen.queryByText(/ops@example\.com/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Support Lead/)).not.toBeInTheDocument();
    expect(actorFormat).not.toHaveBeenCalled();

    // Subject, mode badge, reason, and End Session button remain intact
    const subjectSlot = container.querySelector('[data-slot="impersonation-subject"]');
    expect(subjectSlot).toHaveTextContent('Acme Workspace');
    expect(subjectSlot?.parentElement?.textContent).toBe('Impersonating Acme Workspace');
    expect(screen.getByText('Read-only')).toBeInTheDocument();
    expect(screen.getByText(/Support ticket #4812/)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    });
    expect(onExit).toHaveBeenCalledTimes(1);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('omits an empty actor span when labels.actorFormat returns an empty string or actor fields are blank', () => {
    const { container, rerender } = render(
      <ImpersonationBanner
        claim={baseClaim}
        labels={{ actorFormat: () => '' }}
        nowMs={1_799_999_000_000}
      />
    );

    expect(container.querySelector('[data-slot="impersonation-actor"]')).toBeNull();

    rerender(
      <ImpersonationBanner
        claim={{ actorId: '   ', subjectId: 'usr_target_100', mode: 'read_only' }}
        nowMs={1_799_999_000_000}
      />
    );
    expect(container.querySelector('[data-slot="impersonation-actor"]')).toBeNull();
  });

  it('guards against state updates when unmounted while async onExit is in flight', async () => {
    let resolveExit: (() => void) | undefined;
    const onExit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveExit = resolve;
        })
    );

    const { unmount } = render(
      <ImpersonationBanner
        claim={baseClaim}
        showActor={false}
        onExit={onExit}
        nowMs={1_799_999_000_000}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    unmount();

    await act(async () => {
      resolveExit?.();
    });
  });

  it('declares ./impersonation-banner in package.json exports and typesVersions', () => {
    const pkg = JSON.parse(readFileSync(join(AUTH_PKG_DIR, 'package.json'), 'utf8')) as {
      exports: Record<string, { import: { types: string; default: string }; require: { types: string; default: string } }>;
      typesVersions: Record<string, Record<string, string[]>>;
    };

    expect(pkg.exports['./impersonation-banner']).toEqual({
      import: {
        types: './dist/impersonation-banner.d.ts',
        default: './dist/impersonation-banner.js',
      },
      require: {
        types: './dist/impersonation-banner.d.cts',
        default: './dist/impersonation-banner.cjs',
      },
    });
    expect(pkg.typesVersions['*']?.['impersonation-banner']).toEqual([
      './dist/impersonation-banner.d.ts',
    ]);
  });

  const hasCompiledBannerDist = existsSync(join(AUTH_DIST_DIR, 'impersonation-banner.js'));

  it.skipIf(!hasCompiledBannerDist)(
    'ships compiled dist/impersonation-banner.{js,cjs,d.ts,d.cts} with "use client" and zero @radix-ui/* imports',
    () => {
    const esmPath = join(AUTH_DIST_DIR, 'impersonation-banner.js');
    const cjsPath = join(AUTH_DIST_DIR, 'impersonation-banner.cjs');
    const dtsPath = join(AUTH_DIST_DIR, 'impersonation-banner.d.ts');
    const dctsPath = join(AUTH_DIST_DIR, 'impersonation-banner.d.cts');

    for (const filePath of [esmPath, cjsPath, dtsPath, dctsPath]) {
      expect(existsSync(filePath), `Expected compiled artifact: ${filePath}`).toBe(true);
    }

    for (const runtimePath of [esmPath, cjsPath]) {
      const content = readFileSync(runtimePath, 'utf8');
      const trimmed = content.trimStart();
      expect(
        trimmed.startsWith("'use client';") || trimmed.startsWith('"use client";'),
        `${runtimePath} must start with a 'use client' directive`
      ).toBe(true);
      expect(content.match(/['"]use client['"]/g) ?? []).toHaveLength(1);
    }

    for (const artifactPath of [esmPath, cjsPath, dtsPath, dctsPath]) {
      const stripped = stripComments(readFileSync(artifactPath, 'utf8'));
      expect(stripped).not.toMatch(/(?:from\s+|import\s+|require\()['"]@radix-ui\//);
      expect(stripped).not.toMatch(/(?:from\s+|import\s+|require\()['"]@abeta\.dev\/ui['"/]/);
    }
    }
  );
});
