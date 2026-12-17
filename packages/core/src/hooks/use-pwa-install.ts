"use client";

import { useState, useEffect, useCallback } from "react";
import { getPlatformInfo } from "../lib/platform";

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

function clearCapturedPrompt(prompt: BeforeInstallPromptEvent): void {
  if (pwaCaptureState.deferredPrompt === prompt) {
    pwaCaptureState.deferredPrompt = null;
    notifyPwaSubscribers();
  }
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
 * detection via `getPlatformInfo()`, and any pre-mount `beforeinstallprompt` captured via
 * `initPwaInstallCapture()`.
 */
export function usePWAInstall(): PWAInstallResult {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const syncFromEnvironment = () => {
      const platform = getPlatformInfo();
      const standalone = platform.isStandalone || pwaCaptureState.installed;
      setIsInstalled(standalone);
      setIsIOS(platform.isIOS);
      if (pwaCaptureState.deferredPrompt && !standalone) {
        setDeferredPrompt(pwaCaptureState.deferredPrompt);
        setCanInstall(true);
      } else {
        setDeferredPrompt(null);
        setCanInstall(false);
      }
    };

    syncFromEnvironment();
    pwaCaptureState.subscribers.add(syncFromEnvironment);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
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
      return { outcome: choiceResult.outcome };
    } catch {
      return { outcome: "dismissed" as const };
    } finally {
      setCanInstall(false);
      setDeferredPrompt(null);
      clearCapturedPrompt(activePrompt);
    }
  }, [deferredPrompt]);

  return { canInstall, isInstalled, isIOS, promptInstall };
}
