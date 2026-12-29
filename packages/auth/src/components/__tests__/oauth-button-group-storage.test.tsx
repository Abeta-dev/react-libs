import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OAuthButtonGroup, clearStoredOAuthData, consumeStoredOAuthData } from '../oauth-button-group';
import { AuthProvider } from '../../context/auth-context';
import { MockAuthAdapter } from '../../core/mock-adapter';
import type { OAuthOptions } from '../../types/adapter';

const STORE_KEY = 'abeta:oauth-button-group';
const TEN_MINUTES = 10 * 60 * 1000;

type SignInMock = ReturnType<typeof vi.fn>;

/** Renders the group with an adapter whose provider call never settles, like a full-page redirect. */
function renderRedirectingGroup(): { signIn: SignInMock; unmount: () => void } {
  const adapter = new MockAuthAdapter({ latencyMs: 1 });
  const signIn = vi.fn((_provider: string, _options?: OAuthOptions) => new Promise<never>(() => {}));
  vi.spyOn(adapter, 'signInWithOAuth').mockImplementation(signIn);
  const { unmount } = render(
    <AuthProvider adapter={adapter}>
      <OAuthButtonGroup providers={['google', 'github']} debounceSec={false} />
    </AuthProvider>
  );
  return { signIn, unmount };
}

function optionsOfCall(signIn: SignInMock, index: number): { state: string; codeVerifier: string } {
  const call = signIn.mock.calls[index] as [string, OAuthOptions] | undefined;
  if (!call) throw new Error(`no sign-in call ${index}`);
  return { state: call[1].state ?? '', codeVerifier: call[1].codeVerifier ?? '' };
}

async function startSignIn(signIn: SignInMock, name: RegExp, calls: number): Promise<{ state: string; codeVerifier: string }> {
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(signIn).toHaveBeenCalledTimes(calls));
  return optionsOfCall(signIn, calls - 1);
}

