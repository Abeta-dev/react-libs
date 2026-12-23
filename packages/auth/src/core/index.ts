export { AuthClient } from './auth-client';
export { createAuthenticatedFetch, type AuthenticatedFetchClient, type AuthenticatedFetchOptions } from './authenticated-fetch';
export type {
  AccessSessionPersistence,
  ActivationInspection,
  AuthCapabilities,
  AuthClientAdapter,
  AuthClientLike,
  AuthClientOptions,
  AuthClientSession,
  AuthClientSnapshot,
  AuthClientStatus,
  AuthCoordinationMessage,
  CapabilityDescriptor,
  CsrfProvider,
  InvitationAccepted,
  InvitationInspection,
  PendingActivation,
  RefreshCoordinator,
} from '../types/client';
export { AuthClientError, AuthRefreshError } from '../types/client';
export {
  decodeJwtPayload,
  getTokenSecondsRemaining,
  isTokenExpired,
  type JwtClaims,
} from './jwt';
export {
  createPermissionEvaluator,
  type PermissionEvaluator,
  type PermissionPolicy,
} from './permissions';
export {
  isFeatureEnabled,
  normalizeFeatureFlagMap,
  type FeatureFlagDecision,
  type FeatureFlagMap,
} from './feature-flags';
export {
  IMPERSONATION_ERROR_CODES,
  IMPERSONATION_HEADERS,
  getImpersonationRemainingMs,
  isImpersonationExpired,
  parseImpersonationClaim,
  type ImpersonationClaim,
  type ImpersonationErrorCode,
  type ImpersonationMode,
} from './impersonation';
export {
  generateOAuthState,
  generateCodeVerifier,
  generateCodeChallenge,
  isValidRedirectUrl,
} from './pkce';
export {
  createOAuthStateStore,
  type OAuthStateConsumeFailureReason,
  type OAuthStateConsumeResult,
  type OAuthStateStorage,
  type OAuthStateStore,
  type OAuthStateStoreOptions,
} from './oauth-state-store';
export {
  createSessionHint,
  type SessionHint,
  type SessionHintChangeMeta,
  type SessionHintChangeSource,
  type SessionHintListener,
  type SessionHintOptions,
  type SessionHintStorage,
  type SessionHintSubscribeOptions,
} from './session-hint';
