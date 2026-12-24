import { catchIfThenable } from "./thenable";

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

const MAX_RETAINED_INTERACTIONS = 10;
const MAX_SEEN_INTERACTION_IDS = 2048;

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

interface ClsTrackerState {
  maxSessionValue: number;
  currentSessionValue: number;
  sessionStart: number;
  lastShiftTime: number;
}

interface InteractionEntry {
  id: number;
  latency: number;
}

interface InpTrackerState {
  topInteractions: InteractionEntry[];
  seenIds: Set<number>;
  fallbackCount: number;
}

interface ObserverRecord {
  observer: PerformanceObserver;
  handle: (entries: readonly PerformanceEntry[], obs: PerformanceObserver) => void;
}

interface ObserverRuntimeState {
  latestLcp: number | null;
  activationStart: number;
  firstHiddenTime: number;
  clsSupported: boolean;
  navigationType?: string | undefined;
  clsState: ClsTrackerState;
  inpState: InpTrackerState;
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

function readNavigationEntryFromPerformance(): NavigationTimingEntryLike | undefined {
  if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") {
    return undefined;
  }
  try {
    return performance.getEntriesByType("navigation").at(0) as NavigationTimingEntryLike | undefined;
  } catch {
    return undefined;
  }
}

function readActivationStart(state: ObserverRuntimeState): number {
  if (state.activationStart > 0) {
    return state.activationStart;
  }
  const nav = readNavigationEntryFromPerformance();
  if (nav && typeof nav.activationStart === "number" && Number.isFinite(nav.activationStart) && nav.activationStart > 0) {
    state.activationStart = nav.activationStart;
    return nav.activationStart;
  }
  return 0;
}

function safeObserve(
  options: ExtendedObserverInit,
  onEntries: (entries: readonly PerformanceEntry[], observer: PerformanceObserver) => void,
  records: ObserverRecord[]
): boolean {
  try {
    const observer = new PerformanceObserver((list, obs) => {
      onEntries(list.getEntries(), obs);
    });
    observer.observe(options);
    records.push({ observer, handle: onEntries });
    return true;
  } catch {
    return false;
  }
}

