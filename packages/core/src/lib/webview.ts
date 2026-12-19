/**
 * @file webview.ts — In-app social WebView detection & Android Intent breakout helper.
 *
 * Pure RSC/Node-safe module. Validates all URLs via `safeHttpUrl` + `new URL(...)`
 * before constructing Android Chrome `intent://` breakout links.
 */

import { safeHttpUrl } from "./url";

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
  /** Identified host app or `"unknown"` for generic Android (`; wv)`) / iOS WKWebView, else `null`. */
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
  { app: "twitter", pattern: /\b(?:TwitterAndroid|Twitter for iPhone|Twitter for iPad|X-Client)\b|\bTwitter\b/i },
  { app: "wechat", pattern: /\bMicroMessenger\b/i },
  { app: "unknown", pattern: /;\s*wv\)/i },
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

function resolveUserAgent(userAgent?: string): string {
  if (typeof userAgent === "string") {
    return userAgent;
  }
  if (typeof navigator !== "undefined" && typeof navigator.userAgent === "string") {
    return navigator.userAgent;
  }
  return "";
}

function resolveMaxTouchPoints(userAgent: string | undefined, options?: DetectInAppWebViewOptions): number {
  if (typeof options?.maxTouchPoints === "number" && Number.isFinite(options.maxTouchPoints)) {
    return options.maxTouchPoints;
  }
  if (userAgent === undefined && typeof navigator !== "undefined" && typeof navigator.maxTouchPoints === "number") {
    return navigator.maxTouchPoints;
  }
  return 0;
}

/**
 * Detects whether the provided (or current browser) User-Agent belongs to a
 * social/messaging in-app WebView (Instagram, Threads, Facebook, LinkedIn, Line,
 * TikTok, WhatsApp, Snapchat, X/Twitter, WeChat), generic Android WebView (`; wv)`),
 * or generic iOS/iPadOS `WKWebView` (AppleWebKit without `Safari/`).
 */
export function detectInAppWebView(
  userAgent?: string,
  options?: DetectInAppWebViewOptions
): InAppWebViewInfo {
  const ua = resolveUserAgent(userAgent);
  const maxTouchPoints = resolveMaxTouchPoints(userAgent, options);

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

  if (detectedApp === null && isIOS && /AppleWebKit\//i.test(ua) && !IOS_STANDALONE_BROWSER_RE.test(ua)) {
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
  /** Allow `http:` in addition to `https:` (default: `true`). */
  allowHttp?: boolean | undefined;
  /** Target attribute (default: `"_blank"`). Adds `rel="noopener noreferrer"` when `"_blank"`. */
  target?: "_blank" | "_self" | undefined;
  /** Optional exact hostname allowlist checked via `new URL(...)` (never substring matching). */
  allowedHosts?: ReadonlyArray<string> | undefined;
}

export interface ExternalLinkProps {
  href: string;
  target?: "_blank" | "_self";
  rel?: "noopener noreferrer";
}

export interface OpenUrlSameViewOptions {
  /** Allow `http:` in addition to `https:` (default: `true`). */
  allowHttp?: boolean | undefined;
  /** Optional exact hostname allowlist checked via `new URL(...)` (never substring matching). */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Custom navigation adapter (defaults to `window.location.assign`). */
  assign?: ((url: string) => void) | undefined;
}

export interface ExternalBrowserHandoffOptions extends AndroidIntentBreakoutOptions {
  /** Optional exact hostname allowlist checked via `new URL(...)` (never substring matching). */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Override `navigator.maxTouchPoints` for deterministic iPadOS testing. */
  maxTouchPoints?: number | undefined;
}

export interface ExternalBrowserHandoffResult {
  url: string;
  method: "android-intent" | "manual" | "direct";
  isInAppWebView: boolean;
  app: InAppWebViewApp | null;
}

function parseValidatedExternalUrl(
  rawUrl: string,
  allowHttp: boolean,
  allowedHosts?: ReadonlyArray<string>
): URL | null {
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
    if (allowedHosts && allowedHosts.length > 0) {
      const host = parsed.hostname.toLowerCase();
      const matched = allowedHosts.some((allowed) => allowed.trim().toLowerCase() === host);
      if (!matched) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Pure SSR-safe anchor attribute helper for untrusted external URLs.
 * Returns `null` when the URL fails strict scheme/credential/host validation.
 */
export function externalLinkProps(
  rawUrl: string,
  options?: ExternalLinkOptions
): ExternalLinkProps | null {
  const parsed = parseValidatedExternalUrl(rawUrl, options?.allowHttp ?? true, options?.allowedHosts);
  if (!parsed) return null;
  const target = options?.target ?? "_blank";
  if (target === "_blank") {
    return { href: parsed.href, target: "_blank", rel: "noopener noreferrer" };
  }
  return { href: parsed.href, target: "_self" };
}

/**
 * Navigates the current browsing context safely (SSR-safe: returns `false` when
 * `window` is unavailable and no `assign` adapter is provided).
 */
export function openUrlSameView(
  rawUrl: string,
  options?: OpenUrlSameViewOptions
): boolean {
  const parsed = parseValidatedExternalUrl(rawUrl, options?.allowHttp ?? true, options?.allowedHosts);
  if (!parsed) return false;
  try {
    if (options?.assign) {
      options.assign(parsed.href);
      return true;
    }
    if (typeof window === "undefined" || !window.location?.assign) {
      return false;
    }
    window.location.assign(parsed.href);
    return true;
  } catch {
    return false;
  }
}

/**
 * Computes the safest external-browser handoff URL for in-app social WebViews.
 * - Android in-app WebView → `android-intent` Chrome `intent://` breakout URL.
 * - iOS/iPadOS in-app WebView → `manual` canonical HTTPS URL (WKWebView has no generic intent scheme).
 * - Standard browser → `direct` canonical URL.
 */
export function getExternalBrowserHandoffUrl(
  rawUrl: string,
  userAgent?: string,
  options?: ExternalBrowserHandoffOptions
): ExternalBrowserHandoffResult | null {
  const allowHttp = Boolean(options?.allowHttp);
  const parsed = parseValidatedExternalUrl(rawUrl, allowHttp, options?.allowedHosts);
  if (!parsed) return null;

  const info = detectInAppWebView(userAgent, { maxTouchPoints: options?.maxTouchPoints });
  if (info.canAndroidIntentBreakout) {
    const intentUrl = buildAndroidIntentBreakoutUrl(parsed.href, options);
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
      url: parsed.href,
      method: "manual",
      isInAppWebView: true,
      app: info.app,
    };
  }
  return {
    url: parsed.href,
    method: "direct",
    isInAppWebView: false,
    app: null,
  };
}
