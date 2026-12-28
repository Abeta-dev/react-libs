import * as React from "react";
import { getAnalyticsEngine, initAnalytics } from "../engine";
import { safeJsonStringify } from "../error-watchdog-scrub";
import type {
  AnalyticsConfig,
  AnalyticsEngineLike,
  AnalyticsEvent,
  PageContext,
} from "../types";

export type { AnalyticsEngineLike };

export interface AnalyticsContextValue {
  engine: AnalyticsEngineLike | null;
  track: (eventName: string, metadata?: Record<string, unknown>) => AnalyticsEvent | undefined;
  trackPageView: (
    page?: Partial<PageContext>,
    metadata?: Record<string, unknown>
  ) => AnalyticsEvent | undefined;
  identify: (userId: string, traits?: Record<string, unknown>) => void;
  setGlobalMetadata: (metadata: Record<string, unknown>) => void;
  logout: () => void;
  /** Reactive consent flag updated automatically inside `<AnalyticsProvider>` whenever `setConsent(...)` transitions. */
  consentGranted: boolean;
  hasConsent: () => boolean;
  setConsent: (granted: boolean) => void;
}

const NOOP_ANALYTICS_CONTEXT: AnalyticsContextValue = Object.freeze({
  engine: null,
  track: () => undefined,
  trackPageView: () => undefined,
  identify: () => undefined,
  setGlobalMetadata: () => undefined,
  logout: () => undefined,
  consentGranted: false,
  hasConsent: () => false,
  setConsent: () => undefined,
});

const FALLBACK_CONTEXT_CACHE = new WeakMap<AnalyticsEngineLike, AnalyticsContextValue>();

const AnalyticsContext = React.createContext<AnalyticsContextValue | null>(null);

export interface AnalyticsProviderProps {
  children: React.ReactNode;
  config?: AnalyticsConfig | undefined;
  engine?: AnalyticsEngineLike | undefined;
  onError?: ((err: unknown) => void) | undefined;
}

/* eslint-disable security/detect-object-injection */
function areArraysEqual<T>(a?: T[], b?: T[], compare?: (x: T, y: T) => boolean): boolean {
  if (a === b) return true;
  if (!a || !b) return (a?.length ?? 0) === (b?.length ?? 0);
  if (a.length !== b.length) return false;
  return a.every((val, idx) => (compare ? compare(val, b[idx] as T) : val === b[idx]));
}

function areMetadataEqual(
  a?: Record<string, unknown>,
  b?: Record<string, unknown>
): boolean {
  if (a === b) return true;
  try {
    return safeJsonStringify(a || {}) === safeJsonStringify(b || {});
  } catch {
    return false;
  }
}

function isConfigEqual(prev?: AnalyticsConfig, next?: AnalyticsConfig): boolean {
  if (prev === next) return true;
  if (!prev || !next) return false;
  if (
    prev.appId !== next.appId ||
    prev.batchSize !== next.batchSize ||
    prev.flushIntervalMs !== next.flushIntervalMs ||
    prev.sessionTimeoutMs !== next.sessionTimeoutMs ||
    prev.maxOfflineQueue !== next.maxOfflineQueue ||
    prev.maxMemoryQueue !== next.maxMemoryQueue ||
    prev.storagePrefix !== next.storagePrefix ||
    prev.autoTrackDom !== next.autoTrackDom ||
    prev.captureElementText !== next.captureElementText ||
    prev.autoTrackPages !== next.autoTrackPages ||
    prev.patchHistory !== next.patchHistory ||
    prev.consentRequired !== next.consentRequired ||
    prev.initialConsent !== next.initialConsent ||
    prev.respectDoNotTrack !== next.respectDoNotTrack ||
    prev.consentStorageKey !== next.consentStorageKey
  ) {
    return false;
  }
  // Compare adapters by name rather than reference identity
  if (!areArraysEqual(prev.adapters, next.adapters, (a, b) => a?.name === b?.name)) {
    return false;
  }
  if (!areArraysEqual(prev.maskPatterns, next.maskPatterns, (x, y) => x?.toString() === y?.toString())) {
    return false;
  }
  return areMetadataEqual(prev.globalMetadata, next.globalMetadata);
}
/* eslint-enable security/detect-object-injection */

