# Changelog

All notable changes to `@abeta.dev/auth` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.43.0] - 2026-12-29

### Security
- `OAuthButtonGroup` now keeps pending sign-ins in the canonical `createOAuthStateStore` (one `sessionStorage` record, `abeta:oauth-button-group`, keyed by CSRF state) instead of four separate `sessionStorage` keys. Each record expires after 10 minutes, is compared in constant time without leaking its length, is written in one step, cannot be replayed when storage refuses a delete, and falls back to memory when storage is blocked (private browsing). A bogus or empty `state` on the callback no longer wipes a pending sign-in, and a second sign-in no longer overwrites the first. Keys written by 0.42.0 (`abeta_oauth_*`) are removed when a sign-in starts or `clearStoredOAuthData()` runs.
- New `consumeStoredOAuthData(state)` returns the matching sign-in's `{ codeVerifier, provider }` once, or `null`.
- Sign-in failures from `OAuthButtonGroup` are no longer unhandled promise rejections: the group shows an inline `role="alert"` message, or calls the new `onError(error, provider)` prop. The button's click handler now waits for the whole sign-in attempt, so `OAuthButton`'s in-flight lock holds while the PKCE challenge is computed (rapid clicks no longer start a second flow), and an `onError` that throws is contained.
- `AuthCard` passes OAuth failures to its `onError` prop and shows one alert for them (before, the form's banner and the button group's message both showed).

### Added
- `consumeStoredOAuthData`, `clearStoredOAuthData` and `ConsumedOAuthData` are exported from the package root.

### Fixed
- An earlier 0.x changelog entry said `getStoredOAuthState`, `getStoredCodeVerifier` and `clearStoredOAuthData` were exported from `@abeta.dev/auth`. They never were (the published 0.42.0 build does not contain them), so no public API is removed; read-without-consume helpers are intentionally not added, and `consumeStoredOAuthData(state)` is the supported callback API.

### Changed
- Synchronized lockstep `0.43.0` workspace release (`@abeta.dev/react-libs@0.43.0` pins `@abeta.dev/auth@0.43.0`).

## [0.42.0] - 2026-12-28

### Changed
- Synchronized lockstep `0.42.0` workspace release (`@abeta.dev/react-libs@0.42.0` pins `@abeta.dev/auth@0.42.0`).

## [0.41.0] - 2026-12-24

### Changed
- Lockstep `0.41.0` minor release alignment for the `@abeta.dev/*` ecosystem (`@abeta.dev/react-libs@0.41.0` pins `@abeta.dev/auth@0.41.0`).

## [0.40.0] - 2026-12-24

### Fixed
- Made `toEpochMs` idempotent (`< 1e10` cutoff, clamping parsed/converted ms results `< 1e10` to `0`) in `impersonation.ts` so pre-2001 millisecond timestamps (`>= 1e10`) evaluate accurately as expired, 1970 timestamps can never be double-scaled into future years, and non-finite / `<= 0` timestamps fail closed.
- Reset `useImpersonationClock`'s `onExpired` notification ref when `isExpired` returns to `false` while normalizing `-0`/`0` and non-finite expiries via `Object.is` so `NaN` / `-0` never double-fire.
- Extracted zero-dependency bracket/paren-aware Tailwind v4 class merging into `banner-class-merge.ts` for `ImpersonationBanner` (supporting arbitrary/CSS-var overrides without false-positiving `text-shadow-*`, `text-[.875rem]`, `border-1`/`border-3`/`border-b-1`, or `bg-none`/`bg-size-*`/`bg-position-*`), switched the exit button to forced-colors-safe `focus-visible:outline-2 focus-visible:outline-transparent`, and added a bundle size gate for `packages/auth/dist/impersonation-banner.js`.

## [0.39.1] - 2026-12-24

### Changed
- Verified lockstep `0.39.1` compatibility across Vite 5/6/7/8 + Next.js App Router dual-app same-origin HttpOnly/CSRF sessions and zero unguarded browser `process` accesses.

## [0.39.0] - 2026-12-24

### Fixed
- Replaced unguarded `process.env.NODE_ENV` checks in `OAuthButtonGroup` with null-safe `isDevRuntime()` (`0` unguarded browser `process` references under Vite / native ESM), verified by the monorepo AST `process`-safety gate.

## [0.38.0] - 2026-12-23

