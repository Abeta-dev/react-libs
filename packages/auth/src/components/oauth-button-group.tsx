import * as React from 'react';
import { clsx } from 'clsx';
import { OAuthButton, type OAuthButtonProps } from './oauth-button';
import type { OAuthOptions, OAuthProvider } from '../types/adapter';
import { useOAuth } from '../context/hooks';
import {
  generateOAuthState,
  generateCodeVerifier,
  generateCodeChallenge,
  isValidRedirectUrl,
} from '../core/pkce';
import { createOAuthStateStore, type OAuthStateStore } from '../core/oauth-state-store';
import { resolveBrowserStorage } from '../core/storage-utils';

/** What the group keeps for each pending sign-in, keyed by its CSRF state. */
interface PendingSignIn {
  codeVerifier: string;
  provider: OAuthProvider;
}

/** Storage key for the group's pending sign-ins (one JSON record per tab, see `createOAuthStateStore`). */
const BUTTON_GROUP_STORE_KEY = 'abeta:oauth-button-group';

/** Keys written by 0.42.0 and earlier, removed best-effort so an old verifier does not linger. */
const LEGACY_STORE_KEYS = [
  'abeta_oauth_state',
  'abeta_oauth_code_verifier',
  'abeta_oauth_provider',
  'abeta_oauth_expires_at',
] as const;

let pendingStore: OAuthStateStore<PendingSignIn> | null = null;

/**
 * One store per page so its in-memory fallback (private browsing, blocked
 * storage) is shared by the buttons and the callback helpers.
 */
function getPendingStore(): OAuthStateStore<PendingSignIn> {
  pendingStore ??= createOAuthStateStore<PendingSignIn>({
    storageKey: BUTTON_GROUP_STORE_KEY,
    // Read the clock on each call so mocked or fake clocks apply.
    now: () => Date.now(),
  });
  return pendingStore;
}

function removeLegacyKeys(): void {
  const storage = resolveBrowserStorage('sessionStorage');
  if (storage === null) return;
  for (const key of LEGACY_STORE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Best effort: the legacy keys hold nothing the store reads.
    }
  }
}

function isPendingSignIn(value: unknown): value is PendingSignIn {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.codeVerifier === 'string' &&
    record.codeVerifier.length > 0 &&
    typeof record.provider === 'string' &&
    record.provider.length > 0
  );
}

function isDevRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    process !== null &&
    typeof process.env === 'object' &&
    process.env !== null &&
    process.env.NODE_ENV !== 'production'
  );
}

export interface ConsumedOAuthData {
  codeVerifier: string;
  provider: OAuthProvider;
}

/**
 * Checks the `state` returned to your OAuth callback against the sign-ins that
 * `OAuthButtonGroup` started in this tab. On a match it returns that sign-in's
 * PKCE verifier and provider and deletes the record, so it can be used once.
 * Returns null when the state is empty, unknown, expired or already used; an
 * unknown state leaves other pending sign-ins in place. Backed by
 * `createOAuthStateStore` (constant-time compare, 10-minute expiry, in-memory
 * fallback when `sessionStorage` is unavailable).
 */
export function consumeStoredOAuthData(returnedState: string): ConsumedOAuthData | null {
  if (typeof returnedState !== 'string' || returnedState.length === 0) return null;
  try {
    const result = getPendingStore().consume(returnedState);
    if (!result.valid || !isPendingSignIn(result.payload)) return null;
    return { codeVerifier: result.payload.codeVerifier, provider: result.payload.provider };
  } catch {
    return null;
  }
}

/** Deletes every pending sign-in that `OAuthButtonGroup` stored in this tab. */
export function clearStoredOAuthData(): void {
  try {
    getPendingStore().clear();
  } catch {
    // The store already fails closed; nothing else to do here.
  }
  removeLegacyKeys();
}

/** Drops one pending sign-in, for example after its provider call failed. */
function discardPendingSignIn(state: string): void {
  try {
    getPendingStore().consume(state);
  } catch {
    // Best effort; the record still expires on its own.
  }
}

