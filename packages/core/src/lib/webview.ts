/**
 * @file webview.ts — In-app social WebView detection, Android Intent breakout,
 * and fail-closed external link/handoff helpers.
 *
 * Pure RSC/Node-safe module. Delegates URL and hostname-allowlist validation to
 * `safeHttpUrl` / `safeAllowedHostUrl` (`./url`) — strictly fail-closed on
 * `allowedHosts: []`, trailing FQDN dots, userinfo credentials, and `http:` by default.
 */

import { safeAllowedHostUrl, safeHttpUrl } from "./url";

export type InAppWebViewApp =
  | "instagram"
  | "threads"
  | "facebook"
  | "linkedin"
  | "line"
  | "tiktok"
  | "whatsapp"
  | "snapchat"
  | "twitter"
  | "wechat"
  | "unknown";

export interface InAppWebViewInfo {
  /** `true` when running inside a recognized social, generic Android, or generic iOS WKWebView. */
  isInAppWebView: boolean;
  /** Identified host app or `"unknown"` for generic Android (`; wv)` / `; wv;`) / iOS WKWebView, else `null`. */
  app: InAppWebViewApp | null;
  /** `true` when the user agent indicates Android. */
  isAndroid: boolean;
  /** `true` when the user agent indicates iOS or iPadOS (including desktop-mode iPadOS). */
  isIOS: boolean;
  /** `true` when Android `intent://` external-browser breakout is applicable. */
  canAndroidIntentBreakout: boolean;
}

export interface DetectInAppWebViewOptions {
  /** Override `navigator.maxTouchPoints` for deterministic iPadOS desktop-mode testing. */
  maxTouchPoints?: number | undefined;
  /**
   * Override standalone PWA mode (`navigator.standalone` / `(display-mode: standalone)`).
   * Installed iOS Home-Screen PWAs omit `Safari/` in their UA string; when `standalone` is
   * `true`, they are NOT misclassified as generic iOS in-app WebViews.
   */
  standalone?: boolean | undefined;
}

export interface AndroidIntentBreakoutOptions {
  /** Android browser package target (default: `"com.android.chrome"`). */
  packageName?: string | undefined;
  /** Allow `http:` URLs in addition to `https:` (default: `false`, strict `https:`-only). */
  allowHttp?: boolean | undefined;
  /** Include `S.browser_fallback_url` for devices without the target browser installed (default: `true`). */
  includeFallbackUrl?: boolean | undefined;
}

const WEBVIEW_MATCHERS: ReadonlyArray<{ app: InAppWebViewApp; pattern: RegExp }> = [
  { app: "instagram", pattern: /\bInstagram\b/i },
  { app: "threads", pattern: /\bBarcelona\b/i },
  { app: "facebook", pattern: /\b(?:FBAN|FBAV|FB_IAB|FBIOS|FB4A|MessengerForiOS|Orca-Android)\b/i },
  { app: "linkedin", pattern: /\bLinkedInApp\b/i },
  { app: "line", pattern: /\bLine\//i },
  { app: "tiktok", pattern: /\b(?:BytedanceWebview|ByteLocale|Musical_ly|TikTok|TTWebView)\b/i },
  { app: "whatsapp", pattern: /\bWhatsApp\b/i },
  { app: "snapchat", pattern: /\bSnapchat\b/i },
  { app: "twitter", pattern: /\b(?:TwitterAndroid|Twitter for iPhone|Twitter for iPad|X-Client)\b/i },
  { app: "wechat", pattern: /\bMicroMessenger\b/i },
  // Delimiter-bounded Meta Messenger fallback placed strictly after WeChat (`MicroMessenger`) so WeChat and unrelated `*Messenger*` / `*-Messenger*` UAs are never misclassified.
  { app: "facebook", pattern: /(?:^|[\s([;])Messenger(?:Lite|Kids|Desktop)?(?=\/|[\s)\];]|$)/i },
  { app: "unknown", pattern: /;\s*wv(?=[;)\s])/i },
];

