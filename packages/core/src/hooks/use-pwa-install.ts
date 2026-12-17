"use client";

import { useState, useEffect, useCallback } from "react";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface PWAInstallResult {
  canInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  promptInstall: () => Promise<{ outcome: "accepted" | "dismissed" | "unsupported" }>;
}

interface PwaCaptureState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  installed: boolean;
  initialized: boolean;
  teardown: (() => void) | null;
  subscribers: Set<() => void>;
}

const pwaCaptureState: PwaCaptureState = {
  deferredPrompt: null,
  installed: false,
  initialized: false,
  teardown: null,
  subscribers: new Set(),
};

function notifyPwaSubscribers(): void {
  for (const listener of pwaCaptureState.subscribers) {
    listener();
  }
}

function detectStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const androidTwa =
    typeof document !== "undefined" && document.referrer.includes("android-app://");
  return standaloneMedia || iosStandalone || androidTwa;
}

function detectIosDevice(): boolean {
  if (typeof window === "undefined" || typeof window.navigator === "undefined") {
    return false;
  }
  const ua = (window.navigator.userAgent || "").toLowerCase();
  const platform = (window.navigator as unknown as { platform?: string }).platform || "";
  const maxTouchPoints = window.navigator.maxTouchPoints ?? 0;
  const isMSStream = Boolean((window as unknown as { MSStream?: unknown }).MSStream);
  const isClassicIos = /iphone|ipad|ipod/.test(ua);
  // iPadOS 13+ Safari reports platform "MacIntel" with multi-touch support.
  const isIpadOs = platform === "MacIntel" && maxTouchPoints > 1;
  return (isClassicIos || isIpadOs) && !isMSStream;
}

/**
 * Attaches early module-level listeners for `beforeinstallprompt` and `appinstalled`
 * before React mounts so install prompts fired during initial page load are never lost.
 *
 * Safe to invoke in SSR (returns a no-op cleanup function) and idempotent across calls.
 * Call once at your client entrypoint (e.g. `main.tsx`) before `createRoot`/`hydrateRoot`.
 */
export function initPwaInstallCapture(): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  if (pwaCaptureState.initialized && pwaCaptureState.teardown) {
    return pwaCaptureState.teardown;
  }

  const handleBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    pwaCaptureState.deferredPrompt = event as BeforeInstallPromptEvent;
    notifyPwaSubscribers();
  };

  const handleAppInstalled = () => {
    pwaCaptureState.installed = true;
    pwaCaptureState.deferredPrompt = null;
    notifyPwaSubscribers();
  };

  window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  window.addEventListener("appinstalled", handleAppInstalled);
  pwaCaptureState.initialized = true;

  const teardown = () => {
    window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.removeEventListener("appinstalled", handleAppInstalled);
    pwaCaptureState.initialized = false;
    pwaCaptureState.deferredPrompt = null;
    pwaCaptureState.installed = false;
    pwaCaptureState.teardown = null;
    notifyPwaSubscribers();
  };

  pwaCaptureState.teardown = teardown;
  return teardown;
}

/**
 * SSR-hydration-safe PWA installation hook.
 *
 * Initializes deterministically (`canInstall: false`, `isInstalled: false`, `isIOS: false`)
 * during SSR and initial client hydration, then syncs standalone display mode, iOS/iPadOS
 * detection, and any pre-mount `beforeinstallprompt` captured via `initPwaInstallCapture()`.
 */
export function usePWAInstall(): PWAInstallResult {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const syncFromEnvironment = () => {
      const standalone = detectStandaloneMode() || pwaCaptureState.installed;
      setIsInstalled(standalone);
      setIsIOS(detectIosDevice());
      if (pwaCaptureState.deferredPrompt && !standalone) {
        setDeferredPrompt(pwaCaptureState.deferredPrompt);
        setCanInstall(true);
      } else if (standalone) {
        setDeferredPrompt(null);
        setCanInstall(false);
      }
    };

    syncFromEnvironment();
    pwaCaptureState.subscribers.add(syncFromEnvironment);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      setDeferredPrompt(promptEvent);
      setCanInstall(true);
    };

    const handleAppInstalled = () => {
      pwaCaptureState.installed = true;
      pwaCaptureState.deferredPrompt = null;
      setIsInstalled(true);
      setCanInstall(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      pwaCaptureState.subscribers.delete(syncFromEnvironment);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const activePrompt = deferredPrompt ?? pwaCaptureState.deferredPrompt;
    if (!activePrompt) {
      return { outcome: "unsupported" as const };
    }

    try {
      await activePrompt.prompt();
      const choiceResult = await activePrompt.userChoice;
      if (choiceResult.outcome === "accepted") {
        setCanInstall(false);
      }
      if (pwaCaptureState.deferredPrompt === activePrompt) {
        pwaCaptureState.deferredPrompt = null;
      }
      setDeferredPrompt(null);
      return { outcome: choiceResult.outcome };
    } catch {
      if (pwaCaptureState.deferredPrompt === activePrompt) {
        pwaCaptureState.deferredPrompt = null;
      }
      setDeferredPrompt(null);
      return { outcome: "dismissed" as const };
    }
  }, [deferredPrompt]);

  return {
    canInstall,
    isInstalled,
    isIOS,
    promptInstall,
  };
}
