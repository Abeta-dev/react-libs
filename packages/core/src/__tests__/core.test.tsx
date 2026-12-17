import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { cn, safeHttpUrl, buildCsv, escapeHtml } from "../index";
import { parseCsv } from "../utils";
import {
  useLocalStorage,
  usePWAInstall,
  initPwaInstallCapture,
  usePlatform,
  SSR_DEFAULT_PLATFORM_INFO,
  useOfflineQueue,
} from "../hooks/index";

describe("@abeta.dev/core — Pure Utilities & SSR-Safe Hooks", () => {
  const originalUserAgent = navigator.userAgent;
  const originalPlatform = navigator.platform;
  const originalMaxTouchPoints = navigator.maxTouchPoints;
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(navigator, "userAgent", {
      value: originalUserAgent,
      configurable: true,
    });
    Object.defineProperty(navigator, "platform", {
      value: originalPlatform,
      configurable: true,
    });
    Object.defineProperty(navigator, "maxTouchPoints", {
      value: originalMaxTouchPoints,
      configurable: true,
    });
    Object.defineProperty(navigator, "onLine", {
      value: true,
      configurable: true,
    });
    Object.defineProperty(window, "innerWidth", {
      value: originalInnerWidth,
      configurable: true,
    });
  });

  it("exports pure RSC-safe utilities from root and ./utils", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(safeHttpUrl("https://abeta.dev/docs")).toBe("https://abeta.dev/docs");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(escapeHtml("<script>alert(1)</script>")).toBe("&lt;script&gt;alert(1)&lt;/script&gt;");
    const csv = buildCsv(["name", "formula"], [["Alice", "=1+1"]]);
    expect(csv).toContain("'=1+1");
    const parsed = parseCsv("name,score\nAlice,95");
    expect(parsed.rows).toHaveLength(1);
  });

  it("hydrates useLocalStorage from localStorage post-mount and syncs across tabs", () => {
    window.localStorage.setItem("core-theme", JSON.stringify("dark"));
    const { result } = renderHook(() => useLocalStorage("core-theme", "light"));
    expect(result.current[0]).toBe("dark");

    act(() => {
      result.current[1]("system");
    });
    expect(result.current[0]).toBe("system");
    expect(JSON.parse(window.localStorage.getItem("core-theme") ?? '""')).toBe("system");
  });

  describe("usePWAInstall & initPwaInstallCapture", () => {
    let cleanupCapture: (() => void) | null = null;

    afterEach(() => {
      cleanupCapture?.();
      cleanupCapture = null;
    });

    it("captures early beforeinstallprompt fired before React mount via initPwaInstallCapture", async () => {
      cleanupCapture = initPwaInstallCapture();

      const promptMock = vi.fn().mockResolvedValue(undefined);
      const earlyEvent = new Event("beforeinstallprompt") as unknown as {
        preventDefault: () => void;
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
      };
      const preventSpy = vi.spyOn(earlyEvent, "preventDefault");
      earlyEvent.prompt = promptMock;
      earlyEvent.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });

      // Dispatch BEFORE mounting the hook
      window.dispatchEvent(earlyEvent as unknown as Event);
      expect(preventSpy).toHaveBeenCalledTimes(1);

      const { result } = renderHook(() => usePWAInstall());
      expect(result.current.canInstall).toBe(true);

      let outcome: { outcome: string } | undefined;
      await act(async () => {
        outcome = await result.current.promptInstall();
      });

      expect(promptMock).toHaveBeenCalledTimes(1);
      expect(outcome?.outcome).toBe("accepted");
      expect(result.current.canInstall).toBe(false);
    });

    it("detects iPadOS 13+ (MacIntel + maxTouchPoints > 1) as iOS", () => {
      Object.defineProperty(navigator, "userAgent", {
        value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
        configurable: true,
      });
      Object.defineProperty(navigator, "platform", {
        value: "MacIntel",
        configurable: true,
      });
      Object.defineProperty(navigator, "maxTouchPoints", {
        value: 5,
        configurable: true,
      });

      const { result } = renderHook(() => usePWAInstall());
      expect(result.current.isIOS).toBe(true);
    });
  });

  it("exposes deterministic SSR_DEFAULT_PLATFORM_INFO and syncs usePlatform post-mount", () => {
    expect(SSR_DEFAULT_PLATFORM_INFO).toEqual({
      isIOS: false,
      isAndroid: false,
      isMobile: false,
      isStandalone: false,
      platformName: "desktop",
      hasTouch: false,
    });

    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile",
      configurable: true,
    });

    const { result } = renderHook(() => usePlatform());
    expect(result.current.isAndroid).toBe(true);
    expect(result.current.isMobile).toBe(true);
    expect(result.current.platformName).toBe("android");
  });

  it("syncs useOfflineQueue online status post-mount when starting offline", () => {
    Object.defineProperty(navigator, "onLine", {
      get: () => false,
      configurable: true,
    });

    const { result } = renderHook(() =>
      useOfflineQueue<{ id: string }>({
        dbName: "core_offline_db",
        storeName: "core_offline_store",
      })
    );
    expect(result.current.isOnline).toBe(false);
  });
});
