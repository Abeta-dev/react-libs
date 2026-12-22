import { describe, expect, it, vi } from 'vitest';
import { AuthClient } from '../auth-client';
import { createAuthenticatedFetch } from '../authenticated-fetch';
import {
  AuthClientError,
  AuthRefreshError,
  type AuthClientAdapter,
  type AuthClientSession,
  type CsrfProvider,
  type RefreshCoordinator,
} from '../../types/client';

const session = (token = 'access'): AuthClientSession => ({
  user: { id: 'user-1', email: 'user@example.test' },
  accessToken: token,
  expiresAt: Date.now() + 300_000,
});

function adapter(overrides: Partial<AuthClientAdapter> = {}): AuthClientAdapter {
  return {
    login: vi.fn().mockResolvedValue(session()), signup: vi.fn().mockResolvedValue({ status: 'activation_required', accepted: true }),
    inspectActivation: vi.fn(), completeActivation: vi.fn(), resendActivation: vi.fn(), inspectInvitation: vi.fn(), acceptInvitation: vi.fn(),
    forgotPassword: vi.fn(), inspectPasswordReset: vi.fn(), resetPassword: vi.fn(), changePassword: vi.fn(), me: vi.fn(),
    refresh: vi.fn().mockResolvedValue(session('fresh')), logout: vi.fn(), ...overrides,
  };
}

const csrf: CsrfProvider = { getToken: vi.fn().mockResolvedValue('csrf') };