const IOS_STANDALONE_BROWSER_RE = /\b(?:Safari|CriOS|FxiOS|EdgiOS|OPiOS)\//i;
const PACKAGE_SEGMENT_RE = /^[A-Za-z_]\w*$/;

function isValidAndroidPackageName(packageName: string): boolean {
  const segments = packageName.split(".");
  if (segments.length < 2) {
    return false;
  }
  return segments.every((seg) => PACKAGE_SEGMENT_RE.test(seg));
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function resolveUserAgent(userAgent?: string): string {
  if (typeof userAgent === "string") {
    return userAgent;
  }
  if (typeof navigator !== "undefined" && typeof navigator.userAgent === "string") {
    return navigator.userAgent;
  }
  return "";
}

function resolveMaxTouchPoints(
  userAgent: string | undefined,
  options?: DetectInAppWebViewOptions
): number {
  if (typeof options?.maxTouchPoints === "number" && Number.isFinite(options.maxTouchPoints)) {
    return options.maxTouchPoints;
  }
  if (
    userAgent === undefined &&
    typeof navigator !== "undefined" &&
    typeof navigator.maxTouchPoints === "number"
  ) {
    return navigator.maxTouchPoints;
  }
  return 0;
}

function resolveStandalonePwa(
  userAgent: string | undefined,
  options?: DetectInAppWebViewOptions
): boolean {
  if (typeof options?.standalone === "boolean") {
    return options.standalone;
  }
  if (userAgent !== undefined) {
    return false;
  }
  if (
    typeof navigator !== "undefined" &&
    (navigator as { standalone?: boolean }).standalone === true
  ) {
    return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      return window.matchMedia("(display-mode: standalone)").matches;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Detects whether the provided (or current browser) User-Agent belongs to a
 * social/messaging in-app WebView (Instagram, Threads, Facebook, LinkedIn, Line,
 * TikTok, WhatsApp, Snapchat, X/Twitter, WeChat), generic Android WebView (`; wv)` / `; wv;`),
 * or generic iOS/iPadOS `WKWebView` (AppleWebKit without `Safari/`, excluding installed iOS PWAs).
 */
export function detectInAppWebView(
  userAgent?: string,
  options?: DetectInAppWebViewOptions
): InAppWebViewInfo {
  const ua = resolveUserAgent(userAgent);
  const maxTouchPoints = resolveMaxTouchPoints(userAgent, options);
  const isStandalonePwa = resolveStandalonePwa(userAgent, options);

  const isAndroid = /Android/i.test(ua);
  const isIPadOSDesktop = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || isIPadOSDesktop;

  let detectedApp: InAppWebViewApp | null = null;
  for (const matcher of WEBVIEW_MATCHERS) {
    if (matcher.pattern.test(ua)) {
      detectedApp = matcher.app;
      break;
    }
  }

  if (
    detectedApp === null &&
    isIOS &&
    !isStandalonePwa &&
    /AppleWebKit\//i.test(ua) &&
    !IOS_STANDALONE_BROWSER_RE.test(ua)
  ) {
    detectedApp = "unknown";
  }

  const isInAppWebView = detectedApp !== null;
  return {
    isInAppWebView,
    app: detectedApp,
    isAndroid,
    isIOS,
    canAndroidIntentBreakout: isInAppWebView && isAndroid,
  };
}

/**
 * Builds a strict Android Chrome `intent://` external-browser breakout URL from an
 * untrusted URL. Rejects non-`https:` schemes by default (and always rejects
 * `javascript:`, `data:`, `intent:`, `file:`, relative paths, and control characters)
 * using `safeHttpUrl` + `new URL(...)`, and sanitizes intent parameter delimiters.
 *
 * @returns Valid `intent://...#Intent;...;end` URI or `null` if invalid/disallowed.
 */
export function buildAndroidIntentBreakoutUrl(
  rawUrl: string,
  options?: AndroidIntentBreakoutOptions
): string | null {
  const canonical = safeHttpUrl(rawUrl);
  if (!canonical) {
    return null;
  }

  const packageName = options?.packageName ?? "com.android.chrome";
  if (!isValidAndroidPackageName(packageName)) {
    return null;
  }

  try {
    const parsed = new URL(canonical);
    const allowHttp = Boolean(options?.allowHttp);
    if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }

    const scheme = parsed.protocol === "https:" ? "https" : "http";
    // Omit raw `#` fragments from the `intent://` prefix so the URI always has a single `#Intent;`
    // delimiter, while preserving safe hashes inside percent-encoded `S.browser_fallback_url`.
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}`.replaceAll(";", "%3B");
    const hasInjectedIntentHash = /#intent\b/i.test(parsed.hash);
    const fallbackHref = hasInjectedIntentHash
      ? `${parsed.origin}${parsed.pathname}${parsed.search}`
      : parsed.href;
    const includeFallback = options?.includeFallbackUrl ?? true;
    const fallbackParam = includeFallback
      ? `;S.browser_fallback_url=${encodeURIComponent(fallbackHref)}`
      : "";

    return `intent://${hostAndPath}#Intent;scheme=${scheme};package=${packageName};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE${fallbackParam};end`;
  } catch {
    return null;
  }
}

export interface ExternalLinkOptions {
  /** Allow `http:` in addition to `https:` (default: `false`, fail-closed HTTPS-only). */
  allowHttp?: boolean | undefined;
  /** Target attribute (default: `"_blank"`). Adds `rel="noopener noreferrer"` when `"_blank"`. */
  target?: "_blank" | "_self" | undefined;
  /**
   * Optional exact hostname allowlist validated via `safeAllowedHostUrl` (fail-closed on `[]`).
   * Trailing FQDN dots (e.g. `example.com.`) are normalized consistently.
   */
  allowedHosts?: ReadonlyArray<string> | undefined;
}

export interface ExternalLinkProps {
  href: string;
  target?: "_blank" | "_self";
  rel?: "noopener noreferrer";
}

export interface OpenUrlSameViewOptions {
  /** Allow `http:` in addition to `https:` (default: `false`, fail-closed HTTPS-only). */
  allowHttp?: boolean | undefined;
  /** Optional exact hostname allowlist validated via `safeAllowedHostUrl` (fail-closed on `[]`). */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Custom navigation adapter (defaults to `window.location.assign`). */
  assign?: ((url: string) => void) | undefined;
}

export interface ExternalBrowserHandoffOptions extends AndroidIntentBreakoutOptions {
  /** Optional exact hostname allowlist validated via `safeAllowedHostUrl` (fail-closed on `[]`). */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Override `navigator.maxTouchPoints` for deterministic iPadOS testing. */
  maxTouchPoints?: number | undefined;
  /** Override installed PWA standalone mode detection. */
  standalone?: boolean | undefined;
}

export interface ExternalBrowserHandoffResult {
  url: string;
  method: "android-intent" | "manual" | "direct";
  isInAppWebView: boolean;
  app: InAppWebViewApp | null;
}

function validateExternalUrl(
  rawUrl: string,
  allowHttp: boolean,
  allowedHosts?: ReadonlyArray<string>
): string | null {
  if (allowedHosts !== undefined) {
    return safeAllowedHostUrl(rawUrl, allowedHosts, { httpsOnly: !allowHttp });
  }
  const canonical = safeHttpUrl(rawUrl);
  if (!canonical) return null;
  try {
    const parsed = new URL(canonical);
    if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

const ALLOWED_INTENT_PARAM_KEYS = new Set([
  "scheme",
  "package",
  "action",
  "category",
  "S.browser_fallback_url",
]);

function parseAndroidIntentParams(fragment: string): Map<string, string> | null {
  if (!fragment.startsWith("Intent;")) return null;
  const params = fragment.slice("Intent;".length, -";end".length).split(";");
  const seen = new Map<string, string>();
  for (const param of params) {
    const eq = param.indexOf("=");
    if (eq <= 0) return null;
    const key = param.slice(0, eq);
    const val = param.slice(eq + 1);
    if (!val || !ALLOWED_INTENT_PARAM_KEYS.has(key) || seen.has(key)) return null;
    seen.set(key, val);
  }
  return seen;
}

function validateIntentTargets(
  scheme: string,
  hostAndPath: string,
  encodedFallback: string | undefined,
  allowHttp: boolean,
  allowedHosts?: ReadonlyArray<string>
): boolean {
  const reconstructed = `${scheme}://${hostAndPath.replaceAll("%3B", ";")}`;
  if (!validateExternalUrl(reconstructed, allowHttp, allowedHosts)) {
    return false;
  }
  if (encodedFallback === undefined) return true;
  try {
    return Boolean(validateExternalUrl(decodeURIComponent(encodedFallback), allowHttp, allowedHosts));
  } catch {
    return false;
  }
}

/**
 * Validates a canonical Android Chrome `intent://` breakout URI produced by
 * `buildAndroidIntentBreakoutUrl` / `getExternalBrowserHandoffUrl`.
 * Rejects control characters, injected extra `#Intent;` directives, invalid package names,
 * disallowed `http:` schemes, and hosts outside `allowedHosts`.
 */
export function isSafeAndroidIntentBreakoutUrl(
  rawUrl: string,
  options?: {
    allowHttp?: boolean | undefined;
    allowedHosts?: ReadonlyArray<string> | undefined;
  }
): boolean {
  if (typeof rawUrl !== "string" || hasControlChars(rawUrl)) return false;
  if (!rawUrl.startsWith("intent://") || !rawUrl.endsWith(";end")) return false;
  const hashParts = rawUrl.split("#");
  if (hashParts.length !== 2) return false;
  const hostAndPath = (hashParts[0] ?? "").slice("intent://".length);
  if (!hostAndPath) return false;

  const seen = parseAndroidIntentParams(hashParts[1] ?? "");
  if (!seen) return false;

  const scheme = seen.get("scheme");
  const allowHttp = Boolean(options?.allowHttp);
  const validScheme = scheme === "https" || (allowHttp && scheme === "http");
  const pkg = seen.get("package");
  if (
    !validScheme ||
    !pkg ||
    !isValidAndroidPackageName(pkg) ||
    seen.get("action") !== "android.intent.action.VIEW" ||
    seen.get("category") !== "android.intent.category.BROWSABLE"
  ) {
    return false;
  }

  return validateIntentTargets(
    scheme,
    hostAndPath,
    seen.get("S.browser_fallback_url"),
    allowHttp,
    options?.allowedHosts
  );
}

/**
 * Pure SSR-safe anchor attribute helper for untrusted external URLs.
 * Fail-closed: requires `https:` by default (pass `allowHttp: true` to allow `http:`),
 * rejects userinfo credentials, and fails closed when `allowedHosts` is `[]`.
 */
export function externalLinkProps(
  rawUrl: string,
  options?: ExternalLinkOptions
): ExternalLinkProps | null {
  const canonical = validateExternalUrl(rawUrl, Boolean(options?.allowHttp), options?.allowedHosts);
  if (!canonical) return null;
  const target = options?.target ?? "_blank";
  if (target === "_blank") {
    return { href: canonical, target: "_blank", rel: "noopener noreferrer" };
  }
  return { href: canonical, target: "_self" };
}

/**
 * Navigates the current browsing context safely (SSR-safe: returns `false` when
 * `window` is unavailable and no `assign` adapter is provided).
 * Fail-closed: requires `https:` by default and fails closed when `allowedHosts` is `[]`.
 */
export function openUrlSameView(
  rawUrl: string,
  options?: OpenUrlSameViewOptions
): boolean {
  const canonical = validateExternalUrl(rawUrl, Boolean(options?.allowHttp), options?.allowedHosts);
  if (!canonical) return false;
  try {
    if (options?.assign) {
      options.assign(canonical);
      return true;
    }
    if (typeof window === "undefined" || !window.location?.assign) {
      return false;
    }
    window.location.assign(canonical);
    return true;
  } catch {
    return false;
  }
}

/**
 * Computes the safest external-browser handoff URL for in-app social WebViews.
 * - Android in-app WebView → `android-intent` Chrome `intent://` breakout URL.
 * - iOS/iPadOS in-app WebView → `manual` canonical HTTPS URL (WKWebView has no generic intent scheme).
 * - Standard browser / installed iOS PWA → `direct` canonical URL.
 */
export function getExternalBrowserHandoffUrl(
  rawUrl: string,
  userAgent?: string,
  options?: ExternalBrowserHandoffOptions
): ExternalBrowserHandoffResult | null {
  const allowHttp = Boolean(options?.allowHttp);
  const canonical = validateExternalUrl(rawUrl, allowHttp, options?.allowedHosts);
  if (!canonical) return null;

  const info = detectInAppWebView(userAgent, {
    maxTouchPoints: options?.maxTouchPoints,
    standalone: options?.standalone,
  });
  if (info.canAndroidIntentBreakout) {
    const intentUrl = buildAndroidIntentBreakoutUrl(canonical, options);
    if (!intentUrl) return null;
    return {
      url: intentUrl,
      method: "android-intent",
      isInAppWebView: true,
      app: info.app,
    };
  }
  if (info.isInAppWebView) {
    return {
      url: canonical,
      method: "manual",
      isInAppWebView: true,
      app: info.app,
    };
  }
  return {
    url: canonical,
    method: "direct",
    isInAppWebView: false,
    app: null,
  };
}

/**
 * Composable anchor-props helper for a `getExternalBrowserHandoffUrl` result.
 * Supports validated `android-intent` breakout URIs as well as `manual`/`direct` HTTPS URLs.
 */
export function externalBrowserHandoffLinkProps(
  handoff: ExternalBrowserHandoffResult | null | undefined,
  options?: ExternalLinkOptions
): ExternalLinkProps | null {
  if (!handoff) return null;
  if (handoff.method === "android-intent") {
    if (
      !isSafeAndroidIntentBreakoutUrl(handoff.url, {
        allowHttp: options?.allowHttp,
        allowedHosts: options?.allowedHosts,
      })
    ) {
      return null;
    }
    return { href: handoff.url, target: "_self" };
  }
  return externalLinkProps(handoff.url, options);
}

/**
 * Composable same-view navigation helper for a `getExternalBrowserHandoffUrl` result.
 * Validates `android-intent` breakout URIs strictly before invoking `assign` / `window.location.assign`,
 * and delegates `manual`/`direct` handoffs to `openUrlSameView`.
 */
export function openExternalBrowserHandoff(
  handoff: ExternalBrowserHandoffResult | null | undefined,
  options?: OpenUrlSameViewOptions
): boolean {
  if (!handoff) return false;
  if (handoff.method === "android-intent") {
    if (
      !isSafeAndroidIntentBreakoutUrl(handoff.url, {
        allowHttp: options?.allowHttp,
        allowedHosts: options?.allowedHosts,
      })
    ) {
      return false;
    }
    try {
      if (options?.assign) {
        options.assign(handoff.url);
        return true;
      }
      if (typeof window === "undefined" || !window.location?.assign) {
        return false;
      }
      window.location.assign(handoff.url);
      return true;
    } catch {
      return false;
    }
  }
  return openUrlSameView(handoff.url, options);
}