### Changed
- Lockstep `0.38.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.37.0] - 2026-12-23

### Added
- **`createSessionHint` (`@abeta.dev/auth/core` & `@abeta.dev/auth`):** Enhanced `SessionHint.subscribe(listener, options?)` to pass `SessionHintChangeMeta` (`{ source: "local" | "storage" }` via `SessionHintChangeSource`) as the second callback argument and accept `SessionHintSubscribeOptions` (`{ crossTabOnly?: boolean }`) so cross-tab sign-out listeners suppress same-tab `markSignedIn()`/`clear()` callbacks and avoid double-logout re-entrancy while staying 100% backward compatible with `subscribe(() => void)` and `useSyncExternalStore`.

## [0.36.0] - 2026-12-22

### Added
- Added pure TypeScript, zero-React `createOAuthStateStore` (with CSPRNG `issue()` via `crypto.getRandomValues`, single-use `consume()`, TTL expiry, and fail-closed `sessionStorage` + bounded in-memory fallback) and `createSessionHint` (non-secret `"1"` UX session-presence flag with optional cross-tab `"storage"` sync) to `@abeta.dev/auth/core` and `@abeta.dev/auth`.

## [0.35.0] - 2026-12-22

### Added
- Exported `AuthRefreshError` from `@abeta.dev/auth/core` and `@abeta.dev/auth` to distinguish terminal refresh authentication failures (`401`/`403`) from transient offline or `5xx` network errors.
- Re-exported RFC 7636 PKCE and open-redirect helpers (`generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, `isValidRedirectUrl`) from `@abeta.dev/auth/core` (zero-React, SSR-safe).
- Added dedicated zero-Radix `'use client'` leaf subpath `@abeta.dev/auth/impersonation-banner` exporting `ImpersonationBanner`, `ImpersonationBannerProps`, `ImpersonationBannerLabels`, `ImpersonationBannerPlacement`, `ImpersonationClaim`, and `ImpersonationMode`.
- Added optional `showActor?: boolean` prop (default `true`) on `ImpersonationBanner` so consumers can hide the acting operator parenthetical cleanly without overriding `labels.actorFormat`.

### Fixed
- Stored `fetcher` in a ref inside `FeatureFlagProvider` so inline arrow functions never trigger infinite refetch loops, and updated `AuthClient.refresh()` to invalidate sessions with `reauth_required` strictly on terminal auth errors (`401`/`403`/`AuthRefreshError`).
- Enforced RFC 7636 §4.1 verifier validation (`43..128` unreserved ASCII characters) in `generateCodeChallenge`, blocked Unicode line/paragraph separators (`\u2028`/`\u2029`) and normalized pure `http:`/`https:` origin entries in `isValidRedirectUrl`.
- Hardened `ImpersonationBanner` to omit empty actor spans when actor fields are blank, guard async `onExit` state updates against unmount, and avoid per-tick countdown timer allocations.

## [0.34.0] - 2026-12-21

### Added
- Exported structural `AuthClientLike<TUser>` interface from `@abeta.dev/auth/core`, `@abeta.dev/auth/react`, and `@abeta.dev/auth`, implemented by `AuthClient`.
- Re-exported `ImpersonationBanner`, `ImpersonationBannerProps`, `ImpersonationBannerLabels`, and `ImpersonationBannerPlacement` directly from `@abeta.dev/auth/react`.

### Security & Fixed
- Typed `AuthClientProviderProps.client`, `useAuthClient()`, and `createAuthenticatedFetch()` against structural `AuthClientLike<TUser>` (zero `private` fields), fixing `TS2322` private-property declaration clashes when passing `new AuthClient(...)` from `@abeta.dev/auth/core` into `<AuthClientProvider>` from `@abeta.dev/auth/react`.
- Hardened `isValidRedirectUrl` against control-character (`\t`, `\n`, `\r`, `\x00`–`\x1f`, `\x7f`) and backslash open-redirect smuggling using sentinel-origin resolution and fail-closed `allowedOrigins: []` handling; replaced Node `crypto` dynamic import in PKCE helpers with universal Web Crypto `globalThis.crypto`.

## [0.33.1] - 2026-12-21

### Changed
- Lockstep `0.33.1` patch release alignment for `@abeta.dev/*` npm and GitHub Packages publication.

## [0.33.0] - 2026-12-19

### Changed
- Lockstep `0.33.0` release alignment.

## [0.32.0] - 2026-12-19

### Changed
- Lockstep `0.32.0` release alignment with monorepo compatibility matrix (`COMPATIBILITY.md`).

## [0.31.0] - 2026-12-18

### Changed
- Synchronized lockstep release to `0.31.0` (no functional changes in this package).

## [0.30.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.30.0` alongside `@abeta.dev/core` SPA resilience & in-app WebView kit, `@abeta.dev/ui` standalone secondary leaf primitives (`./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`), and `@abeta.dev/push/react` full i18n `labels` & popover focus trap.

## [0.29.0] - 2026-12-17

### Added
- Enhanced RFC 8693 `ImpersonationBanner` with `labels` (`ImpersonationBannerLabels`) i18n map, live expiry countdown badge, single-fire `onExpired` callback, transient `blockedMessage` alert (`role="alert"`), and `placement` (`"top" | "bottom" | "inline"`, `ImpersonationBannerPlacement`) styled strictly with semantic design tokens.

## [0.28.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.28.0` alongside `@abeta.dev/core`, zero-optional-peer `@abeta.dev/ui`, collision-free `tokens-base.css`, SSR-hydration-safe hooks, CSP-safe sandboxed PDF adapters, and `@abeta.dev/india` Mod-36 GSTIN checksum & FY 2026-27 integer-paise GST/TDS engine.

## [0.27.0] - 2026-12-17

