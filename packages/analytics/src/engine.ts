import {
  createConsentController,
  type ConsentController,
  type ConsentListener,
} from "./consent";
import { DomTracker } from "./dom-tracker";
import { AnalyticsQueue } from "./queue";
import { generateUUID, SessionManager } from "./session";
import { catchIfThenable } from "./thenable";
import type {
  AnalyticsAdapter,
  AnalyticsConfig,
  AnalyticsEngineLike,
  AnalyticsEvent,
  ComponentContext,
  PageContext,
} from "./types";

const SENSITIVE_PARAM_TOKENS = new Set([
  "token",
  "code",
  "key",
  "secret",
  "auth",
  "authorization",
  "password",
  "passwd",
  "pwd",
  "jwt",
  "cookie",
  "credential",
  "credentials",
  "apikey",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "clientsecret",
]);

function isSensitiveQueryParam(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_PARAM_TOKENS.has(lower)) return true;
  const normalized = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const parts = normalized.split(/[_-]+/);
  return parts.some((part) => SENSITIVE_PARAM_TOKENS.has(part));
}

function scrubSearchParams(search: string): string {
  if (!search || search === "?") return search;
  const hasLeadingQuestion = search.startsWith("?");
  const raw = hasLeadingQuestion ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  let mutated = false;
  for (const key of Array.from(params.keys())) {
    if (isSensitiveQueryParam(key)) {
      params.set(key, "REDACTED");
      mutated = true;
    }
  }
  if (!mutated) return search;
  const serialized = params.toString();
  if (!hasLeadingQuestion) return serialized;
  return serialized ? `?${serialized}` : "";
}

function scrubHashFragment(hash: string): string {
  if (hash.length <= 1 || !hash.includes("=")) return hash;
  const scrubbedHash = scrubSearchParams(hash.slice(1));
  return scrubbedHash ? `#${scrubbedHash}` : "";
}

function scrubRelativeAnalyticsUrl(rawUrl: string): string {
  const hIdx = rawUrl.indexOf("#");
  const beforeHash = hIdx === -1 ? rawUrl : rawUrl.slice(0, hIdx);
  const hash = hIdx === -1 ? "" : rawUrl.slice(hIdx);
  const qIdx = beforeHash.indexOf("?");
  if (qIdx === -1) {
    return `${beforeHash}${scrubHashFragment(hash)}`;
  }
  const pathname = beforeHash.slice(0, qIdx);
  const search = beforeHash.slice(qIdx);
  return `${pathname}${scrubSearchParams(search)}${scrubHashFragment(hash)}`;
}

function scrubAnalyticsUrl(rawUrl: string): string {
  if (!rawUrl) return "";
  try {
    const parsed = new URL(rawUrl);
    parsed.username = "";
    parsed.password = "";
    if (parsed.search) {
      parsed.search = scrubSearchParams(parsed.search);
    }
    if (parsed.hash) {
      parsed.hash = scrubHashFragment(parsed.hash);
    }
    return parsed.toString();
  } catch {
    return scrubRelativeAnalyticsUrl(rawUrl);
  }
}

export class AnalyticsEngine implements AnalyticsEngineLike {
  private config: AnalyticsConfig;
  private consentController: ConsentController;
  private sessionManager: SessionManager;
  private queue: AnalyticsQueue;
  private domTracker?: DomTracker | undefined;
  private globalMetadata: Record<string, unknown> = {};
  private originalPushState?: (typeof history.pushState) | undefined;
  private originalReplaceState?: (typeof history.replaceState) | undefined;
  private popStateListener?: (() => void) | undefined;
  private pageTrackingActive = false;
  private initializedAdapters = new WeakSet<AnalyticsAdapter>();
  private explicitConsentDecision: boolean | null = null;
  private isInitialized = false;

