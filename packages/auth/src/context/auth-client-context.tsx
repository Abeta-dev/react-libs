import * as React from 'react';
import { useSyncExternalStore } from 'react';
import type { AuthUser } from '../types/adapter';
import type { AuthClientLike, AuthClientSnapshot } from '../types/client';

const AuthClientContext = React.createContext<AuthClientLike<AuthUser> | null>(null);

export interface AuthClientProviderProps<TUser = AuthUser> {
  client: AuthClientLike<TUser>;
  children: React.ReactNode;
}

/** React subscription layer for the headless client. The client lifecycle remains caller-owned. */
export function AuthClientProvider<TUser = AuthUser>({ client, children }: AuthClientProviderProps<TUser>): React.JSX.Element {
  return <AuthClientContext.Provider value={client as unknown as AuthClientLike<AuthUser>}>{children}</AuthClientContext.Provider>;
}

export function useAuthClient<TUser = AuthUser>(): AuthClientLike<TUser> {
  const client = React.useContext(AuthClientContext);
  if (!client) throw new Error('useAuthClient must be used within an <AuthClientProvider>.');
  return client as unknown as AuthClientLike<TUser>;
}

export function useAuthClientSnapshot<TUser = AuthUser>(): AuthClientSnapshot<TUser> {
  const client = useAuthClient<TUser>();
  return useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
}
