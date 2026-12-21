'use client';

export { AuthClientProvider, type AuthClientProviderProps, useAuthClient, useAuthClientSnapshot } from './context/auth-client-context';
export type { AuthClientLike } from './types/client';
export { AuthContext, AuthProvider, type AuthContextValue, type AuthProviderProps, type AuthStatus } from './context/auth-context';
export { useAuth, useOAuth, useToken, useUser } from './context/hooks';
export {
  FeatureFlagContext,
  FeatureFlagProvider,
  type FeatureFlagContextValue,
  type FeatureFlagProviderProps,
  useFeatureFlag,
  useFeatureFlags,
} from './context/feature-flag-context';
export {
  ImpersonationBanner,
  type ImpersonationBannerLabels,
  type ImpersonationBannerPlacement,
  type ImpersonationBannerProps,
} from './components/impersonation-banner';
