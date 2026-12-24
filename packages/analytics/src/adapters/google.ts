import type { AnalyticsAdapter, AnalyticsEvent } from "../types";

export type GoogleConsentStatus = "granted" | "denied";

export interface GoogleConsentState {
  analytics_storage?: GoogleConsentStatus | undefined;
  ad_storage?: GoogleConsentStatus | undefined;
  ad_user_data?: GoogleConsentStatus | undefined;
  ad_personalization?: GoogleConsentStatus | undefined;
}

export interface GoogleAnalyticsAdapterOptions {
  measurementId?: string | undefined;
  /**
   * Enable Google Consent Mode v2 updates via `gtag("consent", "update", ...)` when
   * `setConsent(granted)` is called (default: `true`; set `false` to opt out).
   */
  consentMode?: boolean | undefined;
  /**
   * Also toggle `ad_storage`, `ad_user_data`, and `ad_personalization` when `setConsent(granted)`
   * is called (default: `false` — ad signals stay `"denied"` while only `analytics_storage` toggles).
   */
  includeAdConsent?: boolean | undefined;
}

export interface LoadGtagScriptOptions {
  /**
   * Consent gate: when explicitly `false`, skips script injection and `dataLayer` writes
   * and resolves to `false` (default: `true`).
   */
  consentGranted?: boolean | undefined;
  /** Optional Content Security Policy nonce applied to the injected `<script>` element. */
  nonce?: string | undefined;
  /**
   * Emit Google Consent Mode v2 default state before `gtag("config", ...)` on initial injection
   * (default: `true`).
   */
  consentMode?: boolean | undefined;
  /**
   * Forward `send_page_view` inside `gtag("config", measurementId, ...)` (default: `false` so
   * `AnalyticsEngine` / `PageViewTracker` remains the single source of truth).
   */
  sendPageView?: boolean | undefined;
  /** Additional configuration parameters merged into `gtag("config", measurementId, config)`. */
  config?: Record<string, unknown> | undefined;
}

interface GtagWindowLike {
  gtag?: ((command: string, ...args: unknown[]) => void) | undefined;
  dataLayer?: unknown[] | undefined;
}

function getGtagWindow(): GtagWindowLike | null {
  return typeof window === "undefined" ? null : (window as unknown as GtagWindowLike);
}

const GTAG_MEASUREMENT_ID_RE = /^(?:G|GT|AW)-[A-Z0-9]+$/;
const GTAG_SCRIPT_BASE_URL = "https://www.googletagmanager.com/gtag/js?id=";
const FORBIDDEN_PROP_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_TRACKED_USER_PROPERTIES = 200;

const inFlightGtagLoads = new WeakMap<HTMLScriptElement, Promise<boolean>>();

/**
 * Returns `true` when `measurementId` matches a valid Google tag identifier
 * (`G-*`, `GT-*`, or `AW-*` uppercase alphanumeric format).
 */
export function isValidGtagMeasurementId(measurementId: string): boolean {
  return typeof measurementId === "string" && GTAG_MEASUREMENT_ID_RE.test(measurementId.trim());
}

/**
 * Pushes a real JS `Arguments` object onto `window.dataLayer` per the official `gtag.js`
 * specification (`gtag.js` silently ignores plain JavaScript `Array` instances).
 */
function pushGtagArguments(dataLayer: unknown[], command: string, args: unknown[]): void {
  const pushArgs: (...params: unknown[]) => void = function pushArgs() {
    // eslint-disable-next-line prefer-rest-params -- gtag.js ignores plain Arrays and strictly requires a native Arguments object
    dataLayer.push(arguments);
  };
  pushArgs(command, ...args);
}

function buildConsentPayload(
  granted: boolean,
  includeAdConsent: boolean
): Required<GoogleConsentState> {
  const analyticsStatus: GoogleConsentStatus = granted ? "granted" : "denied";
  const adStatus: GoogleConsentStatus = includeAdConsent ? analyticsStatus : "denied";
  return {
    analytics_storage: analyticsStatus,
    ad_storage: adStatus,
    ad_user_data: adStatus,
    ad_personalization: adStatus,
  };
}

function findExistingGtagScript(
  doc: Document,
  expectedSrc: string,
  measurementId: string
): HTMLScriptElement | null {
  const scripts = doc.querySelectorAll("script[src]");
  for (const node of Array.from(scripts)) {
    const script = node as HTMLScriptElement;
    if (
      script.dataset?.abetaGtagId === measurementId ||
      script.src === expectedSrc ||
      script.getAttribute("src") === expectedSrc
    ) {
      return script;
    }
  }
  return null;
}

function ensureWindowGtag(win: GtagWindowLike): (command: string, ...args: unknown[]) => void {
  if (!Array.isArray(win.dataLayer)) {
    win.dataLayer = [];
  }
  const layer = win.dataLayer;
  if (typeof win.gtag !== "function") {
    const gtagShim: (command: string, ...args: unknown[]) => void = function gtag() {
      // eslint-disable-next-line prefer-rest-params -- gtag.js requires native Arguments objects in dataLayer
      layer.push(arguments);
    };
    win.gtag = gtagShim;
  }
  return win.gtag;
}

function sanitizeSafeObject(
  input: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const entries: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(input)) {
    if (!FORBIDDEN_PROP_KEYS.has(key) && value !== undefined) {
      entries.push([key, value]);
    }
  }
  return Object.fromEntries(entries);
}

