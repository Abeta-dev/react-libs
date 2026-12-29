---
name: react-libs-auth
description: Implementation guide for @abeta.dev/auth (v0.43.0) — headless cookie-backed AuthClient & structural AuthClientLike, JWT payload helpers, RBAC evaluator, feature flags, RFC 8693 impersonation & cross-tab-aware createSessionHint (@abeta.dev/auth/core), React providers, hooks & ImpersonationBanner (@abeta.dev/auth/react), and accessible auth UI forms/guards/banners (@abeta.dev/auth) with single-flight refresh mutex, CSRF, and RFC 7636 PKCE.
---

# `@abeta.dev/auth` Skill (`v0.43.0`)

## Installation

```bash
npm install @abeta.dev/auth
```

## Entrypoints & Security Architecture

| Subpath | Directive | Contents |
| :--- | :--- | :--- |
| `@abeta.dev/auth/core` | **Pure TS (Zero React, Zero `'use client'`)** | `AuthClient`, `AuthClientLike`, `createAuthenticatedFetch`, `AuthClientError`, `AuthRefreshError`, RFC 7636 PKCE & OAuth URL helpers (`generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, `isValidRedirectUrl`), browser-safe JWT helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`), RBAC `createPermissionEvaluator`, feature-flag helpers (`isFeatureEnabled`, `normalizeFeatureFlagMap`, `FeatureFlagDecision`, `FeatureFlagMap`), RFC 8693 impersonation helpers (`parseImpersonationClaim`, `isImpersonationExpired`, `getImpersonationRemainingMs`, `ImpersonationClaim`, `ImpersonationMode`), one-shot TTL-bounded OAuth CSRF state store (`createOAuthStateStore` with CSPRNG `issue()`), and non-secret UX session hint (`createSessionHint` with `{ source: "local" | "storage" }` callback metadata and `{ crossTabOnly?: boolean }` subscription filtering) — in-memory access token snapshots, single-flight HttpOnly cookie refresh mutex, monotonic epoch invalidation across tabs, CSRF header injection, terminal-auth-only `reauth_required` (preserves session on transient offline/5xx network errors). |
| `@abeta.dev/auth/react` | `'use client'` | `AuthClientProvider` (StrictMode-safe caller-owned `AuthClientLike`), `AuthClientLike`, `useAuthClient`, `useAuthClientSnapshot` (`useSyncExternalStore`), `FeatureFlagContext`, `FeatureFlagProvider`, `useFeatureFlags`, `useFeatureFlag`, `ImpersonationBanner` (`ImpersonationBannerProps`, `ImpersonationBannerLabels`, `ImpersonationBannerPlacement`), plus `AuthProvider`, `useAuth`, `useToken`, `useUser`, `useOAuth`. |
| `@abeta.dev/auth/impersonation-banner` | `'use client'` (Zero-Radix leaf) | Standalone zero-Radix `ImpersonationBanner` (`showActor?: boolean`, `labels`, countdown, `onExpired`, `blockedMessage`, `placement`), `ImpersonationBannerProps`, `ImpersonationBannerLabels`, `ImpersonationBannerPlacement`, `ImpersonationClaim`, `ImpersonationMode`. |
| `@abeta.dev/auth` | `'use client'` | Full bundle adding accessible UI components (`AuthCard`, `LoginForm`, `SignUpForm`, `ForgotPasswordForm`, `OtpForm`, `OAuthButton`, `OAuthButtonGroup`, `FeatureDisabledGuard`, `ImpersonationBanner`), `OAuthButtonGroup` callback helpers (`consumeStoredOAuthData(state)` returns the one-shot `ConsumedOAuthData` `{ codeVerifier, provider }` or `null`; `clearStoredOAuthData()`), `TokenManager`, `MockAuthAdapter`, RFC 7636 PKCE helpers, JWT/RBAC/feature-flag/impersonation helpers, and `useClickBackpressure`. |
| `@abeta.dev/auth/core/use-click-backpressure` | `'use client'` | Standalone button/form submission backpressure hook (`{ execute, isPending, cancelCooldown, wrapHandler }`). |

## Security Invariants (Never Violate)

- Never persist refresh tokens in `localStorage`; rely on backend SameSite HttpOnly cookies + `CsrfProvider`.
- On an `OAuthButtonGroup` callback page, call `consumeStoredOAuthData(state)` exactly once and use the verifier it returns; it is backed by `createOAuthStateStore` (constant-time compare, per-state one-shot records, 10-minute expiry, in-memory fallback). There is no read-without-consume helper by design.
- `decodeJwtPayload` parses Web-standard Base64URL claims without verifying cryptographic signatures — never treat decoded payload claims as server-trusted authorization.
- Always pass a caller-owned `AuthClient` instance into `AuthClientProvider` so React 19 StrictMode remounts never duplicate initialization or teardown.
- `createAuthenticatedFetch` enforces same-origin safety, `redirect: 'error'`, and a single guarded retry on `ACCESS_EXPIRED` (fail-closed thereafter).
- `parseImpersonationClaim` always fails closed to `"read_only"` mode unless `"full"` is explicitly present in the RFC 8693 `act` claim and clamps `expiresAt` to the tighter of `act.exp` and outer JWT `exp` (with idempotent `< 1e10` ms/s cutoff clamping pre-April-1970 ms values to `0`, plus conflict-avoiding Tailwind v4 `className` merging on `ImpersonationBanner`). Render `ImpersonationBanner` (canonical — supersedes deprecated `@abeta.dev/ui` duplicate) as non-dismissible with `labels`, live countdown + `onExpired`, `blockedMessage`, `placement`, and a deterministic `nowMs` prop during SSR.
