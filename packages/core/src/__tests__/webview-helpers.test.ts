import { describe, expect, it, vi } from "vitest";
import {
  externalLinkProps,
  getExternalBrowserHandoffUrl,
  openUrlSameView,
} from "../lib/webview";

const ANDROID_IG_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 310.0.0.0";
const IOS_FB_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C62 [FBAN/FBIOS;FBAV/440.0.0.0]";
const DESKTOP_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

describe("@abeta.dev/core webview external link & handoff helpers (UP-18)", () => {
  describe("externalLinkProps", () => {
    it("returns rel=noopener noreferrer for _blank external links", () => {
      expect(externalLinkProps("https://example.com/docs")).toEqual({
        href: "https://example.com/docs",
        target: "_blank",
        rel: "noopener noreferrer",
      });
    });

    it("supports _self without rel and enforces allowHttp=false", () => {
      expect(externalLinkProps("http://example.com/a", { target: "_self" })).toEqual({
        href: "http://example.com/a",
        target: "_self",
      });
      expect(externalLinkProps("http://example.com/a", { allowHttp: false })).toBeNull();
    });

    it("rejects dangerous schemes, credentials, and subdomain spoofing", () => {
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
    it("dispatches validated URL via injectable assign adapter and rejects invalid URLs", () => {
      const assign = vi.fn();
      expect(openUrlSameView("https://example.com/pay", { assign })).toBe(true);
      expect(assign).toHaveBeenCalledWith("https://example.com/pay");

      expect(openUrlSameView("javascript:alert(1)", { assign })).toBe(false);
      expect(
        openUrlSameView("https://example.com.attacker.test", {
          assign,
          allowedHosts: ["example.com"],
        })
      ).toBe(false);
      expect(assign).toHaveBeenCalledTimes(1);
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

  describe("getExternalBrowserHandoffUrl", () => {
    it("returns android-intent breakout inside Android in-app WebViews", () => {
      const res = getExternalBrowserHandoffUrl("https://example.com/checkout?a=1", ANDROID_IG_UA);
      expect(res?.method).toBe("android-intent");
      expect(res?.isInAppWebView).toBe(true);
      expect(res?.app).toBe("instagram");
      expect(res?.url).toContain("intent://example.com/checkout?a=1#Intent;");
    });

    it("returns manual handoff inside iOS WKWebView and direct outside WebView", () => {
      const ios = getExternalBrowserHandoffUrl("https://example.com/checkout", IOS_FB_UA);
      expect(ios).toEqual({
        url: "https://example.com/checkout",
        method: "manual",
        isInAppWebView: true,
        app: "facebook",
      });

      const direct = getExternalBrowserHandoffUrl("https://example.com/checkout", DESKTOP_CHROME_UA);
      expect(direct).toEqual({
        url: "https://example.com/checkout",
        method: "direct",
        isInAppWebView: false,
        app: null,
      });
    });

    it("blocks http by default, credentials, invalid schemes, and spoofed hosts", () => {
      expect(getExternalBrowserHandoffUrl("http://example.com/", ANDROID_IG_UA)).toBeNull();
      expect(getExternalBrowserHandoffUrl("https://u:p@example.com/", DESKTOP_CHROME_UA)).toBeNull();
      expect(getExternalBrowserHandoffUrl("javascript:alert(1)", ANDROID_IG_UA)).toBeNull();
      expect(
        getExternalBrowserHandoffUrl("https://example.com.evil.test/", ANDROID_IG_UA, {
          allowedHosts: ["example.com"],
        })
      ).toBeNull();
    });
  });
});