describe('AuthClient', () => {
  it('deduplicates concurrent cookie refreshes', async () => {
    let resolve!: (value: AuthClientSession) => void;
    const refresh = vi.fn().mockReturnValue(new Promise<AuthClientSession>((done) => { resolve = done; }));
    const client = new AuthClient({ adapter: adapter({ refresh }), csrf });
    const results = Array.from({ length: 50 }, () => client.refresh());
    await Promise.resolve();
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledTimes(1);
    resolve(session('shared'));
    expect(await Promise.all(results)).toEqual(Array(50).fill('shared'));
  });

  it('does not resurrect a session when logout wins a delayed refresh', async () => {
    let resolve!: (value: AuthClientSession) => void;
    const client = new AuthClient({ adapter: adapter({ refresh: vi.fn().mockReturnValue(new Promise<AuthClientSession>((done) => { resolve = done; })) }), csrf });
    const refreshing = client.refresh();
    await client.logout();
    resolve(session('late'));
    await refreshing;
    expect(client.getSnapshot()).toMatchObject({ status: 'unauthenticated', session: null });
  });

  it('requires login after an auth refresh error (401/403 or AuthRefreshError) rather than replaying rotation', async () => {
    const refresh401 = vi.fn().mockRejectedValue(new AuthClientError('Refresh rejected', 'UNAUTHORIZED', 401));
    const client401 = new AuthClient({ adapter: adapter({ refresh: refresh401 }), csrf });
    expect(await client401.refresh()).toBeNull();
    expect(refresh401).toHaveBeenCalledTimes(1);
    expect(client401.getSnapshot().status).toBe('reauth_required');

    const refresh403 = vi.fn().mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    const client403 = new AuthClient({ adapter: adapter({ refresh: refresh403 }), csrf });
    expect(await client403.refresh()).toBeNull();
    expect(client403.getSnapshot().status).toBe('reauth_required');

    const refreshErr = vi.fn().mockRejectedValue(new AuthRefreshError('Session revoked'));
    const clientErr = new AuthClient({ adapter: adapter({ refresh: refreshErr }), csrf });
    expect(await clientErr.refresh()).toBeNull();
    expect(clientErr.getSnapshot().status).toBe('reauth_required');
  });

  it('does NOT invalidate session to reauth_required on transient offline TypeError network failures and recovers on retry', async () => {
    const coordinator: RefreshCoordinator = {
      supportsCookieRefresh: true,
      run: async (work) => work(),
      publish: vi.fn(),
      subscribe: () => () => {},
    };
    const refresh = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(Object.assign(new Error('Service Unavailable'), { status: 503 }))
      .mockResolvedValueOnce(session('recovered-token'));

    const client = new AuthClient({ adapter: adapter({ refresh }), csrf, refreshCoordinator: coordinator });
    await client.login({ email: 'user@example.test', password: 'secret' });
    const epochAfterLogin = client.getSnapshot().epoch;

    // Transient TypeError offline failure must preserve authenticated status/session and avoid cross-tab invalidation
    expect(await client.refresh()).toBeNull();
    expect(client.getSnapshot().status).toBe('authenticated');
    expect(client.getSnapshot().session?.accessToken).toBe('access');
    expect(client.getSnapshot().epoch).toBe(epochAfterLogin);
    expect(coordinator.publish).not.toHaveBeenCalled();

    // Transient 503 failure must also preserve session without forcing reauth_required
    expect(await client.refresh()).toBeNull();
    expect(client.getSnapshot().status).toBe('authenticated');
    expect(coordinator.publish).not.toHaveBeenCalled();

    // Once back online, subsequent refresh succeeds cleanly
    expect(await client.refresh()).toBe('recovered-token');
    expect(client.getSnapshot().status).toBe('authenticated');
    expect(client.getSnapshot().session?.accessToken).toBe('recovered-token');
    expect(client.getSnapshot().error).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('invalidates on every cross-tab message despite incomparable epoch counters without rebroadcasting', async () => {
    let listener: ((message: { type: 'invalidate'; epoch: number }) => void) | undefined;
    const coordinator: RefreshCoordinator = {
      supportsCookieRefresh: true, run: async (work) => work(), publish: vi.fn(),
      subscribe: (next) => { listener = next; return () => { listener = undefined; }; },
    };
    const client = new AuthClient({ adapter: adapter(), csrf, refreshCoordinator: coordinator });
    await client.login({ email: 'user@example.test', password: 'secret' });
    const localEpoch = client.getSnapshot().epoch;
    listener?.({ type: 'invalidate', epoch: 0 });
    const firstRemoteEpoch = client.getSnapshot().epoch;
    listener?.({ type: 'invalidate', epoch: 50 });
    expect(client.getSnapshot()).toMatchObject({ status: 'reauth_required', session: null });
    expect(firstRemoteEpoch).toBeGreaterThan(localEpoch);
    expect(client.getSnapshot().epoch).toBeGreaterThan(50);
    expect(coordinator.publish).not.toHaveBeenCalled();
  });

  it('makes reauthentication terminal for automatic access token retrieval', async () => {
    const refresh = vi.fn().mockRejectedValue(new AuthRefreshError('Refresh token expired'));
    const client = new AuthClient({ adapter: adapter({ refresh }), csrf });
    await client.refresh();
    expect(await client.getAccessToken()).toBeNull();
    expect(await client.refresh()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('propagates ambiguous rotation invalidation and does not let stale work mutate it', async () => {
    let resolve!: (value: AuthClientSession) => void;
    const coordinator: RefreshCoordinator = {
      supportsCookieRefresh: true, run: async (work) => work(), publish: vi.fn(), subscribe: () => () => {},
    };
    const client = new AuthClient({ adapter: adapter({ refresh: vi.fn().mockReturnValue(new Promise<AuthClientSession>((done) => { resolve = done; })) }), csrf, refreshCoordinator: coordinator });
    const pending = client.refresh();
    await client.logout();
    resolve(session('late'));
    await pending;
    expect(client.getSnapshot().status).toBe('unauthenticated');
    expect(coordinator.publish).toHaveBeenCalledTimes(1);
  });

  it('does not restore expired persisted access sessions', async () => {
    const persistence = { load: vi.fn().mockResolvedValue({ ...session(), expiresAt: Date.now() - 1 }), save: vi.fn(), clear: vi.fn().mockResolvedValue(undefined) };
    const refresh = vi.fn().mockResolvedValue(null);
    const client = new AuthClient({ adapter: adapter({ refresh }), csrf, persistence });
    await client.bootstrap();
    expect(persistence.clear).toHaveBeenCalled();
    expect(client.getSnapshot()).toMatchObject({ status: 'unauthenticated', session: null });
  });

  it('rejects malformed session envelopes', async () => {
    const client = new AuthClient({ adapter: adapter({ login: vi.fn().mockResolvedValue({ ...session(), expiresAt: Number.NaN }) }), csrf });
    await client.login({ email: 'user@example.test', password: 'secret' });
    expect(client.getSnapshot().status).toBe('reauth_required');
  });

  it('retries an eligible protected request once after refresh', async () => {
    const client = new AuthClient({ adapter: adapter(), csrf });
    await client.login({ email: 'user@example.test', password: 'secret' });
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response('', { status: 401 })).mockResolvedValueOnce(new Response('ok'));
    const authFetch = createAuthenticatedFetch(client, 'https://api.example.test', fetchImpl);
    const response = await authFetch.fetch('/private', { replay: () => ({}), isAccessExpired: (item) => item.status === 401 });
    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('treats cross-realm / dual-bundle AuthClientError with terminal code as reauth_required', async () => {
    const crossRealmError = Object.assign(new Error('Session expired in remote bundle'), {
      name: 'AuthClientError',
      code: 'SESSION_EXPIRED',
      status: 500,
    });
    const refresh = vi.fn().mockRejectedValue(crossRealmError);
    const client = new AuthClient({ adapter: adapter({ refresh }), csrf });
    expect(await client.refresh()).toBeNull();
    expect(client.getSnapshot().status).toBe('reauth_required');
    expect(await client.refresh()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
