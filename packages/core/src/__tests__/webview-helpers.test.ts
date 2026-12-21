import { describe, expect, it, vi } from "vitest";
import {
  detectInAppWebView,
  externalBrowserHandoffLinkProps,
  externalLinkProps,
  getExternalBrowserHandoffUrl,
  isSafeAndroidIntentBreakoutUrl,
  openExternalBrowserHandoff,
  openUrlSameView,
} from "../lib/webview";

const ANDROID_IG_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 310.0.0.0";
const ANDROID_WV_SEMICOLON_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const IOS_FB_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C62 [FBAN/FBIOS;FBAV/440.0.0.0]";
const IOS_PWA_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const DESKTOP_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const TWITTERBOT_UA = "Twitterbot/1.0";

describe("@abeta.dev/core webview external link & handoff helpers (UP-18)", () => {
  describe("detectInAppWebView edge cases", () => {
    it("matches Android `; wv;`, excludes Twitterbot, and excludes installed iOS PWAs (standalone=true)", () => {
      const wvSemi = detectInAppWebView(ANDROID_WV_SEMICOLON_UA);
      expect(wvSemi.isInAppWebView).toBe(true);
      expect(wvSemi.app).toBe("unknown");
      expect(wvSemi.canAndroidIntentBreakout).toBe(true);

      const bot = detectInAppWebView(TWITTERBOT_UA);
      expect(bot.isInAppWebView).toBe(false);
      expect(bot.app).toBeNull();

      // Generic iOS WebKit UA without standalone flag is treated as WKWebView
      expect(detectInAppWebView(IOS_PWA_UA).isInAppWebView).toBe(true);
      // Installed iOS Home-Screen PWA (standalone: true) must NOT be misclassified as in-app WebView
      const pwa = detectInAppWebView(IOS_PWA_UA, { standalone: true });
      expect(pwa.isInAppWebView).toBe(false);
      expect(pwa.app).toBeNull();
      expect(pwa.isIOS).toBe(true);
    });
  });

  describe("externalLinkProps", () => {
    it("returns rel=noopener noreferrer for _blank external links and fails closed on http by default", () => {
      expect(externalLinkProps("https://example.com/docs")).toEqual({
        href: "https://example.com/docs",
        target: "_blank",
        rel: "noopener noreferrer",
      });
      // Consistent fail-closed HTTPS-only default across all webview helpers
      expect(externalLinkProps("http://example.com/a")).toBeNull();
      expect(externalLinkProps("http://example.com/a", { target: "_self", allowHttp: true })).toEqual({
        href: "http://example.com/a",
        target: "_self",
      });
    });

    it("fails closed on empty allowedHosts: [], normalizes FQDN trailing dots, and blocks spoofed hosts", () => {
      // Fail-closed on empty allowlist (delegated to safeAllowedHostUrl)
      expect(externalLinkProps("https://example.com/ok", { allowedHosts: [] })).toBeNull();
      expect(externalLinkProps("https://evil.example/phish", { allowedHosts: [] })).toBeNull();

      // FQDN trailing dot normalized safely
      expect(
        externalLinkProps("https://example.com./ok", { allowedHosts: ["example.com"] })
      ).toEqual({
        href: "https://example.com./ok",
        target: "_blank",
        rel: "noopener noreferrer",
      });

      expect(externalLinkProps("javascript:alert(1)")).toBeNull();
      expect(externalLinkProps("data:text/html,<script>alert(1)</script>")).toBeNull();
      expect(externalLinkProps("https://user:pass@example.com/")).toBeNull();
      expect(
        externalLinkProps("https://example.com.evil.test/login", { allowedHosts: ["example.com"] })
      ).toBeNull();
      expect(
        externalLinkProps("https://evil-example.com/login", { allowedHosts: ["example.com"] })
      ).toBeNull();
      expect(
        externalLinkProps("https://example.com/ok", { allowedHosts: ["example.com"] })
      ).toEqual({
        href: "https://example.com/ok",
        target: "_blank",
        rel: "noopener noreferrer",
      });
    });
  });

  describe("openUrlSameView", () => {
    it("dispatches validated URL via injectable assign adapter and fails closed on http, invalid URLs, and allowedHosts: []", () => {
      const assign = vi.fn();
      expect(openUrlSameView("https://example.com/pay", { assign })).toBe(true);
      expect(assign).toHaveBeenCalledWith("https://example.com/pay");

      expect(openUrlSameView("http://example.com/pay", { assign })).toBe(false);
      expect(openUrlSameView("http://example.com/pay", { assign, allowHttp: true })).toBe(true);
      expect(openUrlSameView("https://example.com/pay", { assign, allowedHosts: [] })).toBe(false);
      expect(openUrlSameView("javascript:alert(1)", { assign })).toBe(false);
      expect(
        openUrlSameView("https://example.com.attacker.test", {
          assign,
          allowedHosts: ["example.com"],
        })
      ).toBe(false);
      expect(assign).toHaveBeenCalledTimes(2);
    });

    it("is SSR-safe when window is undefined and returns false when assign throws", () => {
      const origWindow = globalThis.window;
      // @ts-expect-error simulating SSR without window
      delete globalThis.window;
      try {
        expect(openUrlSameView("https://example.com/ssr")).toBe(false);
      } finally {
        globalThis.window = origWindow;
      }

      const throwingAssign = () => {
        throw new Error("blocked");
      };
      expect(openUrlSameView("https://example.com/ok", { assign: throwingAssign })).toBe(false);
    });
  });

  describe("getExternalBrowserHandoffUrl & composable handoff helpers", () => {
    it("returns android-intent breakout inside Android in-app WebViews and composes with openExternalBrowserHandoff & externalBrowserHandoffLinkProps", () => {
      const res = getExternalBrowserHandoffUrl("https://example.com/checkout?a=1", ANDROID_IG_UA, {
        allowedHosts: ["example.com"],
      });
      expect(res?.method).toBe("android-intent");
      expect(res?.isInAppWebView).toBe(true);
      expect(res?.app).toBe("instagram");
      expect(res?.url).toContain("intent://example.com/checkout?a=1#Intent;");

      const assign = vi.fn();
      expect(
        openExternalBrowserHandoff(res, { assign, allowedHosts: ["example.com"] })
      ).toBe(true);
      expect(assign).toHaveBeenCalledWith(res?.url);

      expect(
        externalBrowserHandoffLinkProps(res, { allowedHosts: ["example.com"] })
      ).toEqual({
        href: res?.url,
        target: "_self",
      });

      // Composable helpers still enforce host allowlist & fail closed on tampered intent URIs
      expect(
        openExternalBrowserHandoff(res, { assign, allowedHosts: ["other.example"] })
      ).toBe(false);
      expect(
        isSafeAndroidIntentBreakoutUrl(
          "intent://evil.test/#Intent;scheme=javascript;package=com.android.chrome;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"
        )
      ).toBe(false);
      expect(
        openExternalBrowserHandoff(
          {
            url: "intent://example.com/#Intent;scheme=https;package=com.android.chrome;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.injected=1;end",
            method: "android-intent",
            isInAppWebView: true,
            app: "instagram",
          },
          { assign }
        )
      ).toBe(false);
    });

    it("returns manual handoff inside iOS WKWebView and direct outside WebView (including installed iOS PWA)", () => {
      const ios = getExternalBrowserHandoffUrl("https://example.com/checkout", IOS_FB_UA);
      expect(ios).toEqual({
        url: "https://example.com/checkout",
        method: "manual",
        isInAppWebView: true,
        app: "facebook",
      });
      expect(externalBrowserHandoffLinkProps(ios)).toEqual({
        href: "https://example.com/checkout",
        target: "_blank",
        rel: "noopener noreferrer",
      });

      const direct = getExternalBrowserHandoffUrl("https://example.com/checkout", DESKTOP_CHROME_UA);
      expect(direct).toEqual({
        url: "https://example.com/checkout",
        method: "direct",
        isInAppWebView: false,
        app: null,
      });

      const pwaDirect = getExternalBrowserHandoffUrl("https://example.com/checkout", IOS_PWA_UA, {
        standalone: true,
      });
      expect(pwaDirect?.method).toBe("direct");
      expect(pwaDirect?.isInAppWebView).toBe(false);
    });

    it("blocks http by default, credentials, invalid schemes, spoofed hosts, and allowedHosts: []", () => {
      expect(getExternalBrowserHandoffUrl("http://example.com/", ANDROID_IG_UA)).toBeNull();
      expect(getExternalBrowserHandoffUrl("https://u:p@example.com/", DESKTOP_CHROME_UA)).toBeNull();
      expect(getExternalBrowserHandoffUrl("javascript:alert(1)", ANDROID_IG_UA)).toBeNull();
      expect(
        getExternalBrowserHandoffUrl("https://example.com/", ANDROID_IG_UA, {
          allowedHosts: [],
        })
      ).toBeNull();
      expect(
        getExternalBrowserHandoffUrl("https://example.com.evil.test/", ANDROID_IG_UA, {
          allowedHosts: ["example.com"],
        })
      ).toBeNull();
    });
  });
});
