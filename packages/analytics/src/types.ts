import type { ConsentListener } from "./consent";

export interface ComponentContext {
  id: string;
  name: string;
  type: string;
  interaction: "click" | "change" | "submit";
  interactionCount: number;
}

export interface PageContext {
  url: string;
  path: string;
  title: string;
  referrer: string;
}

export interface AnalyticsEvent {
  eventId: string;
  eventName: string;
  timestamp: string;
  sessionId: string;
  pageId: string;
  anonymousId: string;
  userId?: string | undefined;
  component?: ComponentContext | undefined;
  page: PageContext;
  metadata: Record<string, unknown>;
}

export interface AnalyticsAdapter {
  name: string;
  onInit?(config: AnalyticsConfig): Promise<void> | void;
  track(event: AnalyticsEvent): Promise<void> | void;
  trackBatch?(events: AnalyticsEvent[]): Promise<void> | void;
  identify?(userId: string, traits?: Record<string, unknown>): Promise<void> | void;
  reset?(): Promise<void> | void;
  setConsent?(granted: boolean): Promise<void> | void;
}

export interface AnalyticsConfig {
  appId?: string | undefined;
  adapters?: AnalyticsAdapter[] | undefined;
  batchSize?: number | undefined;
  flushIntervalMs?: number | undefined;
  sessionTimeoutMs?: number | undefined;
  maxOfflineQueue?: number | undefined;
  /** Maximum number of events buffered in memory before dropping oldest (defaults to `maxOfflineQueue`, 1000). */
  maxMemoryQueue?: number | undefined;
  storagePrefix?: string | undefined;
  globalMetadata?: Record<string, unknown> | undefined;
  autoTrackDom?: boolean | undefined;
  /** Opt-in flag to capture raw element `innerText`/`textContent` as fallback name when `data-track-name` and `aria-label` are absent (default: `false` to avoid scraping user PII). */
  captureElementText?: boolean | undefined;
  autoTrackPages?: boolean | undefined;
  /**
   * @warning Monkey-patching window.history.pushState/replaceState can cause conflicts with client-side routers (Next.js App Router, Remix, React Router). Defaults to false.
   */
  patchHistory?: boolean | undefined;
  maskPatterns?: RegExp[] | undefined;
  /**
   * Blocks event enqueueing, `identify`, and auto DOM/page capture until consent is granted (default: `true`).
   * Set `false` only where no consent is needed (for example first-party, strictly necessary measurement);
   * tracking then starts immediately unless a choice stored under `consentStorageKey` is `"denied"`,
   * `respectDoNotTrack` sees Do Not Track / Global Privacy Control, or `initialConsent` is `false`.
   */
  consentRequired?: boolean | undefined;
  /**
   * Initial consent decision (default: `false` while `consentRequired` is on, `true` when it is `false`).
   * Used only when no choice is stored under `consentStorageKey` and `respectDoNotTrack` does not deny consent.
   */
  initialConsent?: boolean | undefined;
  /**
   * Optional `localStorage` key that persists the user's `setConsent` choice across page loads, so a
   * returning visitor who already opted in is tracked without asking again (default: not persisted).
   * A stored choice wins over `respectDoNotTrack`, `initialConsent` and `consentRequired: false`, because
   * it is the user's own decision. `setConsent(false)` stops DOM and page tracking (restoring any patched
   * `history` methods), clears queued events and removes the stored anonymous/session identifiers.
   */
  consentStorageKey?: string | undefined;
  /**
   * Respect browser Do Not Track (`navigator.doNotTrack === "1"`) and Global Privacy Control when resolving
   * initial consent (default: `false`). When on, DNT/GPC denies consent even with `initialConsent: true`;
   * only a choice already stored under `consentStorageKey` overrides it.
   */
  respectDoNotTrack?: boolean | undefined;
  onError?: ((error: unknown) => void) | undefined;
}

/**
 * Structural public contract for `AnalyticsEngine` (zero `private` fields) so instances
 * created from `@abeta.dev/analytics` remain assignable to `<AnalyticsProvider engine={...}>`
 * and `useAnalytics()` imported from `@abeta.dev/analytics/react` across separate `.d.ts` entrypoints.
 */
export interface AnalyticsEngineLike {
  hasConsent(): boolean;
  setConsent(granted: boolean): void;
  subscribeConsent(listener: ConsentListener): () => void;
  track(
    eventName: string,
    metadata?: Record<string, unknown>,
    component?: ComponentContext
  ): AnalyticsEvent;
  trackPageView(
    customPage?: Partial<PageContext>,
    metadata?: Record<string, unknown>
  ): AnalyticsEvent;
  identify(userId: string, traits?: Record<string, unknown>): void;
  logout(): void;
  reset(): void;
  setGlobalMetadata(metadata: Record<string, unknown>): void;
  clearGlobalMetadata(keys?: string[]): void;
  addAdapter(adapter: AnalyticsAdapter): void;
  flush(): Promise<void>;
  destroy(): void;
}
