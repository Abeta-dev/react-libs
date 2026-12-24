import { safeJsonStringify } from "../error-watchdog-scrub";
import type { AnalyticsAdapter, AnalyticsEvent } from "../types";

/**
 * Structural subset of `firebase/analytics` module functions injected by consumers so
 * `@abeta.dev/analytics` remains strictly zero-dependency (mirroring `FcmPushAdapter`).
 */
export interface FirebaseAnalyticsLike {
  logEvent: (
    analytics: unknown,
    eventName: string,
    eventParams?: Record<string, unknown>
  ) => void;
  setUserId?: (analytics: unknown, id: string | null) => void;
  setUserProperties?: (
    analytics: unknown,
    properties: Record<string, unknown>
  ) => void;
  setAnalyticsCollectionEnabled?: (analytics: unknown, enabled: boolean) => void;
}

export interface FirebaseAnalyticsAdapterOptions {
  /** Firebase Analytics instance created via `getAnalytics(firebaseApp)`. */
  analytics: unknown;
  /** Injected `firebase/analytics` functions (`{ logEvent, setUserId, setUserProperties, setAnalyticsCollectionEnabled }`). */
  analyticsSdk: FirebaseAnalyticsLike;
}

const MAX_EVENT_NAME_LEN = 40;
const MAX_PARAM_KEY_LEN = 40;
const MAX_PARAM_COUNT = 25;
const MAX_PARAM_STRING_LEN = 100;
const MAX_LONG_PARAM_STRING_LEN = 500;
const MAX_USER_PROP_KEY_LEN = 24;
const MAX_USER_PROP_VAL_LEN = 36;
const MAX_USER_PROPS_PER_CALL = 25;
const MAX_TRACKED_USER_PROPS = 200;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const LONG_STRING_PARAM_KEYS = new Set([
  "page_location",
  "page_path",
  "page_title",
  "page_referrer",
]);
const RESERVED_GA4_PREFIX_RE = /^(?:firebase|google|ga)_/i;
const INVALID_GA4_CHARS_RE = /\W+/g;
const LEADING_ASCII_LETTER_RE = /^[A-Za-z]/;

function stripEdgeUnderscores(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) === 95) start += 1;
  while (end > start && value.charCodeAt(end - 1) === 95) end -= 1;
  return value.slice(start, end);
}

function normalizeIdentifier(
  raw: string,
  maxLen: number,
  digitPrefix: string,
  reservedPrefix: string,
  fallback: string
): string {
  if (typeof raw !== "string") return fallback;
  let cleaned = stripEdgeUnderscores(raw.trim().replace(INVALID_GA4_CHARS_RE, "_"));
  if (!cleaned) return fallback;
  if (!LEADING_ASCII_LETTER_RE.test(cleaned)) {
    cleaned = `${digitPrefix}${cleaned}`;
  }
  if (RESERVED_GA4_PREFIX_RE.test(cleaned)) {
    cleaned = `${reservedPrefix}${cleaned}`;
  }
  return cleaned.slice(0, maxLen);
}

/**
 * Sanitizes an event name to conform to GA4 / Firebase Analytics limits:
 * ASCII letters/digits/underscores only, starting with a letter, non-reserved prefix, max 40 chars.
 */
export function sanitizeGa4EventName(raw: string): string {
  return normalizeIdentifier(raw, MAX_EVENT_NAME_LEN, "e_", "custom_", "custom_event");
}

function sanitizeGa4ParamKey(raw: string): string | null {
  if (typeof raw !== "string" || FORBIDDEN_KEYS.has(raw)) return null;
  const cleaned = normalizeIdentifier(raw, MAX_PARAM_KEY_LEN, "p_", "p_", "");
  return cleaned && !FORBIDDEN_KEYS.has(cleaned) ? cleaned : null;
}

function truncateGa4String(value: string, maxLen: number): string {
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function serializeGa4ObjectValue(value: object, maxLen: number): string | undefined {
  try {
    const serialized = safeJsonStringify(value);
    return typeof serialized === "string" ? truncateGa4String(serialized, maxLen) : undefined;
  } catch {
    return undefined;
  }
}

function sanitizeGa4ParamValue(
  key: string,
  value: unknown
): string | number | boolean | undefined {
  if (value === undefined || value === null) return undefined;
  const maxLen = LONG_STRING_PARAM_KEYS.has(key)
    ? MAX_LONG_PARAM_STRING_LEN
    : MAX_PARAM_STRING_LEN;
  if (typeof value === "string") return truncateGa4String(value, maxLen);
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return truncateGa4String(value.toString(), maxLen);
  if (typeof value === "object") return serializeGa4ObjectValue(value, maxLen);
  return undefined;
}

/**
 * Sanitizes a parameter record for GA4 / Firebase Analytics (`<= 25` keys, safe identifiers,
 * bounded primitive values, and prototype-pollution guards).
 */
export function sanitizeGa4Params(
  raw: Record<string, unknown>
): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const entries = new Map<string, string | number | boolean>();
  for (const [rawKey, rawVal] of Object.entries(raw)) {
    const key = sanitizeGa4ParamKey(rawKey);
    if (!key) continue;
    const sanitized = sanitizeGa4ParamValue(key, rawVal);
    if (sanitized === undefined) continue;
    if (!entries.has(key) && entries.size >= MAX_PARAM_COUNT) continue;
    entries.set(key, sanitized);
  }
  return Object.fromEntries(entries);
}