  constructor(config: AnalyticsConfig = {}) {
    const adapters = config.adapters ? [...config.adapters] : [];
    this.config = { ...config, adapters };
    // Consent is required unless the caller opts out explicitly, so nothing is
    // tracked, identified or auto-captured before the user has made a choice.
    const consentRequired = config.consentRequired !== false;
    this.consentController = createConsentController({
      initialConsent: consentRequired
        ? (config.initialConsent ?? false)
        : (config.initialConsent ?? true),
      respectDoNotTrack: config.respectDoNotTrack,
      storageKey: config.consentStorageKey,
    });
    this.globalMetadata = { ...(config.globalMetadata || {}) };

    this.sessionManager = new SessionManager(
      config.storagePrefix,
      config.sessionTimeoutMs,
      () => this.hasConsent()
    );

    this.queue = new AnalyticsQueue({
      adapters,
      batchSize: config.batchSize,
      flushIntervalMs: config.flushIntervalMs,
      maxOfflineQueue: config.maxOfflineQueue,
      maxMemoryQueue: config.maxMemoryQueue,
      storagePrefix: config.storagePrefix,
      canFlush: () => this.hasConsent(),
      onError: config.onError,
    });

    if (config.autoTrackDom !== false) {
      this.domTracker = new DomTracker({
        onInteraction: (component, metadata) => {
          this.handleDomInteraction(component, metadata);
        },
        maskPatterns: config.maskPatterns,
        captureElementText: config.captureElementText,
      });
    }

    if (this.hasConsent()) {
      // Consent already granted at startup (a choice restored from
      // consentStorageKey, initialConsent: true, or consentRequired: false).
      // Same order as setConsent(true): adapters are initialised and told about
      // consent before any event can reach them, so GA4 Consent Mode leaves its
      // "denied" default (and Firebase enables collection) before the landing
      // page_view, and adapters added later get the same decision.
      this.initializePendingAdapters();
      this.explicitConsentDecision = true;
      this.notifyAdaptersConsent(true);
      this.domTracker?.start();
      // Page tracking patches history and listens for navigation, so it starts
      // only once consent is granted (here, or later in setConsent(true)).
      if (config.autoTrackPages !== false) {
        this.setupPageTracking();
      }
    }

    this.isInitialized = true;
  }

  private getInitConfigSnapshot(): AnalyticsConfig {
    return {
      ...this.config,
      adapters: [...(this.config.adapters ?? [])],
    };
  }

  private initializePendingAdapters(): void {
    if (!this.config.adapters) return;
    for (const adapter of [...this.config.adapters]) {
      if (this.initializedAdapters.has(adapter)) continue;
      this.initializedAdapters.add(adapter);
      try {
        const res = adapter.onInit?.(this.getInitConfigSnapshot());
        if (res instanceof Promise) {
          res.catch((err) => this.config.onError?.(err));
        }
      } catch (err) {
        this.config.onError?.(err);
      }
    }
  }

  private getCurrentPageContext(): PageContext {
    if (typeof window === "undefined") {
      return {
        url: "",
        path: "",
        title: "",
        referrer: "",
      };
    }
    const loc = window.location;
    const scrubbedSearch = scrubSearchParams(loc?.search || "");
    const hasDocument = typeof document !== "undefined";
    return {
      url: scrubAnalyticsUrl(loc?.href || ""),
      path: `${loc?.pathname || ""}${scrubbedSearch}`,
      title: hasDocument ? document.title || "" : "",
      referrer: hasDocument ? scrubAnalyticsUrl(document.referrer || "") : "",
    };
  }

  private setupPageTracking(): void {
    if (this.pageTrackingActive) return;
    if (typeof window === "undefined" || !window.history) return;
    this.pageTrackingActive = true;

    // Track initial page view on load
    this.trackPageView();

    // Wrap history.pushState and replaceState only if patchHistory is explicitly enabled
    if (this.config.patchHistory === true) {
      this.originalPushState = window.history.pushState;
      const originalPush = this.originalPushState;
      window.history.pushState = (...args: Parameters<typeof history.pushState>) => {
        originalPush.apply(window.history, args);
        this.sessionManager.renewPageId();
        this.trackPageView();
      };

      this.originalReplaceState = window.history.replaceState;
      const originalReplace = this.originalReplaceState;
      window.history.replaceState = (...args: Parameters<typeof history.replaceState>) => {
        originalReplace.apply(window.history, args);
        this.sessionManager.renewPageId();
        this.trackPageView();
      };
    }

    this.popStateListener = () => {
      this.sessionManager.renewPageId();
      this.trackPageView();
    };
    window.addEventListener("popstate", this.popStateListener);
  }

