export type WebVitalName = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";

export type WebVitalRating = "good" | "needs-improvement" | "poor";

export interface WebVitalMetric {
  name: WebVitalName;
  value: number;
  rating: WebVitalRating;
  id: string;
  delta?: number | undefined;
  navigationType?: string | undefined;
}

export interface WebVitalInput {
  name: string;
  value: number;
  id?: string | undefined;
  rating?: WebVitalRating | undefined;
  delta?: number | undefined;
  navigationType?: string | undefined;
}

export interface WebVitalsAnalyticsReporterOptions {
  eventName?: string | undefined;
  extraMetadata?: Record<string, unknown> | undefined;
  onError?: ((error: unknown) => void) | undefined;
}

export const WEB_VITAL_THRESHOLDS: Readonly<Record<WebVitalName, readonly [number, number]>> =
  Object.freeze({
    LCP: Object.freeze([2500, 4000] as const),
    INP: Object.freeze([200, 500] as const),
    CLS: Object.freeze([0.1, 0.25] as const),
    FCP: Object.freeze([1800, 3000] as const),
    TTFB: Object.freeze([800, 1800] as const),
  });

interface LayoutShiftEntryLike extends PerformanceEntry {
  value?: number | undefined;
  hadRecentInput?: boolean | undefined;
}

interface EventTimingEntryLike extends PerformanceEntry {
  interactionId?: number | undefined;
}

interface NavigationTimingEntryLike extends PerformanceEntry {
  responseStart?: number | undefined;
  activationStart?: number | undefined;
  type?: string | undefined;
}

interface ExtendedObserverInit extends PerformanceObserverInit {
  durationThreshold?: number | undefined;
}

let metricCounter = 0;

function nextMetricId(name: WebVitalName): string {
  metricCounter += 1;
  return `v1-${name}-${Date.now()}-${metricCounter}`;
}

function getThresholds(name: WebVitalName): readonly [number, number] {
  switch (name) {
    case "LCP":
      return WEB_VITAL_THRESHOLDS.LCP;
    case "INP":
      return WEB_VITAL_THRESHOLDS.INP;
    case "CLS":
      return WEB_VITAL_THRESHOLDS.CLS;
    case "FCP":
      return WEB_VITAL_THRESHOLDS.FCP;
    case "TTFB":
      return WEB_VITAL_THRESHOLDS.TTFB;
  }
}

function isWebVitalName(value: string): value is WebVitalName {
  return (
    value === "LCP" ||
    value === "INP" ||
    value === "CLS" ||
    value === "FCP" ||
    value === "TTFB"
  );
}

function isWebVitalRating(value: unknown): value is WebVitalRating {
  return value === "good" || value === "needs-improvement" || value === "poor";
}

export function rateWebVital(name: WebVitalName, value: number): WebVitalRating {
  if (!Number.isFinite(value) || value < 0) return "poor";
  const [goodMax, poorMin] = getThresholds(name);
  if (value <= goodMax) return "good";
  if (value <= poorMin) return "needs-improvement";
  return "poor";
}

function safeObserve(
  options: ExtendedObserverInit,
  onEntries: (entries: readonly PerformanceEntry[], observer: PerformanceObserver) => void,
  observers: PerformanceObserver[]
): boolean {
  try {
    const observer = new PerformanceObserver((list, obs) => {
      onEntries(list.getEntries(), obs);
    });
    observer.observe(options);
    observers.push(observer);
    return true;
  } catch {
    return false;
  }
}

function computeInpFromInteractions(interactions: ReadonlyMap<number, number>): number | null {
  if (interactions.size === 0) return null;
  const sorted = Array.from(interactions.values()).sort((a, b) => b - a);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length / 50));
  return sorted.at(idx) ?? null;
}

interface ClsTrackerState {
  observed: boolean;
  maxSessionValue: number;
  currentSessionValue: number;
  sessionStart: number;
  lastShiftTime: number;
}

function recordLayoutShifts(entries: readonly PerformanceEntry[], state: ClsTrackerState): void {
  for (const raw of entries) {
    const entry = raw as LayoutShiftEntryLike;
    if (entry.hadRecentInput === true || typeof entry.value !== "number") continue;
    state.observed = true;
    const withinGap = entry.startTime - state.lastShiftTime < 1000;
    const withinWindow = entry.startTime - state.sessionStart < 5000;
    if (state.currentSessionValue > 0 && withinGap && withinWindow) {
      state.currentSessionValue += entry.value;
    } else {
      state.currentSessionValue = entry.value;
      state.sessionStart = entry.startTime;
    }
    state.lastShiftTime = entry.startTime;
    if (state.currentSessionValue > state.maxSessionValue) {
      state.maxSessionValue = state.currentSessionValue;
    }
  }
}

function recordInteractionEntries(
  entries: readonly PerformanceEntry[],
  interactions: Map<number, number>
): void {
  for (const raw of entries) {
    const entry = raw as EventTimingEntryLike;
    const id = entry.interactionId;
    if (typeof id !== "number" || id <= 0 || !Number.isFinite(entry.duration)) continue;
    const prev = interactions.get(id) ?? 0;
    if (entry.duration > prev) {
      interactions.set(id, entry.duration);
    }
    if (interactions.size > 200) {
      const oldestKey = interactions.keys().next().value;
      if (oldestKey !== undefined) interactions.delete(oldestKey);
    }
  }
}

