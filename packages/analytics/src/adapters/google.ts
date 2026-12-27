import type { AnalyticsAdapter, AnalyticsEvent } from "../types";

export type GoogleConsentStatus = "granted" | "denied";

export interface GoogleConsentState {
  analytics_storage?: GoogleConsentStatus | undefined;
  ad_storage?: GoogleConsentStatus | undefined;
  ad_user_data?: GoogleConsentStatus | undefined;
  ad_personalization?: GoogleConsentStatus | undefined;
  wait_for_update?: number | undefined;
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
   * and resolves to `false`. When explicitly `true`, the user has already granted analytics
   * consent, so the loader follows the denied default with a granted Consent Mode update.
   * When omitted, the script loads with every Consent Mode signal denied until
   * `GoogleAnalyticsAdapter.setConsent(true)` (or `AnalyticsEngine.setConsent(true)`) runs.
   */
  consentGranted?: boolean | undefined;
  /** Optional Content Security Policy nonce applied to the injected `<script>` element. */
  nonce?: string | undefined;
  /**
   * Emit Google Consent Mode v2 commands before `gtag("config", ...)` on initial injection
   * (default: `true`). The default state is always `"denied"` for every signal; it is
   * upgraded with a `gtag("consent", "update", ...)` only when `consentGranted` is
   * explicitly `true`, or later through `GoogleAnalyticsAdapter.setConsent(true)`.
   */
  consentMode?: boolean | undefined;
  /**
   * Also grant `ad_storage`, `ad_user_data`, and `ad_personalization` in the consent update sent
   * when `consentGranted` is `true` (default: `false` — ad signals stay `"denied"`).
   */
  includeAdConsent?: boolean | undefined;
  /**
   * Optional Google Consent Mode v2 `wait_for_update` window in milliseconds included in the
   * default consent command when provided as a finite non-negative number.
   */
  waitForUpdateMs?: number | undefined;
  /**
   * Optional Google Consent Mode v2 `ads_data_redaction` flag emitted via
   * `gtag("set", "ads_data_redaction", ...)` before `gtag("config", ...)`.
   */
  adsDataRedaction?: boolean | undefined;
  /**
   * Optional Google Consent Mode v2 `url_passthrough` flag emitted via
   * `gtag("set", "url_passthrough", ...)` before `gtag("config", ...)`.
   */
  urlPassthrough?: boolean | undefined;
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
  includeAdConsent: boolean,
  waitForUpdateMs?: number
): GoogleConsentState {
  const analyticsStatus: GoogleConsentStatus = granted ? "granted" : "denied";
  const adStatus: GoogleConsentStatus = includeAdConsent ? analyticsStatus : "denied";
  const payload: GoogleConsentState = {
    analytics_storage: analyticsStatus,
    ad_storage: adStatus,
    ad_user_data: adStatus,
    ad_personalization: adStatus,
  };
  if (typeof waitForUpdateMs === "number" && Number.isFinite(waitForUpdateMs) && waitForUpdateMs >= 0) {
    payload.wait_for_update = Math.floor(waitForUpdateMs);
  }
  return payload;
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
  if (typeof win.gtag !== "function") {
    const gtagShim: (command: string, ...args: unknown[]) => void = function gtag() {
      if (!Array.isArray(win.dataLayer)) {
        win.dataLayer = [];
      }
      // eslint-disable-next-line prefer-rest-params -- gtag.js requires native Arguments objects in dataLayer
      win.dataLayer.push(arguments);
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

function emitInitialGtagCommands(
  gtag: (command: string, ...args: unknown[]) => void,
  measurementId: string,
  options: LoadGtagScriptOptions
): void {
  if (options.consentMode !== false) {
    // Consent Mode v2 defaults must be "denied" until the user has chosen: Google treats
    // the default command as the pre-choice state for the whole page.
    gtag("consent", "default", buildConsentPayload(false, false, options.waitForUpdateMs));
    if (options.consentGranted === true) {
      gtag("consent", "update", buildConsentPayload(true, options.includeAdConsent === true));
    }
    if (typeof options.adsDataRedaction === "boolean") {
      gtag("set", "ads_data_redaction", options.adsDataRedaction);
    }
    if (typeof options.urlPassthrough === "boolean") {
      gtag("set", "url_passthrough", options.urlPassthrough);
    }
  }
  gtag("js", new Date());
  const safeConfig = sanitizeSafeObject(options.config);
  const resolvedSendPageView =
    options.sendPageView ??
    (typeof safeConfig.send_page_view === "boolean" ? safeConfig.send_page_view : false);
  gtag("config", measurementId, {
    ...safeConfig,
    send_page_view: resolvedSendPageView,
  });
}

type GtagConsentLevel = "denied" | "analytics" | "all";

function resolveConsentLevel(options: LoadGtagScriptOptions): GtagConsentLevel {
  if (options.consentMode === false || options.consentGranted !== true) {
    return "denied";
  }
  return options.includeAdConsent === true ? "all" : "analytics";
}

function syncExistingGtagConsent(
  existing: HTMLScriptElement,
  win: GtagWindowLike,
  options: LoadGtagScriptOptions
): void {
  const gtag = ensureWindowGtag(win);
  if (options.consentMode === false || options.consentGranted !== true) {
    return;
  }
  const desired = resolveConsentLevel(options);
  const current = existing.dataset.abetaGtagConsent;
  if (current === "all" || current === desired) {
    return;
  }
  gtag("consent", "update", buildConsentPayload(true, options.includeAdConsent === true));
  existing.dataset.abetaGtagConsent = desired;
}

function createGtagScriptElement(
  doc: Document,
  expectedSrc: string,
  measurementId: string,
  nonce: string | undefined,
  initialConsent: GtagConsentLevel
): HTMLScriptElement {
  const script = doc.createElement("script");
  script.async = true;
  script.src = expectedSrc;
  script.dataset.abetaGtagId = measurementId;
  script.dataset.abetaGtagConsent = initialConsent;
  if (typeof nonce === "string" && nonce.trim().length > 0) {
    script.nonce = nonce.trim();
  }
  return script;
}

/**
 * Zero-dependency, consent-gated, SSR-safe loader for Google's `gtag.js` script.
 *
 * - Validates `measurementId` against `^G-[A-Z0-9]+$`, `^GT-[A-Z0-9]+$`, or `^AW-[A-Z0-9]+$`.
 * - Returns `false` without mutating the DOM or `window.dataLayer` during SSR or when `consentGranted === false`.
 * - Deduplicates existing and in-flight `<script>` tags for the same `measurementId`, while
 *   upgrading Consent Mode via `gtag("consent", "update", ...)` if a later call passes `consentGranted: true`.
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
    syncExistingGtagConsent(existing, win, options);
    const pending = inFlightGtagLoads.get(existing);
    if (pending) {
      return pending;
    }
    return true;
  }

  const target = document.head ?? document.documentElement;
  if (!target) {
    return false;
  }

  emitInitialGtagCommands(ensureWindowGtag(win), trimmedId, options);
  const script = createGtagScriptElement(
    document,
    expectedSrc,
    trimmedId,
    options.nonce,
    resolveConsentLevel(options)
  );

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
    const safeMetadata = sanitizeSafeObject(event.metadata);
    if (event.eventName === "page_view") {
      this.gtag("event", "page_view", {
        page_location: event.page.url,
        page_path: event.page.path,
        page_title: event.page.title,
        page_id: event.pageId,
        session_id: event.sessionId,
        ...safeMetadata,
        ...(this.measurementId !== undefined ? { send_to: this.measurementId } : {}),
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
      ...safeMetadata,
      ...(this.measurementId !== undefined ? { send_to: this.measurementId } : {}),
    });
  }

  public trackBatch(events: AnalyticsEvent[]): void {
    events.forEach((event) => this.track(event));
  }

  public identify(userId: string, traits?: Record<string, unknown>): void {
    this.gtag("set", { user_id: userId });

    const cleanTraits = sanitizeSafeObject(traits);
    const entries = Object.entries(cleanTraits);
    if (entries.length > 0) {
      for (const [key, value] of entries) {
        if (value === null) {
          this.trackedUserPropertyKeys.delete(key);
        } else if (this.trackedUserPropertyKeys.size < MAX_TRACKED_USER_PROPERTIES) {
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
