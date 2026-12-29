import * as React from 'react';
import { clsx } from 'clsx';
import { OAuthButtonGroup } from './oauth-button-group';
import { LoginForm, type LoginFormProps } from './login-form';
import { SignUpForm, type SignUpFormProps } from './signup-form';
import { ForgotPasswordForm } from './forgot-password-form';
import { OtpForm } from './otp-form';
import { AuthContext } from '../context/auth-context';
import type { AuthSession, OAuthOptions, OAuthProvider } from '../types/adapter';

export type AuthCardMode = 'signIn' | 'signUp' | 'forgotPassword' | 'otp';

export interface AuthCardProps {
  initialMode?: AuthCardMode | undefined;
  mode?: AuthCardMode | undefined;
  onModeChange?: ((mode: AuthCardMode) => void) | undefined;
  providers?: OAuthProvider[] | undefined;
  oauthOptions?: OAuthOptions | undefined;
  title?: string | undefined;
  subtitle?: string | undefined;
  logo?: React.ReactNode | undefined;
  onSuccess?: ((session: AuthSession) => void) | undefined;
  onPasswordResetSuccess?: (() => void) | undefined;
  onError?: ((error: Error) => void) | undefined;
  loginProps?: Partial<LoginFormProps> | undefined;
  signUpProps?: Partial<SignUpFormProps> | undefined;
  otpEmail?: string | undefined;
  className?: string | undefined;
  /**
   * Cooldown / debounce duration in seconds for buttons and forms. Default: 1. Pass 0 or false to disable.
   */
  debounceSec?: number | false | undefined;
}