/**
 * Zero-dependency, consent-gated, SSR-safe loader for Google's `gtag.js` script.
 *
 * - Validates `measurementId` against `^G-[A-Z0-9]+$`, `^GT-[A-Z0-9]+$`, or `^AW-[A-Z0-9]+$`.
 * - Returns `false` without mutating the DOM or `window.dataLayer` during SSR or when `consentGranted === false`.
 * - Deduplicates existing and in-flight `<script>` tags for the same `measurementId`.
 */
export async function loadGtagScript(
  measurementId: string,
  options: LoadGtagScriptOptions = {}
): Promise<boolean> {
  const trimmedId = typeof measurementId === "string" ? measurementId.trim() : "";
  if (!GTAG_MEASUREMENT_ID_RE.test(trimmedId)) {
    throw new RangeError(
      "Invalid Google measurement ID: expected G-*, GT-*, or AW-* uppercase alphanumeric identifier."
    );
  }
  if (options.consentGranted === false) {
    return false;
  }
  const win = getGtagWindow();
  if (!win || typeof document === "undefined") {
    return false;
  }

  const expectedSrc = `${GTAG_SCRIPT_BASE_URL}${trimmedId}`;
  const existing = findExistingGtagScript(document, expectedSrc, trimmedId);
  if (existing) {
    const pending = inFlightGtagLoads.get(existing);
    if (pending) {
      return pending;
    }
    ensureWindowGtag(win);
    return true;
  }

  const gtag = ensureWindowGtag(win);
  if (options.consentMode !== false) {
    gtag("consent", "default", buildConsentPayload(true, false));
  }
  gtag("js", new Date());
  gtag("config", trimmedId, {
    send_page_view: options.sendPageView ?? false,
    ...sanitizeSafeObject(options.config),
  });

  const script = document.createElement("script");
  script.async = true;
  script.src = expectedSrc;
  script.dataset.abetaGtagId = trimmedId;
  if (typeof options.nonce === "string" && options.nonce.trim().length > 0) {
    script.nonce = options.nonce.trim();
  }

  const loadPromise = new Promise<boolean>((resolve) => {
    script.addEventListener(
      "load",
      () => {
        script.dataset.abetaGtagLoaded = "true";
        inFlightGtagLoads.delete(script);
        resolve(true);
      },
      { once: true }
    );
    script.addEventListener(
      "error",
      () => {
        inFlightGtagLoads.delete(script);
        script.remove();
        resolve(false);
      },
      { once: true }
    );
  });

  inFlightGtagLoads.set(script, loadPromise);
  const target = document.head ?? document.documentElement;
  if (!target) {
    inFlightGtagLoads.delete(script);
    return false;
  }
  target.appendChild(script);
  return loadPromise;
}

export class GoogleAnalyticsAdapter implements AnalyticsAdapter {
  public name = "google_analytics";
  private measurementId?: string | undefined;
  private consentMode: boolean;
  private includeAdConsent: boolean;
  private trackedUserPropertyKeys = new Set<string>();

  constructor(options: GoogleAnalyticsAdapterOptions = {}) {
    this.measurementId = options.measurementId;
    this.consentMode = options.consentMode !== false;
    this.includeAdConsent = options.includeAdConsent === true;
  }

  private gtag(command: string, ...args: unknown[]): void {
    const win = getGtagWindow();
    if (!win) return;
    if (typeof win.gtag === "function") {
      win.gtag(command, ...args);
    } else if (Array.isArray(win.dataLayer)) {
      pushGtagArguments(win.dataLayer, command, args);
    }
  }

  public track(event: AnalyticsEvent): void {
    if (event.eventName === "page_view") {
      this.gtag("event", "page_view", {
        page_location: event.page.url,
        page_path: event.page.path,
        page_title: event.page.title,
        page_id: event.pageId,
        session_id: event.sessionId,
        send_to: this.measurementId,
        ...event.metadata,
      });
      return;
    }

    this.gtag("event", event.eventName, {
      event_category: event.component?.type ?? "ui_interaction",
      event_label: event.component?.name ?? event.component?.id,
      component_id: event.component?.id,
      component_type: event.component?.type,
      interaction: event.component?.interaction,
      interaction_count: event.component?.interactionCount,
      page_id: event.pageId,
      session_id: event.sessionId,
      send_to: this.measurementId,
      ...event.metadata,
    });
  }

  public trackBatch(events: AnalyticsEvent[]): void {
    events.forEach((event) => this.track(event));
  }

  public identify(userId: string, traits?: Record<string, unknown>): void {
    this.gtag("set", { user_id: userId });

    const cleanTraits = sanitizeSafeObject(traits);
    const keys = Object.keys(cleanTraits);
    if (keys.length > 0) {
      for (const key of keys) {
        if (this.trackedUserPropertyKeys.size < MAX_TRACKED_USER_PROPERTIES) {
          this.trackedUserPropertyKeys.add(key);
        }
      }
      this.gtag("set", "user_properties", cleanTraits);
    }
  }

  public reset(): void {
    this.gtag("set", { user_id: null });
    if (this.trackedUserPropertyKeys.size > 0) {
      const cleared = Object.fromEntries(
        Array.from(this.trackedUserPropertyKeys, (key) => [key, null])
      );
      this.trackedUserPropertyKeys.clear();
      this.gtag("set", "user_properties", cleared);
    }
  }

  public setConsent(granted: boolean): void {
    if (!this.consentMode) return;
    this.gtag("consent", "update", buildConsentPayload(granted, this.includeAdConsent));
  }
}
