# Changelog — `@abeta.dev/core`

All notable changes to `@abeta.dev/core` are documented in this file.

## [0.28.0] - 2026-12-17

### Added
- Initial release of `@abeta.dev/core` extracting pure RSC/Node-safe utilities (`.`, `./utils`) and SSR-hydration-safe React 18/19 hooks (`./hooks`) with only `clsx` + `tailwind-merge` runtime dependencies and zero Radix UI, Lucide, or optional-peer bloat.
- Added `initPwaInstallCapture()` pre-mount event capture and iPadOS (`MacIntel` + `maxTouchPoints > 1`) detection to `usePWAInstall`.
- Exported deterministic `SSR_DEFAULT_PLATFORM_INFO` snapshot for `usePlatform`.

### Fixed
- Fixed React 19 / Vite SSR hydration mismatches in `useLocalStorage`, `usePWAInstall`, `usePlatform`, and `useOfflineQueue` by returning deterministic server-matching initial snapshots and synchronizing browser state post-mount in `useEffect`.
