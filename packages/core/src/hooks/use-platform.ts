"use client";

import { useState, useEffect } from "react";
import {
  getPlatformInfo,
  type PlatformInfo,
  triggerHaptic,
  nativeShare,
  type HapticType,
} from "../lib/platform";

/**
 * Deterministic SSR / initial-hydration platform snapshot.
 * Guarantees React 18/19 `hydrateRoot` produces zero hydration mismatches
 * before client device metrics are synchronized in `useEffect`.
 */
export const SSR_DEFAULT_PLATFORM_INFO: Readonly<PlatformInfo> = {
  isIOS: false,
  isAndroid: false,
  isMobile: false,
  isStandalone: false,
  platformName: "desktop",
  hasTouch: false,
};

export function usePlatform(): PlatformInfo & {
  triggerHaptic: (type?: HapticType) => void;
  nativeShare: (data: { title: string; text?: string; url?: string }) => Promise<boolean>;
} {
  // Deterministic initial state matching SSR output; real client capabilities hydrate in useEffect.
  const [platformInfo, setPlatformInfo] = useState<PlatformInfo>(SSR_DEFAULT_PLATFORM_INFO);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const updateInfo = () => {
      setPlatformInfo(getPlatformInfo());
    };

    updateInfo();
    window.addEventListener("resize", updateInfo);

    if (typeof window.matchMedia === "function") {
      const mediaQuery = window.matchMedia("(display-mode: standalone)");
      const handleMediaChange = () => updateInfo();

      if (mediaQuery.addEventListener) {
        mediaQuery.addEventListener("change", handleMediaChange);
      } else if ("addListener" in mediaQuery) {
        (mediaQuery as unknown as { addListener: (cb: () => void) => void }).addListener(
          handleMediaChange
        );
      }

      return () => {
        window.removeEventListener("resize", updateInfo);
        if (mediaQuery.removeEventListener) {
          mediaQuery.removeEventListener("change", handleMediaChange);
        } else if ("removeListener" in mediaQuery) {
          (mediaQuery as unknown as { removeListener: (cb: () => void) => void }).removeListener(
            handleMediaChange
          );
        }
      };
    }

    return () => {
      window.removeEventListener("resize", updateInfo);
    };
  }, []);

  return {
    ...platformInfo,
    triggerHaptic,
    nativeShare,
  };
}
