import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import axe from 'axe-core';
import {
  FeatureFlagProvider,
  useFeatureFlag,
  useFeatureFlags,
} from '../../context/feature-flag-context';
import { FeatureDisabledGuard } from '../feature-disabled-guard';
import { ImpersonationBanner } from '../impersonation-banner';
import type { ImpersonationClaim } from '../../core/impersonation';

function FlagConsumer({ flagKey, fallback }: { flagKey: string; fallback?: boolean | undefined }) {
  const { loading, error, refresh } = useFeatureFlags();
  const enabled = useFeatureFlag(flagKey, fallback);
  return (
    <div>
      <span data-testid="flag-state">{enabled ? 'enabled' : 'disabled'}</span>
      <span data-testid="flag-loading">{loading ? 'loading' : 'ready'}</span>
      <span data-testid="flag-error">{error ? error.message : 'none'}</span>
      <button type="button" onClick={() => void refresh()}>
        Refresh
      </button>
    </div>
  );
}

describe('FeatureFlagProvider, hooks & FeatureDisabledGuard', () => {
  it('evaluates static flags and fails closed for unknown flags', () => {
    render(
      <FeatureFlagProvider flags={{ billing_v2: true, reports_beta: { key: 'reports_beta', enabled: false } }}>
        <FlagConsumer flagKey="billing_v2" />
      </FeatureFlagProvider>
    );

    expect(screen.getByTestId('flag-state')).toHaveTextContent('enabled');
    expect(screen.getByTestId('flag-loading')).toHaveTextContent('ready');
    expect(screen.getByTestId('flag-error')).toHaveTextContent('none');
  });

  it('fetches async flags, supports refresh(), and aborts in-flight requests on unmount', async () => {
    let callCount = 0;
    const signals: AbortSignal[] = [];

    const fetcher = vi.fn(async (signal: AbortSignal) => {
      signals.push(signal);
      callCount += 1;
      if (callCount === 1) {
        return [{ key: 'audit_export', enabled: false }];
      }
      return [{ key: 'audit_export', enabled: true }];
    });

    const { unmount } = render(
      <FeatureFlagProvider fetcher={fetcher}>
        <FlagConsumer flagKey="audit_export" />
      </FeatureFlagProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('flag-loading')).toHaveTextContent('ready');
    });
    expect(screen.getByTestId('flag-state')).toHaveTextContent('disabled');

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(screen.getByTestId('flag-state')).toHaveTextContent('enabled');
    });

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(signals[0]?.aborted).toBe(true);

    unmount();
    expect(signals[1]?.aborted).toBe(true);
  });

  it('captures fetcher errors without crashing and preserves initial flags', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('Network offline');
    });

    render(
      <FeatureFlagProvider flags={{ fallback_flag: true }} fetcher={fetcher}>
        <FlagConsumer flagKey="fallback_flag" />
      </FeatureFlagProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('flag-error')).toHaveTextContent('Network offline');
    });
    expect(screen.getByTestId('flag-state')).toHaveTextContent('enabled');
    expect(screen.getByTestId('flag-loading')).toHaveTextContent('ready');
  });

  it('stores fetcher in a ref so inline fetcher callbacks never cause an infinite refetch loop on parent re-renders', async () => {
    const fetchSpy = vi.fn(async (_signal: AbortSignal, version: number) => [
      { key: 'inline_flag', enabled: version >= 2 },
    ]);

    function ParentWrapper() {
      const [renderTick, setRenderTick] = React.useState(1);
      return (
        <div>
          <button type="button" onClick={() => setRenderTick((t) => t + 1)}>
            Rerender parent
          </button>
          <FeatureFlagProvider fetcher={(sig) => fetchSpy(sig, renderTick)}>
            <FlagConsumer flagKey="inline_flag" />
          </FeatureFlagProvider>
        </div>
      );
    }

    render(<ParentWrapper />);
    await waitFor(() => {
      expect(screen.getByTestId('flag-loading')).toHaveTextContent('ready');
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('flag-state')).toHaveTextContent('disabled');

    // Trigger multiple parent re-renders that allocate new inline fetcher closures
    fireEvent.click(screen.getByRole('button', { name: 'Rerender parent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rerender parent' }));
    await Promise.resolve();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Explicit refresh() invokes the LATEST inline fetcher closure (renderTick = 3)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(screen.getByTestId('flag-state')).toHaveTextContent('enabled');
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenLastCalledWith(expect.any(AbortSignal), 3);
  });

  it('respects FeatureFlagProvider fallback when useFeatureFlag omits override and lets explicit override win', () => {
    render(
      <FeatureFlagProvider flags={{ explicit_off: false }} fallback={true}>
        <FlagConsumer flagKey="missing_flag" />
      </FeatureFlagProvider>
    );
    expect(screen.getByTestId('flag-state')).toHaveTextContent('enabled');

    render(
      <FeatureFlagProvider flags={{}} fallback={true}>
        <div data-testid="override-wrap">
          <FlagConsumer flagKey="missing_flag" fallback={false} />
        </div>
      </FeatureFlagProvider>
    );
    const states = screen.getAllByTestId('flag-state');
    expect(states[1]).toHaveTextContent('disabled');
  });

  it('throws in useFeatureFlags outside provider and fails closed in useFeatureFlag', () => {
    function OutsideFlag() {
      const value = useFeatureFlag('some_flag');
      return <span data-testid="outside-flag">{String(value)}</span>;
    }

    render(<OutsideFlag />);
    expect(screen.getByTestId('outside-flag')).toHaveTextContent('false');

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function OutsideFlagsContext() {
      useFeatureFlags();
      return null;
    }
    expect(() => render(<OutsideFlagsContext />)).toThrow(
      'useFeatureFlags must be used within a <FeatureFlagProvider>.'
    );
    consoleSpy.mockRestore();
  });

  it('renders children when enabled, custom fallback or accessible default guard when disabled, and passes axe', async () => {
    const ref = React.createRef<HTMLDivElement>();

    const { container, rerender } = render(
      <FeatureFlagProvider flags={{ webhooks: false, exports: true }}>
        <FeatureDisabledGuard
          ref={ref}
          flagKey="webhooks"
          title="Webhooks disabled"
          description="Enable webhook delivery in workspace settings."
        >
          <div>Secret webhook controls</div>
        </FeatureDisabledGuard>
        <FeatureDisabledGuard flagKey="exports">
          <div>Export panel</div>
        </FeatureDisabledGuard>
        <FeatureDisabledGuard flagKey="webhooks" fallback={<div>Custom fallback</div>}>
          <div>Hidden</div>
        </FeatureDisabledGuard>
      </FeatureFlagProvider>
    );

    expect(screen.queryByText('Secret webhook controls')).not.toBeInTheDocument();
    expect(screen.getByText('Webhooks disabled')).toBeInTheDocument();
    expect(screen.getByText('Export panel')).toBeInTheDocument();
    expect(screen.getByText('Custom fallback')).toBeInTheDocument();
    expect(ref.current?.getAttribute('data-slot')).toBe('feature-disabled-guard');

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);

    rerender(
      <FeatureDisabledGuard enabled={true}>
        <div>Explicitly enabled</div>
      </FeatureDisabledGuard>
    );
    expect(screen.getByText('Explicitly enabled')).toBeInTheDocument();
  });
});