export const AuthCard: React.FC<AuthCardProps> = ({
  initialMode = 'signIn',
  mode: controlledMode,
  onModeChange,
  providers = ['google', 'linkedin'],
  oauthOptions,
  title,
  subtitle,
  logo,
  onSuccess,
  onPasswordResetSuccess,
  onError,
  loginProps,
  signUpProps,
  otpEmail,
  className,
  debounceSec = 1,
}) => {
  const auth = React.useContext(AuthContext);
  const [internalMode, setInternalMode] = React.useState<AuthCardMode>(initialMode);
  const currentMode = controlledMode ?? internalMode;

  const signInTabRef = React.useRef<HTMLButtonElement>(null);
  const signUpTabRef = React.useRef<HTMLButtonElement>(null);

  const baseId = React.useId();
  const signInTabId = `${baseId}-tab-signin`;
  const signUpTabId = `${baseId}-tab-signup`;
  const signInPanelId = `${baseId}-panel-signin`;
  const signUpPanelId = `${baseId}-panel-signup`;

  // OAuth failures that AuthProvider did not record (for example an adapter
  // without signInWithOAuth). Failures it did record already show in the
  // form's alert, so this banner only shows when the context has no error.
  const [oauthError, setOauthError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (auth?.error && oauthError !== null) {
      setOauthError(null);
    }
  }, [auth?.error, oauthError]);

  React.useEffect(() => {
    setOauthError(null);
  }, [currentMode]);

  const clearOAuthError = React.useCallback(() => {
    setOauthError(null);
  }, []);

  const handleOAuthError = (err: unknown, provider: OAuthProvider) => {
    const error = err instanceof Error ? err : new Error(`Failed to sign in with ${provider}`);
    setOauthError(error.message);
    onError?.(error);
  };

  const handleLoginSuccess = (session: AuthSession) => {
    setOauthError(null);
    (loginProps?.onSuccess ?? onSuccess)?.(session);
  };

  const handleSignUpSuccess = (session: AuthSession) => {
    setOauthError(null);
    (signUpProps?.onSuccess ?? onSuccess)?.(session);
  };

  const handleOtpSuccess = (session: AuthSession) => {
    setOauthError(null);
    onSuccess?.(session);
  };

  const setMode = (newMode: AuthCardMode) => {
    auth?.clearError?.();
    setOauthError(null);
    setInternalMode(newMode);
    onModeChange?.(newMode);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, tab: 'signIn' | 'signUp') => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextTab = tab === 'signIn' ? 'signUp' : 'signIn';
      setMode(nextTab);
      if (nextTab === 'signIn') {
        signInTabRef.current?.focus();
      } else {
        signUpTabRef.current?.focus();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      setMode('signIn');
      signInTabRef.current?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setMode('signUp');
      signUpTabRef.current?.focus();
    }
  };

  const defaultHeader = React.useMemo(() => {
    switch (currentMode) {
      case 'signUp':
        return {
          title: 'Create your account',
          subtitle: 'Get started in just a few minutes',
        };
      case 'forgotPassword':
        return {
          title: 'Reset password',
          subtitle: 'Receive instructions to regain access',
        };
      case 'otp':
        return {
          title: 'Verify code',
          subtitle: 'Confirm your identity with two-factor authentication',
        };
      case 'signIn':
      default:
        return {
          title: 'Welcome back',
          subtitle: 'Sign in to access your account',
        };
    }
  }, [currentMode]);

  const currentHeader = {
    title: title ?? defaultHeader.title,
    subtitle: subtitle ?? defaultHeader.subtitle,
  };

  const showSocialLogins = (currentMode === 'signIn' || currentMode === 'signUp') && providers.length > 0;

  return (
    <div
      className={clsx(
        'w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm dark:border-neutral-800 dark:bg-neutral-900',
        className
      )}
    >
      {/* Header */}
      <div className="text-center space-y-2 mb-6">
        {logo && <div className="flex justify-center mb-3">{logo}</div>}
        <h2 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
          {currentHeader.title}
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          {currentHeader.subtitle}
        </p>
      </div>

      {/* Tabs (Sign In / Sign Up) */}
      {(currentMode === 'signIn' || currentMode === 'signUp') && (
        <div
          role="tablist"
          aria-label="Authentication modes"
          className="grid grid-cols-2 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800 mb-6"
        >
          <button
            ref={signInTabRef}
            id={signInTabId}
            type="button"
            role="tab"
            tabIndex={currentMode === 'signIn' ? 0 : -1}
            aria-selected={currentMode === 'signIn'}
            aria-controls={signInPanelId}
            onClick={() => setMode('signIn')}
            onKeyDown={(e) => handleTabKeyDown(e, 'signIn')}
            className={clsx(
              'rounded-md py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
              currentMode === 'signIn'
                ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-900 dark:text-white'
                : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'
            )}
          >
            Sign In
          </button>
          <button
            ref={signUpTabRef}
            id={signUpTabId}
            type="button"
            role="tab"
            tabIndex={currentMode === 'signUp' ? 0 : -1}
            aria-selected={currentMode === 'signUp'}
            aria-controls={signUpPanelId}
            onClick={() => setMode('signUp')}
            onKeyDown={(e) => handleTabKeyDown(e, 'signUp')}
            className={clsx(
              'rounded-md py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
              currentMode === 'signUp'
                ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-900 dark:text-white'
                : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'
            )}
          >
            Create Account
          </button>
        </div>
      )}

      {/* 3PL OAuth Social Login Buttons */}
      {showSocialLogins && (
        <div className="space-y-4 mb-6">
          <OAuthButtonGroup
            providers={providers}
            options={oauthOptions}
            layout="stack"
            variant="outline"
            debounceSec={debounceSec}
            onProviderClick={() => setOauthError(null)}
            onError={handleOAuthError}
          />
          {oauthError && !auth?.error && (
            <p role="alert" className="text-sm text-destructive">
              {oauthError}
            </p>
          )}

          <div className="relative flex items-center justify-center">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-neutral-200 dark:border-neutral-800" />
            </div>
            <span className="relative bg-white px-3 text-xs uppercase tracking-wider text-neutral-400 dark:bg-neutral-900 dark:text-neutral-500">
              Or continue with email
            </span>
          </div>
        </div>
      )}

      {/* Mode Body */}
      {currentMode === 'signIn' && (
        <div
          id={signInPanelId}
          role="tabpanel"
          aria-labelledby={signInTabId}
          onChangeCapture={clearOAuthError}
          onSubmitCapture={clearOAuthError}
        >
          <LoginForm
            onError={onError}
            onForgotPasswordClick={() => setMode('forgotPassword')}
            onSignUpClick={() => setMode('signUp')}
            debounceSec={debounceSec}
            {...loginProps}
            onSuccess={handleLoginSuccess}
          />
        </div>
      )}

      {currentMode === 'signUp' && (
        <div
          id={signUpPanelId}
          role="tabpanel"
          aria-labelledby={signUpTabId}
          onChangeCapture={clearOAuthError}
          onSubmitCapture={clearOAuthError}
        >
          <SignUpForm
            onError={onError}
            onSignInClick={() => setMode('signIn')}
            debounceSec={debounceSec}
            {...signUpProps}
            onSuccess={handleSignUpSuccess}
          />
        </div>
      )}

      {currentMode === 'forgotPassword' && (
        <ForgotPasswordForm
          onSuccess={onPasswordResetSuccess}
          onError={onError}
          onBackToSignIn={() => setMode('signIn')}
          debounceSec={debounceSec}
        />
      )}

      {currentMode === 'otp' && (
        <OtpForm
          email={otpEmail}
          onSuccess={handleOtpSuccess}
          onError={onError}
          debounceSec={debounceSec}
        />
      )}
    </div>
  );
};
AuthCard.displayName = 'AuthCard';
