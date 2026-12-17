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
  /** `true` when online on a constrained/data-saver/low-downlink connection. */
  isSlow: boolean;
  /** Coarse connection quality tier: `"offline" | "slow" | "good"`. */
  quality: ConnectionQualityTier;
}

export interface UseConnectionQualityOptions {
  /** Downlink Mbps threshold below which an online connection is classified as `"slow"` (default: `1.5`). */
  slowDownlinkMbps?: number | undefined;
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
  if (typeof navigator === "undefined") {
    return null;
  }
  const nav = navigator as NavigatorWithConnection;
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

function readConnectionQuality(slowDownlinkMbps: number): ConnectionQualityInfo {
  if (typeof navigator === "undefined") {
    return SSR_DEFAULT_CONNECTION_QUALITY;
  }
  const online = navigator.onLine !== false;
  const conn = getNetworkConnection();
  const effectiveType = parseEffectiveType(conn?.effectiveType);
  const saveData = Boolean(conn?.saveData);
  const downlink =
    typeof conn?.downlink === "number" && Number.isFinite(conn.downlink) ? conn.downlink : null;
  const rtt = typeof conn?.rtt === "number" && Number.isFinite(conn.rtt) ? conn.rtt : null;

  const isSlow =
    online &&
    (saveData ||
      effectiveType === "slow-2g" ||
      effectiveType === "2g" ||
      (slowDownlinkMbps > 0 && downlink !== null && downlink >= 0 && downlink < slowDownlinkMbps));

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

  const [info, setInfo] = useState<ConnectionQualityInfo>(SSR_DEFAULT_CONNECTION_QUALITY);
  const infoRef = useRef<ConnectionQualityInfo>(SSR_DEFAULT_CONNECTION_QUALITY);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const sync = () => {
      const next = readConnectionQuality(slowDownlinkMbps);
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
    conn?.addEventListener?.("change", sync);

    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      conn?.removeEventListener?.("change", sync);
    };
  }, [slowDownlinkMbps]);

  return info;
}