describe('ImpersonationBanner', () => {
  const readOnlyClaim: ImpersonationClaim = {
    actorId: 'ops_42',
    actorEmail: 'ops@example.com',
    subjectId: 'usr_target_100',
    mode: 'read_only',
    reason: 'Investigating invoice discrepancy #4812',
    expiresAt: 1_800_000_000_000,
  };

  const fullClaim: ImpersonationClaim = {
    actorId: 'ops_99',
    subjectId: 'usr_target_200',
    mode: 'full',
    expiresAt: 1_700_000_000_000,
  };

  it('renders non-dismissible read-only banner with actor, subject, reason, >= 44px exit button, and passes axe', async () => {
    const ref = React.createRef<HTMLDivElement>();
    const onExit = vi.fn();

    const { container } = render(
      <ImpersonationBanner
        ref={ref}
        claim={readOnlyClaim}
        onExit={onExit}
        nowMs={1_799_999_000_000}
      />
    );

    const region = screen.getByRole('region', { name: 'Active impersonation session' });
    expect(region).toHaveAttribute('data-slot', 'impersonation-banner');
    expect(region).toHaveAttribute('data-mode', 'read_only');
    expect(region).toHaveAttribute('data-expired', 'false');
    expect(ref.current).toBe(region);

    expect(screen.getByText('Read-only')).toBeInTheDocument();
    expect(screen.getByText('usr_target_100')).toBeInTheDocument();
    expect(screen.getByText(/ops@example\.com/)).toBeInTheDocument();
    expect(screen.getByText(/Investigating invoice discrepancy #4812/)).toBeInTheDocument();

    const exitButton = screen.getByRole('button', { name: 'End Session' });
    expect(exitButton.className).toContain('min-h-[44px]');
    expect(exitButton.className).toContain('min-w-[44px]');

    // Non-dismissible: only 1 button (End Session), no close/dismiss button
    expect(screen.getAllByRole('button')).toHaveLength(1);

    await act(async () => {
      fireEvent.click(exitButton);
    });
    expect(onExit).toHaveBeenCalledTimes(1);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('renders full-access expired banner, handles async onExit busy state, and passes axe', async () => {
    let resolveExit: (() => void) | undefined;
    const onExit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveExit = resolve;
        })
    );

    const { container } = render(
      <ImpersonationBanner
        claim={fullClaim}
        subjectLabel="Workspace Owner"
        onExit={onExit}
        nowMs={1_750_000_000_000}
      />
    );

    expect(screen.getByText('Full access')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();
    expect(screen.getByText('Workspace Owner')).toBeInTheDocument();
    expect(screen.getByRole('region')).toHaveAttribute('data-expired', 'true');

    const exitButton = screen.getByRole('button', { name: 'End Session' });
    fireEvent.click(exitButton);
    fireEvent.click(exitButton); // guarded while pending

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(exitButton).toBeDisabled();
    expect(exitButton).toHaveAttribute('aria-busy', 'true');
    const spinner = exitButton.querySelector('svg');
    expect(spinner?.getAttribute('class')).toContain('animate-spin');
    expect(spinner?.getAttribute('class')).toContain('motion-reduce:animate-none');

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);

    await act(async () => {
      resolveExit?.();
    });

    await waitFor(() => {
      expect(exitButton).not.toBeDisabled();
    });
  });

  it('evaluates expiry on client mount and via timer when nowMs is omitted', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-17T00:00:00.000Z'));
      const baseNow = Date.now();

      const alreadyExpiredClaim: ImpersonationClaim = {
        actorId: 'ops_10',
        subjectId: 'usr_10',
        mode: 'read_only',
        expiresAt: baseNow - 1_000,
      };

      const { rerender } = render(<ImpersonationBanner claim={alreadyExpiredClaim} />);
      expect(screen.getByText('Expired')).toBeInTheDocument();
      expect(screen.getByText('Expired')).toHaveAttribute('role', 'status');
      expect(screen.getByText('Expired')).toHaveAttribute('aria-live', 'polite');
      expect(screen.getByRole('region')).toHaveAttribute('data-expired', 'true');

      const soonExpiringClaim: ImpersonationClaim = {
        actorId: 'ops_10',
        subjectId: 'usr_10',
        mode: 'read_only',
        expiresAt: baseNow + 5_000,
      };

      rerender(<ImpersonationBanner claim={soonExpiringClaim} />);
      expect(screen.queryByText('Expired')).not.toBeInTheDocument();
      expect(screen.getByRole('region')).toHaveAttribute('data-expired', 'false');

      act(() => {
        vi.advanceTimersByTime(5_000);
      });

      expect(screen.getByText('Expired')).toBeInTheDocument();
      expect(screen.getByText('Expired')).toHaveAttribute('role', 'status');
      expect(screen.getByText('Expired')).toHaveAttribute('aria-live', 'polite');
      expect(screen.getByRole('region')).toHaveAttribute('data-expired', 'true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports labels i18n, live countdown, onExpired single-fire callback, blockedMessage alert, placement, and semantic tokens', async () => {
    const onExpired = vi.fn();
    const { container, rerender } = render(
      <ImpersonationBanner
        claim={readOnlyClaim}
        nowMs={readOnlyClaim.expiresAt! - 125_000}
        placement="bottom"
        blockedMessage="Write actions are disabled in read-only impersonation mode."
        onExpired={onExpired}
        labels={{
          ariaLabel: 'Session d’emprunt',
          readOnly: 'Lecture seule',
          impersonatingPrefix: 'En tant que',
          exitLabel: 'Quitter',
          remainingTime: (ms) => `${Math.ceil(ms / 60_000)} min restantes`,
        }}
        onExit={vi.fn()}
      />
    );

    const region = screen.getByRole('region', { name: 'Session d’emprunt' });
    expect(region).toHaveAttribute('data-placement', 'bottom');
    expect(region.className).toContain('fixed');
    expect(region.className).not.toContain('bg-amber-50');
    expect(region.className).not.toContain('bg-red-50');

    expect(screen.getByText('Lecture seule')).toBeInTheDocument();
    expect(screen.getByText('3 min restantes')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Write actions are disabled in read-only impersonation mode.'
    );
    expect(onExpired).not.toHaveBeenCalled();

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);

    // Transition to expired fires onExpired exactly once
    rerender(
      <ImpersonationBanner
        claim={readOnlyClaim}
        nowMs={readOnlyClaim.expiresAt! + 1_000}
        onExpired={onExpired}
      />
    );
    expect(onExpired).toHaveBeenCalledTimes(1);

    rerender(
      <ImpersonationBanner
        claim={readOnlyClaim}
        nowMs={readOnlyClaim.expiresAt! + 2_000}
        onExpired={onExpired}
      />
    );
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('guards synchronous same-tick double-clicks with inFlightRef and wakes at the 60s countdown boundary without jumping to 30s', async () => {
    vi.useFakeTimers();
    try {
      const baseNow = Date.parse('2026-12-18T12:00:00.000Z');
      vi.setSystemTime(baseNow);

      let resolveExit: (() => void) | undefined;
      const onExit = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveExit = resolve;
          })
      );

      // 60.5s remaining: must wake after 500ms at 60s, NOT sleep 30s and jump to 30s
      const boundaryClaim: ImpersonationClaim = {
        actorId: 'ops_boundary',
        subjectId: 'usr_boundary',
        mode: 'read_only',
        expiresAt: baseNow + 60_500,
      };

      render(<ImpersonationBanner claim={boundaryClaim} onExit={onExit} />);
      expect(screen.getByText('2m left')).toBeInTheDocument();

      // Advance 500ms -> hits exact 60_000ms threshold; next tick 1s later shows 59s left (not 30s)
      act(() => {
        vi.advanceTimersByTime(1_500);
      });
      expect(screen.getByText('59s left')).toBeInTheDocument();

      // Same-tick synchronous double-click inside a single act() before disabled prop commits
      const exitButton = screen.getByRole('button', { name: 'End Session' });
      act(() => {
        exitButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        exitButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(onExit).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveExit?.();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('fires onExpired at most once when expiresAt is NaN across re-renders', () => {
    const onExpired = vi.fn();
    const nanClaim: ImpersonationClaim = {
      actorId: 'ops_nan',
      subjectId: 'usr_nan',
      mode: 'read_only',
      expiresAt: Number.NaN,
    };

    const { rerender } = render(
      <ImpersonationBanner claim={nanClaim} nowMs={1_800_000_000_000} onExpired={onExpired} />
    );
    expect(screen.getByRole('region')).toHaveAttribute('data-expired', 'true');
    expect(onExpired).toHaveBeenCalledTimes(1);

    rerender(
      <ImpersonationBanner
        claim={{ ...nanClaim }}
        nowMs={1_800_000_005_000}
        blockedMessage="Blocked"
        onExpired={onExpired}
      />
    );
    rerender(
      <ImpersonationBanner
        claim={{ ...nanClaim, expiresAt: Number.POSITIVE_INFINITY }}
        nowMs={1_800_000_010_000}
        onExpired={onExpired}
      />
    );
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('omits conflicting default bg/text/rounded/border classes when caller supplies custom surface classes', () => {
    const { rerender } = render(
      <ImpersonationBanner
        claim={readOnlyClaim}
        placement="bottom"
        nowMs={1_799_999_000_000}
        className="bg-danger text-white rounded-full"
        onExit={vi.fn()}
      />
    );

    const region = screen.getByRole('region');
    const tokens = region.className.split(/\s+/);
    expect(tokens).toContain('bg-danger');
    expect(tokens).toContain('text-white');
    expect(tokens).toContain('rounded-full');
    expect(tokens).not.toContain('bg-warning/15');
    expect(tokens).not.toContain('text-foreground');
    expect(tokens).not.toContain('rounded-xl');

    // Exit button preserves forced-colors focus outline
    const exitBtn = screen.getByRole('button', { name: 'End Session' });
    expect(exitBtn.className).toContain('focus-visible:outline-2');
    expect(exitBtn.className).toContain('focus-visible:outline-transparent');
    expect(exitBtn.className).not.toContain('focus-visible:outline-none');

    // Full-access mode omits border-destructive/40 and bg-destructive/10 when caller overrides them
    rerender(
      <ImpersonationBanner
        claim={fullClaim}
        nowMs={1_799_999_000_000}
        className="bg-danger text-white border-danger"
      />
    );
    const fullTokens = screen.getByRole('region').className.split(/\s+/);
    expect(fullTokens).toContain('bg-danger');
    expect(fullTokens).toContain('text-white');
    expect(fullTokens).toContain('border-danger');
    expect(fullTokens).not.toContain('bg-destructive/10');
    expect(fullTokens).not.toContain('border-destructive/40');
    expect(fullTokens).not.toContain('text-foreground');

    // Non-conflicting font-size / hover modifiers preserve default text-foreground and bg-warning/15
    rerender(
      <ImpersonationBanner
        claim={readOnlyClaim}
        nowMs={1_799_999_000_000}
        className="text-xs hover:bg-muted"
      />
    );
    const nonConflictingTokens = screen.getByRole('region').className.split(/\s+/);
    expect(nonConflictingTokens).toContain('text-xs');
    expect(nonConflictingTokens).not.toContain('text-sm');
    expect(nonConflictingTokens).toContain('text-foreground');
    expect(nonConflictingTokens).toContain('bg-warning/15');
    expect(nonConflictingTokens).toContain('hover:bg-muted');

    // Tailwind v4 arbitrary/CSS-var tokens with colons inside [] / () properly suppress conflicting defaults
    rerender(
      <ImpersonationBanner
        claim={readOnlyClaim}
        placement="bottom"
        nowMs={1_799_999_000_000}
        className="bg-[color:var(--danger)] text-[color:var(--fg)] text-[length:14px] border-[color:var(--bdr)] rounded-(--radius)"
      />
    );
    const arbTokens = screen.getByRole('region').className.split(/\s+/);
    expect(arbTokens).toContain('bg-[color:var(--danger)]');
    expect(arbTokens).toContain('text-[color:var(--fg)]');
    expect(arbTokens).toContain('text-[length:14px]');
    expect(arbTokens).toContain('border-[color:var(--bdr)]');
    expect(arbTokens).toContain('rounded-(--radius)');
    expect(arbTokens).not.toContain('bg-warning/15');
    expect(arbTokens).not.toContain('text-foreground');
    expect(arbTokens).not.toContain('text-sm');
    expect(arbTokens).not.toContain('border-warning/40');
    expect(arbTokens).not.toContain('rounded-xl');

    // Tailwind v4 text-(length:--fs) suppresses text-sm while preserving text-foreground
    rerender(
      <ImpersonationBanner
        claim={readOnlyClaim}
        nowMs={1_799_999_000_000}
        className="text-(length:--fs)"
      />
    );
    const parenLenTokens = screen.getByRole('region').className.split(/\s+/);
    expect(parenLenTokens).toContain('text-(length:--fs)');
    expect(parenLenTokens).not.toContain('text-sm');
    expect(parenLenTokens).toContain('text-foreground');

    // Non-color utilities (text-shadow-*, text-[.875rem], border-1/border-3/border-b-1, bg-none/bg-size-*/bg-position-*, arbitrary variant)
    // must NEVER false-positive as color overrides
    rerender(
      <ImpersonationBanner
        claim={readOnlyClaim}
        nowMs={1_799_999_000_000}
        className="text-shadow-sm text-[.875rem] border-1 border-3 border-b-1 bg-none bg-size-[16px] bg-position-[center_top] [&>p]:text-red-500"
      />
    );
    const nonColorTokens = screen.getByRole('region').className.split(/\s+/);
    expect(nonColorTokens).not.toContain('text-sm'); // text-[.875rem] overrides font-size only
    expect(nonColorTokens).toContain('text-foreground');
    expect(nonColorTokens).toContain('border-warning/40');
    expect(nonColorTokens).toContain('bg-warning/15');
  });

  it('resets onExpired guard when session returns to active and normalizes -0 vs 0', () => {
    const onExpired = vi.fn();
    const exp = 1_800_000_000_000;
    const activeClaim: ImpersonationClaim = {
      actorId: 'ops_reset',
      subjectId: 'usr_reset',
      mode: 'read_only',
      expiresAt: exp,
    };

    const { rerender } = render(
      <ImpersonationBanner claim={activeClaim} nowMs={exp + 1_000} onExpired={onExpired} />
    );
    expect(onExpired).toHaveBeenCalledTimes(1);

    // Session transitions back to active (e.g. clock / claim update) -> resets guard
    rerender(
      <ImpersonationBanner claim={activeClaim} nowMs={exp - 5_000} onExpired={onExpired} />
    );
    expect(onExpired).toHaveBeenCalledTimes(1);

    // Subsequent expiry fires onExpired again
    rerender(
      <ImpersonationBanner claim={activeClaim} nowMs={exp + 2_000} onExpired={onExpired} />
    );
    expect(onExpired).toHaveBeenCalledTimes(2);

    // -0 and +0 normalize identically without double-firing
    onExpired.mockClear();
    rerender(
      <ImpersonationBanner
        claim={{ ...activeClaim, expiresAt: -0 }}
        nowMs={exp}
        onExpired={onExpired}
      />
    );
    expect(onExpired).toHaveBeenCalledTimes(1);
    rerender(
      <ImpersonationBanner
        claim={{ ...activeClaim, expiresAt: 0 }}
        nowMs={exp}
        onExpired={onExpired}
      />
    );
    expect(onExpired).toHaveBeenCalledTimes(1);
  });
});