### Added
- Added pure RSC/Node-safe feature-flag helpers (`FeatureFlagDecision`, `FeatureFlagMap`, `isFeatureEnabled`, `normalizeFeatureFlagMap`) and RFC 8693 `act` impersonation claim utilities (`ImpersonationMode`, `ImpersonationClaim`, `parseImpersonationClaim` with fail-closed `read_only` default, `isImpersonationExpired`) to `@abeta.dev/auth/core`.
- Added abort-safe `FeatureFlagContext`, `FeatureFlagProvider`, `useFeatureFlags`, and `useFeatureFlag` to `@abeta.dev/auth/react` and `@abeta.dev/auth`.
- Added WCAG 2.2 AA semantic-token UI components `FeatureDisabledGuard` (`data-slot="feature-disabled-guard"`) and non-dismissible `ImpersonationBanner` (`role="region"`, read-only vs. full-access badges, `>= 44px` End Session button) with Vitest + `axe-core` tests and Storybook 10 stories.

## [0.26.0] - 2026-12-16

### Changed
- Synchronized lockstep monorepo release to `0.26.0` alongside `@abeta.dev/push` (`bindAuthLogout` shared-device push revocation).

## [0.25.0] - 2026-12-15

### Changed
- Synchronized lockstep monorepo release to `0.25.0` alongside `@abeta.dev/ui` bounded CSV parsing, RAG/expiry utilities, `RagBadge`, `ExpiryAlertStrip`, and `AccessibleTabBar` badge contrast fix.

## [0.24.0] - 2026-12-14

### Changed
- Synchronized lockstep monorepo release to `0.24.0` alongside the zero-CVE export writer, lightweight `@abeta.dev/ui/hooks`, and hardened `@abeta.dev/analytics` watchdog.

## [0.23.2] - 2026-12-10

### Changed
- Synchronized lockstep monorepo release to `0.23.2` alongside hardened CI changelog/release guardrails and dev-dependency security updates.

## [0.23.1] - 2026-12-10

### Changed
- Synchronized lockstep monorepo release to `0.23.1` alongside expanded `llms-full.txt` JWT/RBAC recipes and updated offline `@abeta.dev/mcp` RAG artifacts.

## [0.23.0] - 2026-12-09

### Added
- Added browser-safe JWT payload helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`, `JwtClaims`) and prototype-safe RBAC / feature-flag policy evaluator (`createPermissionEvaluator`, `PermissionPolicy`, `PermissionEvaluator`) to `@abeta.dev/auth/core` and `@abeta.dev/auth`.

## [0.22.1] - 2026-11-29

### Changed
- Synchronized lockstep monorepo release to `0.22.1` alongside updated repo grounding docs and AI/RAG artifacts.

## [0.22.0] - 2026-11-23

### Changed
- Migrated `LoginForm`, `SignUpForm`, `ForgotPasswordForm`, `OtpForm`, and `OAuthButton` from hardcoded indigo shades to semantic design tokens (`bg-primary`, `text-primary`, `focus:border-primary`, `ring-ring`) enforced by ESLint `design-tokens` rules.
- Deduplicated `"use client"` banners in `dist/react.{js,cjs}` via `tsup` `onSuccess` hook.

## [0.21.0] - 2026-11-20

### Changed
- Synchronized package version to `0.21.0` with the monorepo release.
- Added high-intent npm discovery keywords (`react-19`, `headless`, `cookie-auth`, `csrf`, `typescript`, `abeta`), `homepage`, `bugs`, `engines` (`node >=20.0.0`), `LICENSE`, and excluded sourcemaps from published tarballs.
- Expanded `README.md` with entry-point matrix, quickstart examples for headless `AuthClient`, `createAuthenticatedFetch`, `AuthClientProvider`, and drop-in auth UI forms while preserving all security model and adapter contract documentation verbatim.

## [0.20.0] - 2026-11-10

### Changed
- Domain and author metadata transition to `abeta-dev <contact@abeta.dev>`.
- Version bumped to 0.20.0 in synchronization with the monorepo release.

## [0.3.1] - 2026-09-17

### Changed
- Updated repository metadata casing to match GitHub organization for provenance verification.

## [0.3.0] - 2026-09-17

### Added
- Added a versioned headless `AuthClient` for a single cookie-backed backend, including login, pending activation, invitation, password lifecycle, bootstrap, refresh, logout, revocation, capability discovery, and React subscription bindings.
- Added guarded authenticated fetch with backend-origin enforcement and one eligible replay after an expired-access response.

### Security
- Access credentials remain in memory by default; optional persistence is explicitly injected and refresh credentials are never modeled as persisted client state.
- Added one-flight refresh, epoch guards, cross-tab invalidation hooks, malformed-session rejection, and fail-closed handling for ambiguous cookie refresh outcomes.

## [0.2.2] - 2026-09-17

### Changed
- Added explicit package build lifecycle hooks and npm provenance configuration for the independently published workspace artifact.
- Established release verification that requires the root package to consume this exact version before it can publish.

## [0.2.1] - 2026-09-17

### Changed
- Published the backend-agnostic authentication workspace baseline used by `@abeta.dev/react-libs`.
