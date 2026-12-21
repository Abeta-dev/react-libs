import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { AuthClient, createAuthenticatedFetch, type AuthClientLike as CoreAuthClientLike } from '../../core/index';
import {
  AuthClientProvider,
  ImpersonationBanner,
  useAuthClient,
  useAuthClientSnapshot,
  type AuthClientLike as ReactAuthClientLike,
} from '../../react';
import type { AuthClientAdapter, AuthClientSession, AuthClientSnapshot, CsrfProvider } from '../../types/client';

const csrf: CsrfProvider = { getToken: vi.fn().mockResolvedValue('csrf') };
const session = (): AuthClientSession => ({ user: { id: 'user-1', email: 'user@example.test' }, accessToken: 'access', expiresAt: Date.now() + 300_000 });
function adapter(overrides: Partial<AuthClientAdapter> = {}): AuthClientAdapter {
  return {
    login: vi.fn().mockResolvedValue(session()), signup: vi.fn(), inspectActivation: vi.fn(), completeActivation: vi.fn(), resendActivation: vi.fn(),
    inspectInvitation: vi.fn(), acceptInvitation: vi.fn(), forgotPassword: vi.fn(), inspectPasswordReset: vi.fn(),
    resetPassword: vi.fn(), changePassword: vi.fn(), me: vi.fn(), refresh: vi.fn().mockResolvedValue(null), logout: vi.fn(), ...overrides,
  };
}

function Snapshot() {
  const value = useAuthClientSnapshot();
  return <output>{value.status}:{value.session?.user.id ?? 'none'}</output>;
}

describe('AuthClientProvider', () => {
  it('does not destroy a caller-owned client across StrictMode remounts', () => {
    const client = new AuthClient({ adapter: adapter(), csrf });
    render(<React.StrictMode><AuthClientProvider client={client}><Snapshot /></AuthClientProvider></React.StrictMode>);
    expect(screen.getByText('restoring:none')).toBeTruthy();
    expect(client.getSnapshot().status).toBe('restoring');
  });

  it('rerenders DOM snapshots for login and logout transitions', async () => {
    const client = new AuthClient({ adapter: adapter(), csrf });
    render(<AuthClientProvider client={client}><Snapshot /></AuthClientProvider>);
    await act(() => client.login({ email: 'user@example.test', password: 'secret' }));
    expect(screen.getByText('authenticated:user-1')).toBeTruthy();
    await act(() => client.logout());
    expect(screen.getByText('unauthenticated:none')).toBeTruthy();
  });

  it('accepts structural AuthClientLike without private-property clashes and exports ImpersonationBanner from @abeta.dev/auth/react', async () => {
    const snap: AuthClientSnapshot = { status: 'authenticated', session: session(), epoch: 1, error: null };
    const structuralClient: CoreAuthClientLike = {
      getSnapshot: () => snap,
      subscribe: () => () => undefined,
      bootstrap: async () => snap,
      login: async () => session(),
      signup: async () => ({ status: 'activation_required', accepted: true }),
      inspectActivation: async () => ({ status: 'valid' }),
      completeActivation: async () => undefined,
      resendActivation: async () => ({ status: 'activation_required', accepted: true }),
      inspectInvitation: async () => ({ status: 'valid', requiresLogin: false }),
      acceptInvitation: async () => ({ accepted: true }),
      forgotPassword: async () => undefined,
      inspectPasswordReset: async () => ({ status: 'valid' }),
      resetPassword: async () => undefined,
      changePassword: async () => undefined,
      me: async () => snap.session!.user,
      capabilities: async () => ({}),
      getAccessToken: async () => 'structural-token',
      refresh: async () => 'structural-token',
      logout: async () => undefined,
      revokeAll: async () => undefined,
      destroy: () => undefined,
    };

    const reactClient: ReactAuthClientLike = structuralClient;
    const fetchImpl = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    const authFetch = createAuthenticatedFetch(reactClient, 'https://api.example.test', fetchImpl);
    await authFetch.fetch('/me');
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    function ClientConsumer() {
      const c = useAuthClient();
      return <span data-testid="auth-status">{c.getSnapshot().status}</span>;
    }

    render(
      <AuthClientProvider client={structuralClient}>
        <ClientConsumer />
        <ImpersonationBanner
          claim={{ actorId: 'ops_1', subjectId: 'user-1', mode: 'read_only' }}
          nowMs={1_800_000_000_000}
        />
      </AuthClientProvider>
    );

    expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    expect(screen.getByRole('region', { name: 'Active impersonation session' })).toBeInTheDocument();
  });
});