  private teardownPageTracking(): void {
    this.pageTrackingActive = false;
    if (typeof window === "undefined") return;
    if (window.history) {
      if (this.originalPushState) {
        window.history.pushState = this.originalPushState;
        this.originalPushState = undefined;
      }
      if (this.originalReplaceState) {
        window.history.replaceState = this.originalReplaceState;
        this.originalReplaceState = undefined;
      }
    }
    if (this.popStateListener) {
      window.removeEventListener("popstate", this.popStateListener);
      this.popStateListener = undefined;
    }
  }

  private handleDomInteraction(
    component: ComponentContext,
    interactionMetadata: Record<string, unknown>
  ): void {
    if (!this.hasConsent()) return;

    const interactionCount = this.sessionManager.incrementComponentInteraction(
      component.id
    );

    const enrichedComponent: ComponentContext = {
      ...component,
      interactionCount,
    };

    this.track(
      `component_${component.interaction}`,
      interactionMetadata,
      enrichedComponent
    );
  }

  private notifyAdapterConsent(adapter: AnalyticsAdapter, granted: boolean): void {
    try {
      const res = adapter.setConsent?.(granted);
      catchIfThenable(res, (err) => this.config.onError?.(err));
    } catch (err) {
      this.config.onError?.(err);
    }
  }

  private notifyAdaptersConsent(granted: boolean): void {
    if (!this.config.adapters) return;
    for (const adapter of [...this.config.adapters]) {
      this.notifyAdapterConsent(adapter, granted);
    }
  }

  public hasConsent(): boolean {
    return this.consentController.hasConsent();
  }

  public setConsent(granted: boolean): void {
    this.consentController.setConsent(granted);
    this.explicitConsentDecision = granted;
    if (!this.isInitialized) return;
    if (granted) {
      this.initializePendingAdapters();
      if (this.config.autoTrackDom !== false) {
        this.domTracker?.start();
      }
      this.notifyAdaptersConsent(true);
      // Starts history/popstate tracking and records the current page view.
      if (this.config.autoTrackPages !== false) {
        this.setupPageTracking();
      }
      return;
    }
    this.domTracker?.stop();
    this.teardownPageTracking();
    this.queue.clear();
    // Revoking consent also forgets the identifiers written while it was granted.
    this.sessionManager.clearStorage();
    this.notifyAdaptersConsent(false);
  }

  public subscribeConsent(listener: ConsentListener): () => void {
    return this.consentController.subscribe(listener);
  }

  private createEvent(
    eventName: string,
    page: PageContext,
    metadata: Record<string, unknown>,
    component?: ComponentContext
  ): AnalyticsEvent {
    const consented = this.hasConsent();
    return {
      eventId: generateUUID(),
      eventName,
      timestamp: new Date().toISOString(),
      sessionId: consented ? this.sessionManager.getSessionId() : "",
      pageId: consented ? this.sessionManager.getActivePageId() : "",
      anonymousId: consented ? this.sessionManager.getAnonymousId() : "",
      userId: consented ? this.sessionManager.getUserId() : undefined,
      component,
      page,
      metadata: {
        ...this.globalMetadata,
        ...metadata,
      },
    };
  }

  public track(
    eventName: string,
    metadata: Record<string, unknown> = {},
    component?: ComponentContext
  ): AnalyticsEvent {
    const event = this.createEvent(
      eventName,
      this.getCurrentPageContext(),
      metadata,
      component
    );
    if (this.hasConsent()) {
      this.queue.enqueue(event);
    }
    return event;
  }

