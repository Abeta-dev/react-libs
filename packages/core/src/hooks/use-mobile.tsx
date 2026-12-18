"use client";

import * as React from "react";

const MOBILE_BREAKPOINT = 768;
const MOBILE_MEDIA_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`;

function getMobileSnapshot(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  }
  return window.innerWidth < MOBILE_BREAKPOINT;
}

function getServerMobileSnapshot(): boolean {
  return false;
}

export function useIsMobile(): boolean {
  const subscribe = React.useCallback((callback: () => void) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return () => {};
    }
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    mql.addEventListener("change", callback);
    return () => mql.removeEventListener("change", callback);
  }, []);

  return React.useSyncExternalStore(subscribe, getMobileSnapshot, getServerMobileSnapshot);
}