export interface OAuthButtonGroupProps {
  providers?: OAuthProvider[] | undefined;
  layout?: 'stack' | 'grid' | undefined;
  variant?: OAuthButtonProps['variant'] | undefined;
  iconOnly?: boolean | undefined;
  onProviderClick?: ((provider: OAuthProvider) => void) | undefined;
  options?: OAuthOptions | undefined;
  className?: string | undefined;
  disabled?: boolean | undefined;
  /**
   * Cooldown / debounce duration in seconds. Default: 1. Pass 0 or false to disable.
   */
  debounceSec?: number | false | undefined;
  /**
   * Allowed origins for redirectUrl validation. If omitted, same-origin is enforced.
   */
  allowedOrigins?: string[] | undefined;
  /**
   * Called when a sign-in cannot start (for example the provider call rejects).
   * Without it, the group shows a short error message under the buttons.
   */
  onError?: ((error: unknown, provider: OAuthProvider) => void) | undefined;
}

export const OAuthButtonGroup: React.FC<OAuthButtonGroupProps> = ({
  providers = ['google', 'linkedin'],
  layout = 'stack',
  variant = 'outline',
  iconOnly = false,
  onProviderClick,
  options,
  className,
  disabled = false,
  debounceSec = 1,
  allowedOrigins,
  onError,
}) => {
  const { signInWithOAuth, isConnecting, activeProvider } = useOAuth();
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const handleSignIn = async (provider: OAuthProvider): Promise<void> => {
    onProviderClick?.(provider);

    // 1. Security Check: Validate redirectUrl origin if provided
    if (options?.redirectUrl) {
      const isValid = isValidRedirectUrl(options.redirectUrl, allowedOrigins);
      if (!isValid) {
        if (isDevRuntime()) {
          console.error('[OAuthButtonGroup] Blocked untrusted redirect URL:', options.redirectUrl);
        }
        return;
      }
    }

    // 2. Generate cryptographically secure state parameter (CSRF protection)
    const state = options?.state ?? generateOAuthState();
    if (!state || state.length < 16) {
      throw new Error('Failed to generate cryptographically secure OAuth state parameter');
    }
    if (isDevRuntime()) {
      console.debug(`[OAuthButtonGroup] Generated verified state nonce for provider: ${provider}`);
    }

    // 3. PKCE code generation (RFC 7636)
    const codeVerifier = options?.codeVerifier ?? generateCodeVerifier();
    const codeChallenge =
      options?.codeChallenge ?? (await generateCodeChallenge(codeVerifier));

    // Keep the PKCE verifier for the callback, keyed by this sign-in's CSRF state.
    // One atomic write per sign-in; falls back to memory if storage is unavailable.
    getPendingStore().save(state, { codeVerifier, provider });
    removeLegacyKeys();

    const enhancedOptions: OAuthOptions = {
      ...options,
      state,
      codeVerifier,
      codeChallenge,
      codeChallengeMethod: options?.codeChallengeMethod ?? 'S256',
    };

    try {
      const session = await signInWithOAuth(provider, enhancedOptions);
      // A session here means the adapter finished the exchange in-page (popup
      // flow), so the stored verifier is no longer needed.
      if (session) discardPendingSignIn(state);
    } catch (err) {
      discardPendingSignIn(state);
      if (isDevRuntime()) {
        console.error('[OAuthButtonGroup] OAuth sign in error:', err);
      }
      throw err;
    }
  };

  // Returns a promise that settles only when the whole sign-in attempt is over,
  // so OAuthButton's click backpressure keeps its in-flight lock across the
  // async PKCE and provider steps. It never rejects: failures go to onError or
  // the inline message, and an onError that throws is contained here.
  const startSignIn = async (provider: OAuthProvider): Promise<void> => {
    setErrorMessage(null);
    try {
      await handleSignIn(provider);
    } catch (err: unknown) {
      if (onError) {
        try {
          onError(err, provider);
        } catch (callbackErr: unknown) {
          if (isDevRuntime()) {
            console.error('[OAuthButtonGroup] onError callback threw:', callbackErr);
          }
        }
      } else {
        setErrorMessage('Sign-in could not start. Please try again.');
      }
    }
  };

  return (
    <div
      role="group"
      aria-label="Third-party authentication options"
      className={clsx(
        layout === 'grid' ? 'grid grid-cols-2 gap-3' : 'flex flex-col gap-2.5',
        className
      )}
    >
      {providers.map((provider) => (
        <OAuthButton
          key={provider}
          provider={provider}
          variant={variant}
          iconOnly={iconOnly}
          isLoading={isConnecting && activeProvider === provider}
          disabled={disabled || isConnecting}
          debounceSec={debounceSec}
          onClick={() => startSignIn(provider)}
        />
      ))}
      {errorMessage && (
        <p role="alert" className="col-span-full text-sm text-destructive">
          {errorMessage}
        </p>
      )}
    </div>
  );
};
OAuthButtonGroup.displayName = 'OAuthButtonGroup';