  public trackPageView(
    customPage?: Partial<PageContext>,
    metadata: Record<string, unknown> = {}
  ): AnalyticsEvent {
    const mergedPage: PageContext = {
      ...this.getCurrentPageContext(),
      ...(customPage || {}),
    };
    const page: PageContext = {
      ...mergedPage,
      url: scrubAnalyticsUrl(mergedPage.url),
      path: scrubAnalyticsUrl(mergedPage.path),
      referrer: scrubAnalyticsUrl(mergedPage.referrer),
    };

    const event = this.createEvent("page_view", page, metadata);
    if (this.hasConsent()) {
      this.queue.enqueue(event);
    }
    return event;
  }

  public identify(userId: string, traits?: Record<string, unknown>): void {
    if (!this.hasConsent()) return;

    this.sessionManager.setUserId(userId);

    // Track identify event
    this.track("user_identify", {
      identifiedUserId: userId,
      ...(traits || {}),
    });

    // Notify adapters
    if (this.config.adapters) {
      this.config.adapters.forEach((adapter) => {
        try {
          const res = adapter.identify?.(userId, traits);
          if (res instanceof Promise) {
            res.catch((err) => this.config.onError?.(err));
          }
        } catch (err) {
          this.config.onError?.(err);
        }
      });
    }
  }

  public logout(): void {
    if (!this.hasConsent()) {
      this.sessionManager.clearUserId();
      // Adapters set up while consent was granted may still hold the user's
      // identity in their SDKs, so reset them even without consent now.
      this.resetInitializedAdapters();
      return;
    }

    this.track("user_logout");
    this.queue.flush().catch((err) => this.config.onError?.(err));

    this.sessionManager.clearUserId();
    this.resetAdapters(() => true);
  }

  private resetInitializedAdapters(): void {
    this.resetAdapters((adapter) => this.initializedAdapters.has(adapter));
  }

  private resetAdapters(include: (adapter: AnalyticsAdapter) => boolean): void {
    if (!this.config.adapters) return;
    for (const adapter of this.config.adapters) {
      if (!include(adapter)) continue;
      try {
        const res = adapter.reset?.();
        if (res instanceof Promise) {
          res.catch((err) => this.config.onError?.(err));
        }
      } catch (err) {
        this.config.onError?.(err);
      }
    }
  }

  public reset(): void {
    this.logout();
    this.sessionManager.reset();
  }

  public setGlobalMetadata(metadata: Record<string, unknown>): void {
    Object.assign(this.globalMetadata, metadata);
  }

  public clearGlobalMetadata(keys?: string[]): void {
    if (!keys) {
      this.globalMetadata = {};
    } else {
      const keysToDrop = new Set(keys);
      this.globalMetadata = Object.fromEntries(
        Object.entries(this.globalMetadata).filter(([k]) => !keysToDrop.has(k))
      );
    }
  }

  public addAdapter(adapter: AnalyticsAdapter): void {
    if (!this.config.adapters) {
      this.config.adapters = [];
    }
    this.config.adapters.push(adapter);
    if (!this.isInitialized) return;
    if (this.hasConsent()) {
      this.initializePendingAdapters();
    }
    if (this.explicitConsentDecision !== null) {
      this.notifyAdapterConsent(adapter, this.explicitConsentDecision);
    }
  }

  public async flush(): Promise<void> {
    if (!this.hasConsent()) return;
    await this.queue.flush();
  }

  public getSessionManager(): SessionManager {
    return this.sessionManager;
  }

  public getQueue(): AnalyticsQueue {
    return this.queue;
  }

  public destroy(): void {
    if (!this.isInitialized) return;
    this.domTracker?.stop();
    this.queue.destroy();
    this.teardownPageTracking();
    this.isInitialized = false;
    if (globalAnalyticsEngine === this) {
      globalAnalyticsEngine = null;
    }
  }
}

// Global Singleton Instance
let globalAnalyticsEngine: AnalyticsEngine | null = null;

export function initAnalytics(config?: AnalyticsConfig): AnalyticsEngine {
  if (globalAnalyticsEngine) {
    globalAnalyticsEngine.destroy();
  }
  globalAnalyticsEngine = new AnalyticsEngine(config);
  return globalAnalyticsEngine;
}

export function getAnalyticsEngine(): AnalyticsEngine | null {
  return globalAnalyticsEngine;
}