interface ObserverRuntimeState {
  latestLcp: number | null;
  navigationType?: string | undefined;
  clsState: ClsTrackerState;
  interactions: Map<number, number>;
}

function attachVitalObservers(
  state: ObserverRuntimeState,
  emitOnce: (name: WebVitalName, value: number) => void,
  observers: PerformanceObserver[]
): void {
  safeObserve({ type: "navigation", buffered: true }, (entries, obs) => {
    const nav = entries.at(0) as NavigationTimingEntryLike | undefined;
    if (!nav || typeof nav.responseStart !== "number") return;
    if (typeof nav.type === "string") state.navigationType = nav.type;
    const activationStart = typeof nav.activationStart === "number" ? nav.activationStart : 0;
    emitOnce("TTFB", Math.max(0, nav.responseStart - activationStart));
    obs.disconnect();
  }, observers);

  safeObserve({ type: "paint", buffered: true }, (entries, obs) => {
    for (const entry of entries) {
      if (entry.name === "first-contentful-paint") {
        emitOnce("FCP", entry.startTime);
        obs.disconnect();
        break;
      }
    }
  }, observers);

  safeObserve({ type: "largest-contentful-paint", buffered: true }, (entries) => {
    const last = entries.at(-1);
    if (last && Number.isFinite(last.startTime)) {
      state.latestLcp = last.startTime;
    }
  }, observers);

  safeObserve({ type: "layout-shift", buffered: true }, (entries) => {
    recordLayoutShifts(entries, state.clsState);
  }, observers);

  const eventObserved = safeObserve(
    { type: "event", buffered: true, durationThreshold: 40 },
    (entries) => recordInteractionEntries(entries, state.interactions),
    observers
  );
  if (!eventObserved) {
    safeObserve(
      { type: "event", buffered: true },
      (entries) => recordInteractionEntries(entries, state.interactions),
      observers
    );
  }
}

export function observeWebVitals(onMetric: (metric: WebVitalMetric) => void): () => void {
  if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return () => {};
  }

  const observers: PerformanceObserver[] = [];
  const emitted = new Set<WebVitalName>();
  const state: ObserverRuntimeState = {
    latestLcp: null,
    clsState: {
      observed: false,
      maxSessionValue: 0,
      currentSessionValue: 0,
      sessionStart: 0,
      lastShiftTime: 0,
    },
    interactions: new Map<number, number>(),
  };

  const emitOnce = (name: WebVitalName, value: number): void => {
    if (emitted.has(name) || !Number.isFinite(value) || value < 0) return;
    emitted.add(name);
    const metric: WebVitalMetric = {
      name,
      value,
      rating: rateWebVital(name, value),
      id: nextMetricId(name),
      ...(state.navigationType !== undefined ? { navigationType: state.navigationType } : {}),
    };
    try {
      onMetric(metric);
    } catch {
      // Best-effort isolation: observer callback errors must never crash the page.
    }
  };

  attachVitalObservers(state, emitOnce, observers);

  const flushFinalMetrics = (): void => {
    if (state.latestLcp !== null) emitOnce("LCP", state.latestLcp);
    if (state.clsState.observed) emitOnce("CLS", state.clsState.maxSessionValue);
    const inp = computeInpFromInteractions(state.interactions);
    if (inp !== null) emitOnce("INP", inp);
  };

  const handleVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      flushFinalMetrics();
    }
  };

  window.addEventListener("pagehide", flushFinalMetrics);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  let disconnected = false;
  return () => {
    if (disconnected) return;
    disconnected = true;
    for (const observer of observers) {
      try {
        observer.disconnect();
      } catch {
        // Ignore browser observer disconnect errors.
      }
    }
    window.removeEventListener("pagehide", flushFinalMetrics);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
  };
}

function resolveMetricRating(metric: WebVitalInput): WebVitalRating | undefined {
  if (isWebVitalRating(metric.rating)) {
    return metric.rating;
  }
  if (isWebVitalName(metric.name)) {
    return rateWebVital(metric.name, metric.value);
  }
  return undefined;
}

export function createWebVitalsAnalyticsReporter(
  sink: { track: (name: string, metadata?: Record<string, unknown>) => unknown },
  options?: WebVitalsAnalyticsReporterOptions
): (metric: WebVitalInput) => void {
  const eventName = options?.eventName ?? "web_vital";

  const reportError = (err: unknown): void => {
    if (!options?.onError) return;
    try {
      options.onError(err);
    } catch {
      // Ignore reporter error handler failures.
    }
  };

  return (metric: WebVitalInput): void => {
    if (!metric || typeof metric.name !== "string" || !Number.isFinite(metric.value)) {
      return;
    }
    const scaledValue = Math.round(
      metric.name === "CLS" ? metric.value * 1000 : metric.value
    );
    const resolvedRating = resolveMetricRating(metric);

    const payload: Record<string, unknown> = {
      ...(options?.extraMetadata ?? {}),
      name: metric.name,
      value: scaledValue,
      rawValue: metric.value,
      ...(resolvedRating !== undefined ? { rating: resolvedRating } : {}),
      ...(metric.id !== undefined ? { id: metric.id } : {}),
      ...(metric.delta !== undefined ? { delta: metric.delta } : {}),
      ...(metric.navigationType !== undefined ? { navigationType: metric.navigationType } : {}),
    };

    try {
      const res = sink.track(eventName, payload);
      if (res instanceof Promise) {
        res.catch(reportError);
      }
    } catch (err) {
      reportError(err);
    }
  };
}
