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
  /** `true` when running inside a recognized social or generic Android in-app WebView. */
  isInAppWebView: boolean;
  /** Identified host app or `"unknown"` for generic Android WebView (`; wv)`), else `null`. */
  app: InAppWebViewApp | null;
  /** `true` when the user agent indicates Android. */
  isAndroid: boolean;
  /** `true` when the user agent indicates iOS/iPadOS. */
  isIOS: boolean;
  /** `true` when Android `intent://` external-browser breakout is applicable. */
  canAndroidIntentBreakout: boolean;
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

/**
 * Detects whether the provided (or current browser) User-Agent belongs to a
 * social/messaging in-app WebView (Instagram, Threads, Facebook, LinkedIn, Line,
 * TikTok, WhatsApp, Snapchat, X/Twitter, WeChat, or generic Android WebView).
 */
export function detectInAppWebView(userAgent?: string): InAppWebViewInfo {
  const ua = resolveUserAgent(userAgent);

  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);

  let detectedApp: InAppWebViewApp | null = null;
  for (const matcher of WEBVIEW_MATCHERS) {
    if (matcher.pattern.test(ua)) {
      detectedApp = matcher.app;
      break;
    }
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