function sanitizeGa4UserProperties(
  traits: Record<string, unknown> | undefined
): Record<string, string | null> {
  if (!traits || typeof traits !== "object" || Array.isArray(traits)) {
    return {};
  }
  const props = new Map<string, string | null>();
  for (const [rawKey, rawVal] of Object.entries(traits)) {
    if (FORBIDDEN_KEYS.has(rawKey)) continue;
    const key = normalizeIdentifier(rawKey, MAX_USER_PROP_KEY_LEN, "p_", "p_", "");
    if (!key || FORBIDDEN_KEYS.has(key)) continue;
    if (rawVal === null) {
      props.set(key, null);
      continue;
    }
    if (typeof rawVal === "string") {
      props.set(key, rawVal.slice(0, MAX_USER_PROP_VAL_LEN));
    } else if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
      props.set(key, String(rawVal).slice(0, MAX_USER_PROP_VAL_LEN));
    } else if (typeof rawVal === "boolean" || typeof rawVal === "bigint") {
      props.set(key, String(rawVal).slice(0, MAX_USER_PROP_VAL_LEN));
    }
    if (props.size >= MAX_USER_PROPS_PER_CALL) break;
  }
  return Object.fromEntries(props);
}

/**
 * Zero-dependency Firebase Analytics (GA4) adapter consuming an injected `firebase/analytics`
 * SDK interface so non-Firebase consumers ship zero Firebase bytes.
 */
export class FirebaseAnalyticsAdapter implements AnalyticsAdapter {
  public readonly name = "firebase_analytics";
  private readonly analytics: unknown;
  private readonly sdk: FirebaseAnalyticsLike;
  private readonly trackedUserPropertyKeys = new Set<string>();

  constructor(options: FirebaseAnalyticsAdapterOptions) {
    this.analytics = options.analytics;
    this.sdk = options.analyticsSdk;
  }

  public track(event: AnalyticsEvent): void {
    if (event.eventName === "page_view") {
      const params = sanitizeGa4Params({
        page_location: event.page.url,
        page_path: event.page.path,
        page_title: event.page.title,
        page_id: event.pageId,
        session_id: event.sessionId,
        ...event.metadata,
      });
      this.sdk.logEvent(this.analytics, "page_view", params);
      return;
    }

    const eventName = sanitizeGa4EventName(event.eventName);
    const params = sanitizeGa4Params({
      event_category: event.component?.type ?? "ui_interaction",
      event_label: event.component?.name ?? event.component?.id,
      component_id: event.component?.id,
      component_type: event.component?.type,
      interaction: event.component?.interaction,
      interaction_count: event.component?.interactionCount,
      page_id: event.pageId,
      session_id: event.sessionId,
      ...event.metadata,
    });
    this.sdk.logEvent(this.analytics, eventName, params);
  }

  public trackBatch(events: AnalyticsEvent[]): void {
    for (const event of events) {
      this.track(event);
    }
  }

  public identify(userId: string, traits?: Record<string, unknown>): void {
    this.sdk.setUserId?.(this.analytics, userId);

    const sanitizedProps = sanitizeGa4UserProperties(traits);
    const entries = Object.entries(sanitizedProps);
    if (entries.length > 0) {
      for (const [key, val] of entries) {
        if (val === null) {
          this.trackedUserPropertyKeys.delete(key);
        } else if (this.trackedUserPropertyKeys.size < MAX_TRACKED_USER_PROPS) {
          this.trackedUserPropertyKeys.add(key);
        }
      }
      this.sdk.setUserProperties?.(this.analytics, sanitizedProps);
    }
  }

  public reset(): void {
    this.sdk.setUserId?.(this.analytics, null);
    if (this.trackedUserPropertyKeys.size > 0) {
      const cleared = Object.fromEntries(
        Array.from(this.trackedUserPropertyKeys, (key) => [key, null])
      );
      this.trackedUserPropertyKeys.clear();
      this.sdk.setUserProperties?.(this.analytics, cleared);
    }
  }

  public setConsent(granted: boolean): void {
    this.sdk.setAnalyticsCollectionEnabled?.(this.analytics, granted);
  }
}