export function AnalyticsProvider({
  children,
  config,
  engine: externalEngine,
  onError,
}: AnalyticsProviderProps) {
  // Never call initAnalytics() or read global singletons during SSR/render; initialize client-only in useEffect.
  const [engineInstance, setEngineInstance] = React.useState<AnalyticsEngineLike | null>(
    () => externalEngine ?? null
  );
  const [consentGranted, setConsentGranted] = React.useState<boolean>(
    () => externalEngine?.hasConsent() ?? false
  );

  const activeEngineRef = React.useRef<AnalyticsEngineLike | null>(externalEngine ?? null);
  const onErrorRef = React.useRef(onError || config?.onError);

  React.useEffect(() => {
    onErrorRef.current = onError || config?.onError;
  }, [onError, config?.onError]);

  const configRef = React.useRef<AnalyticsConfig | undefined>(config);
  const [configVersion, setConfigVersion] = React.useState(0);

  React.useEffect(() => {
    if (!isConfigEqual(configRef.current, config)) {
      configRef.current = config;
      setConfigVersion((v) => v + 1);
    }
  }, [config]);

  React.useEffect(() => {
    if (externalEngine) {
      activeEngineRef.current = externalEngine;
      setEngineInstance(externalEngine);
      setConsentGranted(externalEngine.hasConsent());
      return;
    }

    const currentConf = configRef.current;
    if (currentConf) {
      const engine = initAnalytics({
        ...currentConf,
        onError: (err: unknown) => onErrorRef.current?.(err),
      });
      activeEngineRef.current = engine;
      setEngineInstance(engine);
      setConsentGranted(engine.hasConsent());

      return () => {
        engine.destroy();
        if (activeEngineRef.current === engine) {
          activeEngineRef.current = null;
          setEngineInstance(null);
          setConsentGranted(false);
        }
      };
    }

    const globalEng = getAnalyticsEngine();
    activeEngineRef.current = globalEng;
    setEngineInstance(globalEng);
    setConsentGranted(globalEng?.hasConsent() ?? false);
  }, [externalEngine, configVersion]);

  React.useEffect(() => {
    if (!engineInstance) return;
    setConsentGranted(engineInstance.hasConsent());
    return engineInstance.subscribeConsent((granted) => {
      setConsentGranted(granted);
    });
  }, [engineInstance]);

  const value = React.useMemo<AnalyticsContextValue>(() => {
    return {
      engine: engineInstance,
      track: (eventName, metadata) =>
        engineInstance?.hasConsent() ? engineInstance.track(eventName, metadata) : undefined,
      trackPageView: (page, metadata) =>
        engineInstance?.hasConsent() ? engineInstance.trackPageView(page, metadata) : undefined,
      identify: (userId, traits) => engineInstance?.identify(userId, traits),
      setGlobalMetadata: (metadata) => engineInstance?.setGlobalMetadata(metadata),
      logout: () => engineInstance?.logout(),
      consentGranted,
      hasConsent: () => engineInstance?.hasConsent() ?? false,
      setConsent: (granted) => engineInstance?.setConsent(granted),
    };
  }, [engineInstance, consentGranted]);

  return (
    <AnalyticsContext.Provider value={value}>
      {children}
    </AnalyticsContext.Provider>
  );
}

/**
 * Accesses the active analytics context.
 *
 * Outside `<AnalyticsProvider>` (or during SSR), returns a frozen no-op context (or a cached
 * client singleton wrapper when `initAnalytics()` was called directly). Mount `<AnalyticsProvider>`
 * when building SSR-hydrated or reactive consent UI so consumers re-render on consent transitions.
 */
export function useAnalytics(): AnalyticsContextValue {
  const context = React.useContext(AnalyticsContext);
  if (context) {
    return context;
  }

  // Never read global mutable singletons during SSR; return stable frozen noop.
  if (typeof window === "undefined") {
    return NOOP_ANALYTICS_CONTEXT;
  }

  const engine = getAnalyticsEngine();
  if (!engine) {
    return NOOP_ANALYTICS_CONTEXT;
  }

  const cached = FALLBACK_CONTEXT_CACHE.get(engine);
  if (cached) {
    return cached;
  }

  const fallback = Object.freeze<AnalyticsContextValue>({
    engine,
    track: (eventName, metadata) =>
      engine.hasConsent() ? engine.track(eventName, metadata) : undefined,
    trackPageView: (page, metadata) =>
      engine.hasConsent() ? engine.trackPageView(page, metadata) : undefined,
    identify: (userId, traits) => engine.identify(userId, traits),
    setGlobalMetadata: (metadata) => engine.setGlobalMetadata(metadata),
    logout: () => engine.logout(),
    get consentGranted() {
      return engine.hasConsent();
    },
    hasConsent: () => engine.hasConsent(),
    setConsent: (granted) => engine.setConsent(granted),
  });
  FALLBACK_CONTEXT_CACHE.set(engine, fallback);
  return fallback;
}
