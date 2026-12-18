"use client";

import { useEffect, useRef, useState } from "react";

export type EffectiveConnectionType = "slow-2g" | "2g" | "3g" | "4g" | "unknown";
export type ConnectionQualityTier = "offline" | "slow" | "good";

export interface ConnectionQualityInfo {
  /** Browser online status (`navigator.onLine`). */
  online: boolean;
  /** Network Information API effective connection type (`"unknown"` when unsupported). */
  effectiveType: EffectiveConnectionType;
  /** User data-saver preference (`navigator.connection.saveData`). */
  saveData: boolean;
  /** Estimated downlink bandwidth in Mbps, or `null` when unavailable. */
  downlink: number | null;
  /** Estimated round-trip time in milliseconds, or `null` when unavailable. */
  rtt: number | null;
  /** `true` when online on a constrained/data-saver/low-downlink/high-RTT connection. */
  isSlow: boolean;
  /** Coarse connection quality tier: `"offline" | "slow" | "good"`. */
  quality: ConnectionQualityTier;
}

export interface UseConnectionQualityOptions {
  /** Downlink Mbps threshold below which an online connection is classified as `"slow"` (default: `1.5`). */
  slowDownlinkMbps?: number | undefined;
  /** Round-trip time ms threshold at or above which an online connection is classified as `"slow"` (default: `500`). */
  slowRttMs?: number | undefined;
}

interface NetworkInformationLike {
  effectiveType?: string | undefined;
  saveData?: boolean | undefined;
  downlink?: number | undefined;
  rtt?: number | undefined;
  addEventListener?: ((type: string, listener: () => void) => void) | undefined;
  removeEventListener?: ((type: string, listener: () => void) => void) | undefined;
}

interface NavigatorWithConnection extends Navigator {
  connection?: NetworkInformationLike | undefined;
  mozConnection?: NetworkInformationLike | undefined;
  webkitConnection?: NetworkInformationLike | undefined;
}

/**
 * Deterministic SSR & initial-hydration connection quality snapshot.
 * Guarantees React 18/19 `hydrateRoot` produces zero hydration mismatches
 * before live browser network metrics synchronize inside `useEffect`.
 */
export const SSR_DEFAULT_CONNECTION_QUALITY: Readonly<ConnectionQualityInfo> = {
  online: true,
  effectiveType: "unknown",
  saveData: false,
  downlink: null,
  rtt: null,
  isSlow: false,
  quality: "good",
};

function parseEffectiveType(raw: string | undefined): EffectiveConnectionType {
  if (raw === "slow-2g" || raw === "2g" || raw === "3g" || raw === "4g") {
    return raw;
  }
  return "unknown";
}

function getNetworkConnection(): NetworkInformationLike | null {
  try {
    if (typeof navigator === "undefined") {
      return null;
    }
    const nav = navigator as NavigatorWithConnection;
    return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
  } catch {
    return null;
  }
}

function readOnlineSafe(): boolean {
  try {
    return typeof navigator === "undefined" ? true : navigator.onLine !== false;
  } catch {
    return true;
  }
}

function readConnectionMetrics(conn: NetworkInformationLike | null): {
  effectiveType: EffectiveConnectionType;
  saveData: boolean;
  downlink: number | null;
  rtt: number | null;
} {
  if (!conn) {
    return { effectiveType: "unknown", saveData: false, downlink: null, rtt: null };
  }
  try {
    const effectiveType = parseEffectiveType(conn.effectiveType);
    const saveData = Boolean(conn.saveData);
    const downlink =
      typeof conn.downlink === "number" && Number.isFinite(conn.downlink) ? conn.downlink : null;
    const rtt = typeof conn.rtt === "number" && Number.isFinite(conn.rtt) ? conn.rtt : null;
    return { effectiveType, saveData, downlink, rtt };
  } catch {
    return { effectiveType: "unknown", saveData: false, downlink: null, rtt: null };
  }
}

function readConnectionQuality(slowDownlinkMbps: number, slowRttMs: number): ConnectionQualityInfo {
  if (typeof navigator === "undefined") {
    return SSR_DEFAULT_CONNECTION_QUALITY;
  }
  const online = readOnlineSafe();
  const { effectiveType, saveData, downlink, rtt } = readConnectionMetrics(getNetworkConnection());

  const isLowDownlink = slowDownlinkMbps > 0 && downlink !== null && downlink >= 0 && downlink < slowDownlinkMbps;
  const isHighRtt = slowRttMs > 0 && rtt !== null && rtt >= slowRttMs;
  const isSlow =
    online &&
    (saveData || effectiveType === "slow-2g" || effectiveType === "2g" || isLowDownlink || isHighRtt);

  let quality: ConnectionQualityTier = "good";
  if (!online) {
    quality = "offline";
  } else if (isSlow) {
    quality = "slow";
  }

  return {
    online,
    effectiveType,
    saveData,
    downlink,
    rtt,
    isSlow,
    quality,
  };
}

function isSameConnectionQuality(a: ConnectionQualityInfo, b: ConnectionQualityInfo): boolean {
  return (
    a.online === b.online &&
    a.effectiveType === b.effectiveType &&
    a.saveData === b.saveData &&
    a.downlink === b.downlink &&
    a.rtt === b.rtt &&
    a.isSlow === b.isSlow &&
    a.quality === b.quality
  );
}

/**
 * SSR-hydration-safe hook tracking browser connectivity (`navigator.onLine`) and
 * Network Information API hints (`effectiveType`, `saveData`, `downlink`, `rtt`).
 *
 * Returns `SSR_DEFAULT_CONNECTION_QUALITY` during SSR and initial hydration, then
 * synchronizes live network changes post-mount inside `useEffect`.
 */
export function useConnectionQuality(
  options?: UseConnectionQualityOptions
): ConnectionQualityInfo {
  const slowDownlinkMbps =
    typeof options?.slowDownlinkMbps === "number" && Number.isFinite(options.slowDownlinkMbps)
      ? Math.max(0, options.slowDownlinkMbps)
      : 1.5;
  const slowRttMs =
    typeof options?.slowRttMs === "number" && Number.isFinite(options.slowRttMs)
      ? Math.max(0, options.slowRttMs)
      : 500;

  const [info, setInfo] = useState<ConnectionQualityInfo>(SSR_DEFAULT_CONNECTION_QUALITY);
  const infoRef = useRef<ConnectionQualityInfo>(SSR_DEFAULT_CONNECTION_QUALITY);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const sync = () => {
      const next = readConnectionQuality(slowDownlinkMbps, slowRttMs);
      if (isSameConnectionQuality(infoRef.current, next)) {
        return;
      }
      infoRef.current = next;
      setInfo((prev) => (isSameConnectionQuality(prev, next) ? prev : next));
    };

    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);

    const conn = getNetworkConnection();
    try {
      conn?.addEventListener?.("change", sync);
    } catch {
      // Ignore restricted WebView NetworkInformation listener errors.
    }

    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      try {
        conn?.removeEventListener?.("change", sync);
      } catch {
        // Ignore restricted WebView NetworkInformation listener errors.
      }
    };
  }, [slowDownlinkMbps, slowRttMs]);

  return info;
}
