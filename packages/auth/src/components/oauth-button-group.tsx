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

export const OAUTH_STORAGE_KEYS = {
  STATE: 'abeta_oauth_state',
  VERIFIER: 'abeta_oauth_code_verifier',
  PROVIDER: 'abeta_oauth_provider',
  EXPIRES_AT: 'abeta_oauth_expires_at',
} as const;

/** How long a stored OAuth state and PKCE verifier stay valid: 10 minutes. */
export const OAUTH_STORAGE_TTL_MS = 10 * 60 * 1000;

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function storageExpiryFromNow(): string {
  return String(Date.now() + OAUTH_STORAGE_TTL_MS);
}

/** Returns false and clears the stored data once the stored expiry has passed. */
function storedDataIsFresh(): boolean {
  const raw = sessionStorage.getItem(OAUTH_STORAGE_KEYS.EXPIRES_AT);
  const expiresAt = raw === null ? Number.NaN : Number(raw);
  if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
    clearStoredOAuthData();
    return false;
  }
  return true;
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

/** Returns the pending OAuth state, or null when none is stored or it is older than OAUTH_STORAGE_TTL_MS. */
export function getStoredOAuthState(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return storedDataIsFresh() ? sessionStorage.getItem(OAUTH_STORAGE_KEYS.STATE) : null;
  } catch {
    return null;
  }
}

/** Returns the pending PKCE verifier, or null when none is stored or it is older than OAUTH_STORAGE_TTL_MS. */
export function getStoredCodeVerifier(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return storedDataIsFresh() ? sessionStorage.getItem(OAUTH_STORAGE_KEYS.VERIFIER) : null;
  } catch {
    return null;
  }
}

export interface ConsumedOAuthData {
  codeVerifier: string;
  provider: string | null;
}

/**
 * Checks the `state` returned to your OAuth callback against the stored one and,
 * whatever the outcome, clears the stored data so it can be used only once.
 * Returns the PKCE verifier and provider on a match, or null when the state is
 * missing, expired or different.
 */
export function consumeStoredOAuthData(returnedState: string): ConsumedOAuthData | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!storedDataIsFresh()) return null;
    const state = sessionStorage.getItem(OAUTH_STORAGE_KEYS.STATE);
    const codeVerifier = sessionStorage.getItem(OAUTH_STORAGE_KEYS.VERIFIER);
    const provider = sessionStorage.getItem(OAUTH_STORAGE_KEYS.PROVIDER);
    clearStoredOAuthData();
    if (!state || !codeVerifier || !returnedState || !timingSafeEqual(state, returnedState)) {
      return null;
    }
    return { codeVerifier, provider };
  } catch {
    return null;
  }
}

export function clearStoredOAuthData(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(OAUTH_STORAGE_KEYS.STATE);
    sessionStorage.removeItem(OAUTH_STORAGE_KEYS.VERIFIER);
    sessionStorage.removeItem(OAUTH_STORAGE_KEYS.PROVIDER);
    sessionStorage.removeItem(OAUTH_STORAGE_KEYS.EXPIRES_AT);
  } catch {
    // Graceful error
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

    // Persist PKCE verifier and CSRF state in sessionStorage across full-page redirects
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(OAUTH_STORAGE_KEYS.STATE, state);
        sessionStorage.setItem(OAUTH_STORAGE_KEYS.VERIFIER, codeVerifier);
        sessionStorage.setItem(OAUTH_STORAGE_KEYS.PROVIDER, provider);
        sessionStorage.setItem(OAUTH_STORAGE_KEYS.EXPIRES_AT, storageExpiryFromNow());
      } catch {
        // Fallback for private browsing or strict storage policies
      }
    }

    const enhancedOptions: OAuthOptions = {
      ...options,
      state,
      codeVerifier,
      codeChallenge,
      codeChallengeMethod: options?.codeChallengeMethod ?? 'S256',
    };

    try {
      await signInWithOAuth(provider, enhancedOptions);
    } catch (err) {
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
      clearStoredOAuthData();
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