function recordLayoutShifts(entries: readonly PerformanceEntry[], state: ClsTrackerState): void {
  for (const raw of entries) {
    const entry = raw as LayoutShiftEntryLike;
    if (
      entry.hadRecentInput === true ||
      typeof entry.value !== "number" ||
      !Number.isFinite(entry.value) ||
      entry.value < 0 ||
      !Number.isFinite(entry.startTime)
    ) {
      continue;
    }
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

function upsertTopInteraction(inpState: InpTrackerState, id: number, duration: number): void {
  const existing = inpState.topInteractions.find((item) => item.id === id);
  if (existing) {
    if (duration > existing.latency) {
      existing.latency = duration;
      inpState.topInteractions.sort((a, b) => b.latency - a.latency);
    }
    return;
  }

  const lowest = inpState.topInteractions.at(-1);
  if (
    inpState.topInteractions.length < MAX_RETAINED_INTERACTIONS ||
    !lowest ||
    duration > lowest.latency
  ) {
    inpState.topInteractions.push({ id, latency: duration });
    inpState.topInteractions.sort((a, b) => b.latency - a.latency);
    if (inpState.topInteractions.length > MAX_RETAINED_INTERACTIONS) {
      inpState.topInteractions.pop();
    }
  }
}

function resolveInteractionId(
  entry: EventTimingEntryLike,
  allowZeroId: boolean
): number | null {
  if (!Number.isFinite(entry.duration) || entry.duration < 0) return null;
  const rawId = entry.interactionId;
  if (typeof rawId === "number" && rawId > 0) return rawId;
  return allowZeroId ? -1 : null;
}

function trackSeenInteractionId(inpState: InpTrackerState, id: number): void {
  if (inpState.seenIds.has(id)) return;
  inpState.seenIds.add(id);
  inpState.fallbackCount += 1;
  if (inpState.seenIds.size > MAX_SEEN_INTERACTION_IDS) {
    const oldest = inpState.seenIds.values().next().value;
    if (oldest !== undefined) inpState.seenIds.delete(oldest);
  }
}

function recordInteractionEntries(
  entries: readonly PerformanceEntry[],
  inpState: InpTrackerState,
  allowZeroId: boolean
): void {
  for (const raw of entries) {
    const entry = raw as EventTimingEntryLike;
    const id = resolveInteractionId(entry, allowZeroId);
    if (id === null) continue;
    trackSeenInteractionId(inpState, id);
    upsertTopInteraction(inpState, id, entry.duration);
  }
}

function computeInpLatency(inpState: InpTrackerState): number | null {
  if (inpState.topInteractions.length === 0) return null;
  let perfCount = 0;
  if (typeof performance !== "undefined") {
    const rawCount = (performance as { interactionCount?: unknown }).interactionCount;
    if (typeof rawCount === "number" && Number.isFinite(rawCount) && rawCount > 0) {
      perfCount = rawCount;
    }
  }
  const totalCount = Math.max(perfCount, inpState.fallbackCount, inpState.topInteractions.length);
  const idx = Math.min(inpState.topInteractions.length - 1, Math.floor(totalCount / 50));
  return inpState.topInteractions.at(idx)?.latency ?? null;
}

function attachVitalObservers(
  state: ObserverRuntimeState,
  emitOnce: (name: WebVitalName, value: number) => void,
  records: ObserverRecord[]
): void {
  safeObserve({ type: "navigation", buffered: true }, (entries, obs) => {
    const nav = entries.at(0) as NavigationTimingEntryLike | undefined;
    if (!nav) return;
    if (typeof nav.type === "string") state.navigationType = nav.type;
    if (typeof nav.activationStart === "number" && Number.isFinite(nav.activationStart) && nav.activationStart > 0) {
      state.activationStart = nav.activationStart;
    }
    if (typeof nav.responseStart !== "number" || !Number.isFinite(nav.responseStart) || nav.responseStart <= 0) {
      return;
    }
    emitOnce("TTFB", Math.max(0, nav.responseStart - readActivationStart(state)));
    obs.disconnect();
  }, records);

  safeObserve({ type: "paint", buffered: true }, (entries, obs) => {
    for (const entry of entries) {
      if (entry.name === "first-contentful-paint") {
        if (Number.isFinite(entry.startTime) && entry.startTime < state.firstHiddenTime) {
          emitOnce("FCP", Math.max(0, entry.startTime - readActivationStart(state)));
        }
        obs.disconnect();
        break;
      }
    }
  }, records);

  safeObserve({ type: "largest-contentful-paint", buffered: true }, (entries) => {
    const last = entries.at(-1);
    if (last && Number.isFinite(last.startTime) && last.startTime < state.firstHiddenTime) {
      state.latestLcp = last.startTime;
    }
  }, records);

  state.clsSupported = safeObserve({ type: "layout-shift", buffered: true }, (entries) => {
    recordLayoutShifts(entries, state.clsState);
  }, records);

  const eventObserved = safeObserve(
    { type: "event", buffered: true, durationThreshold: 40 },
    (entries) => recordInteractionEntries(entries, state.inpState, false),
    records
  );
  if (!eventObserved) {
    safeObserve(
      { type: "event", buffered: true },
      (entries) => recordInteractionEntries(entries, state.inpState, false),
      records
    );
  }

  safeObserve(
    { type: "first-input", buffered: true },
    (entries) => recordInteractionEntries(entries, state.inpState, true),
    records
  );
}

function drainObserverRecords(records: readonly ObserverRecord[]): void {
  for (const rec of records) {
    try {
      const pending = rec.observer.takeRecords();
      if (pending.length > 0) {
        rec.handle(pending, rec.observer);
      }
    } catch {
      // Ignore browsers/mocks where takeRecords is unsupported.
    }
  }
}

function createInitialRuntimeState(): ObserverRuntimeState {
  const initiallyHidden = typeof document !== "undefined" && document.visibilityState === "hidden";
  return {
    latestLcp: null,
    activationStart: 0,
    firstHiddenTime: initiallyHidden ? 0 : Number.POSITIVE_INFINITY,
    clsSupported: false,
    clsState: {
      maxSessionValue: 0,
      currentSessionValue: 0,
      sessionStart: 0,
      lastShiftTime: 0,
    },
    inpState: {
      topInteractions: [],
      seenIds: new Set<number>(),
      fallbackCount: 0,
    },
  };
}

export function observeWebVitals(onMetric: (metric: WebVitalMetric) => void): () => void {
  if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return () => {};
  }

  const records: ObserverRecord[] = [];
  const emitted = new Set<WebVitalName>();
  const state = createInitialRuntimeState();

  const emitOnce = (name: WebVitalName, value: number): void => {
    if (emitted.has(name) || !Number.isFinite(value) || value < 0) return;
    emitted.add(name);
    const normalizedValue = value === 0 ? 0 : value;
    const metric: WebVitalMetric = {
      name,
      value: normalizedValue,
      rating: rateWebVital(name, normalizedValue),
      id: nextMetricId(name),
      ...(state.navigationType !== undefined ? { navigationType: state.navigationType } : {}),
    };
    try {
      onMetric(metric);
    } catch {
      // Best-effort isolation: observer callback errors must never crash the page.
    }
  };

  attachVitalObservers(state, emitOnce, records);

  const flushFinalMetrics = (event?: Event): void => {
    drainObserverRecords(records);
    if (state.firstHiddenTime === Number.POSITIVE_INFINITY) {
      const ts = event && typeof event.timeStamp === "number" && Number.isFinite(event.timeStamp)
        ? event.timeStamp
        : 0;
      state.firstHiddenTime = ts;
    }
    if (state.latestLcp !== null) {
      emitOnce("LCP", Math.max(0, state.latestLcp - readActivationStart(state)));
    }
    if (state.clsSupported) {
      emitOnce("CLS", state.clsState.maxSessionValue);
    }
    const inp = computeInpLatency(state.inpState);
    if (inp !== null) emitOnce("INP", inp);
  };

  const handleVisibilityChange = (event: Event): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      flushFinalMetrics(event);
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
    for (const rec of records) {
      try {
        rec.observer.disconnect();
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
    if (
      !metric ||
      typeof metric.name !== "string" ||
      metric.name.trim().length === 0 ||
      !Number.isFinite(metric.value) ||
      metric.value < 0
    ) {
      return;
    }
    const rawScaled = Math.round(
      metric.name === "CLS" ? metric.value * 1000 : metric.value
    );
    const scaledValue = rawScaled === 0 ? 0 : rawScaled;
    const rawValue = metric.value === 0 ? 0 : metric.value;
    const resolvedRating = resolveMetricRating(metric);

    const payload: Record<string, unknown> = {
      ...(options?.extraMetadata ?? {}),
      name: metric.name,
      value: scaledValue,
      rawValue,
      ...(resolvedRating !== undefined ? { rating: resolvedRating } : {}),
      ...(metric.id !== undefined ? { id: metric.id } : {}),
      ...(metric.delta !== undefined ? { delta: metric.delta } : {}),
      ...(metric.navigationType !== undefined ? { navigationType: metric.navigationType } : {}),
    };

    try {
      catchIfThenable(sink.track(eventName, payload), reportError);
    } catch (err) {
      reportError(err);
    }
  };
}