describe('OAuthButtonGroup stored state', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearStoredOAuthData();
    sessionStorage.clear();
  });

  it('stores one record per sign-in, keyed by state, and hands back the verifier once', async () => {
    const { signIn } = renderRedirectingGroup();
    const before = Date.now();
    const { state, codeVerifier } = await startSignIn(signIn, /continue with google/i, 1);

    const envelope = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? '{}') as {
      entries?: Array<{ state: string; expiresAt: number }>;
    };
    expect(envelope.entries).toHaveLength(1);
    expect(envelope.entries?.[0]?.state).toBe(state);
    expect(envelope.entries?.[0]?.expiresAt).toBeGreaterThanOrEqual(before + TEN_MINUTES);
    expect(envelope.entries?.[0]?.expiresAt).toBeLessThanOrEqual(Date.now() + TEN_MINUTES);

    expect(consumeStoredOAuthData(state)).toEqual({ codeVerifier, provider: 'google' });
    expect(consumeStoredOAuthData(state)).toBeNull();
    expect(sessionStorage.getItem(STORE_KEY)).toBeNull();
  });

  it('does not let a bogus, empty or truncated state wipe a pending sign-in', async () => {
    const { signIn } = renderRedirectingGroup();
    const { state, codeVerifier } = await startSignIn(signIn, /continue with google/i, 1);

    expect(consumeStoredOAuthData('bogus')).toBeNull();
    expect(consumeStoredOAuthData('')).toBeNull();
    expect(consumeStoredOAuthData(state.slice(0, -1))).toBeNull();
    expect(consumeStoredOAuthData(state)).toEqual({ codeVerifier, provider: 'google' });
  });

  it('keeps two sign-ins started in the same tab apart', async () => {
    // The group disables its buttons while one sign-in is in flight, so the
    // second sign-in comes from a second mount (another group on the page).
    const firstGroup = renderRedirectingGroup();
    const first = await startSignIn(firstGroup.signIn, /continue with google/i, 1);
    firstGroup.unmount();
    const secondGroup = renderRedirectingGroup();
    const second = await startSignIn(secondGroup.signIn, /continue with github/i, 1);

    expect(consumeStoredOAuthData(second.state)).toEqual({ codeVerifier: second.codeVerifier, provider: 'github' });
    expect(consumeStoredOAuthData(first.state)).toEqual({ codeVerifier: first.codeVerifier, provider: 'google' });
  });

  it('rejects a state once it has expired', async () => {
    const { signIn } = renderRedirectingGroup();
    const { state } = await startSignIn(signIn, /continue with google/i, 1);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + TEN_MINUTES + 1);
    expect(consumeStoredOAuthData(state)).toBeNull();
  });

  it('falls back to memory when sessionStorage refuses writes', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const { signIn } = renderRedirectingGroup();
    const { state, codeVerifier } = await startSignIn(signIn, /continue with google/i, 1);

    expect(sessionStorage.getItem(STORE_KEY)).toBeNull();
    expect(consumeStoredOAuthData(state)).toEqual({ codeVerifier, provider: 'google' });
    expect(consumeStoredOAuthData(state)).toBeNull();
  });

  it('does not replay a consumed state when sessionStorage refuses deletes', async () => {
    const { signIn } = renderRedirectingGroup();
    const { state } = await startSignIn(signIn, /continue with google/i, 1);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(consumeStoredOAuthData(state)).not.toBeNull();
    expect(consumeStoredOAuthData(state)).toBeNull();
  });

  it('returns null and does not throw when storage reads throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(consumeStoredOAuthData('a'.repeat(32))).toBeNull();
    expect(() => clearStoredOAuthData()).not.toThrow();
  });

  it('removes keys left by 0.42.0 and clears pending sign-ins on clearStoredOAuthData', async () => {
    sessionStorage.setItem('abeta_oauth_state', 's'.repeat(32));
    sessionStorage.setItem('abeta_oauth_code_verifier', 'v'.repeat(43));
    const { signIn } = renderRedirectingGroup();
    const { state } = await startSignIn(signIn, /continue with google/i, 1);
    expect(sessionStorage.getItem('abeta_oauth_code_verifier')).toBeNull();
    expect(sessionStorage.getItem('abeta_oauth_state')).toBeNull();

    sessionStorage.setItem('abeta_oauth_code_verifier', 'v'.repeat(43));
    clearStoredOAuthData();
    expect(sessionStorage.getItem('abeta_oauth_code_verifier')).toBeNull();
    expect(consumeStoredOAuthData(state)).toBeNull();
  });

  it('drops the pending record when the adapter finishes the sign-in in-page', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 1 });
    const signIn = vi.spyOn(adapter, 'signInWithOAuth');
    render(
      <AuthProvider adapter={adapter}>
        <OAuthButtonGroup providers={['google']} />
      </AuthProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(sessionStorage.getItem(STORE_KEY)).toBeNull());
  });

  it('shows an inline error when sign-in fails and drops that pending record', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 1 });
    vi.spyOn(adapter, 'signInWithOAuth').mockRejectedValue(new Error('provider down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <AuthProvider adapter={adapter}>
        <OAuthButtonGroup providers={['google']} />
      </AuthProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sign-in could not start/i);
    expect(sessionStorage.getItem(STORE_KEY)).toBeNull();
  });

  it('keeps the button locked until the sign-in attempt settles', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 1 });
    // The provider call never settles, so the attempt stays in flight.
    const signIn = vi.spyOn(adapter, 'signInWithOAuth').mockImplementation(
      () => new Promise<never>(() => {})
    );
    render(
      <AuthProvider adapter={adapter}>
        <OAuthButtonGroup providers={['google']} debounceSec={false} />
      </AuthProvider>
    );
    const button = screen.getByRole('button', { name: /continue with google/i });
    // Rapid clicks while the PKCE challenge is still being computed.
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it('contains an onError callback that throws', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 1 });
    vi.spyOn(adapter, 'signInWithOAuth').mockRejectedValue(new Error('provider down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const onError = vi.fn(() => {
        throw new Error('callback bug');
      });
      render(
        <AuthProvider adapter={adapter}>
          <OAuthButtonGroup providers={['google']} onError={onError} />
        </AuthProvider>
      );
      fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
      await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('passes the error to onError instead of showing the message', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 1 });
    const failure = new Error('provider down');
    vi.spyOn(adapter, 'signInWithOAuth').mockRejectedValue(failure);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    render(
      <AuthProvider adapter={adapter}>
        <OAuthButtonGroup providers={['google']} onError={onError} />
      </AuthProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(failure, 'google'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
