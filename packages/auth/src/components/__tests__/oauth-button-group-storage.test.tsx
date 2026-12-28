import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  OAuthButtonGroup,
  OAUTH_STORAGE_KEYS,
  OAUTH_STORAGE_TTL_MS,
  clearStoredOAuthData,
  consumeStoredOAuthData,
  getStoredCodeVerifier,
  getStoredOAuthState,
} from '../oauth-button-group';
import { AuthProvider } from '../../context/auth-context';
import { MockAuthAdapter } from '../../core/mock-adapter';

function store(state: string, verifier: string, expiresAt: number | string | null): void {
  sessionStorage.setItem(OAUTH_STORAGE_KEYS.STATE, state);
  sessionStorage.setItem(OAUTH_STORAGE_KEYS.VERIFIER, verifier);
  sessionStorage.setItem(OAUTH_STORAGE_KEYS.PROVIDER, 'google');
  if (expiresAt !== null) sessionStorage.setItem(OAUTH_STORAGE_KEYS.EXPIRES_AT, String(expiresAt));
}

describe('OAuthButtonGroup stored state', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('stores an expiry with the state and verifier when sign-in starts', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 1 });
    render(
      <AuthProvider adapter={adapter}>
        <OAuthButtonGroup providers={['google']} />
      </AuthProvider>
    );
    const before = Date.now();
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
    await waitFor(() => expect(getStoredOAuthState()).not.toBeNull());
    const expiresAt = Number(sessionStorage.getItem(OAUTH_STORAGE_KEYS.EXPIRES_AT));
    expect(expiresAt).toBeGreaterThanOrEqual(before + OAUTH_STORAGE_TTL_MS);
    expect(getStoredCodeVerifier()).not.toBeNull();
  });

  it('treats expired, missing or malformed expiry as no stored data and clears it', () => {
    store('s'.repeat(32), 'v'.repeat(43), Date.now() - 1);
    expect(getStoredOAuthState()).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEYS.STATE)).toBeNull();

    store('s'.repeat(32), 'v'.repeat(43), null);
    expect(getStoredCodeVerifier()).toBeNull();

    store('s'.repeat(32), 'v'.repeat(43), 'soon');
    expect(getStoredOAuthState()).toBeNull();
  });

  it('consumes a matching state once and returns the verifier', () => {
    const state = 'a'.repeat(32);
    store(state, 'v'.repeat(43), Date.now() + 60_000);
    expect(consumeStoredOAuthData(state)).toEqual({ codeVerifier: 'v'.repeat(43), provider: 'google' });
    expect(consumeStoredOAuthData(state)).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEYS.VERIFIER)).toBeNull();
  });

  it('rejects a different, empty or expired state and still clears the stored data', () => {
    store('a'.repeat(32), 'v'.repeat(43), Date.now() + 60_000);
    expect(consumeStoredOAuthData('b'.repeat(32))).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEYS.STATE)).toBeNull();

    store('a'.repeat(32), 'v'.repeat(43), Date.now() + 60_000);
    expect(consumeStoredOAuthData('a'.repeat(31))).toBeNull();

    store('a'.repeat(32), 'v'.repeat(43), Date.now() + 60_000);
    expect(consumeStoredOAuthData('')).toBeNull();

    store('a'.repeat(32), 'v'.repeat(43), Date.now() - 1);
    expect(consumeStoredOAuthData('a'.repeat(32))).toBeNull();
  });

  it('returns null when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getStoredOAuthState()).toBeNull();
    expect(getStoredCodeVerifier()).toBeNull();
    expect(consumeStoredOAuthData('a'.repeat(32))).toBeNull();
    expect(() => clearStoredOAuthData()).not.toThrow();
  });

  it('shows an inline error when sign-in fails and no onError is given', async () => {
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
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEYS.STATE)).toBeNull();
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
