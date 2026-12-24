import { catchIfThenable } from "./thenable";

const CANONICAL_EVENT_NAME_RE = /^[a-z][a-z0-9_]{0,39}$/;
const BLOCKED_TAXONOMY_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export type TaxonomyEventName<T extends Record<string, string>> = T[keyof T];

export interface AnalyticsTrackSink {
  track: (eventName: string, metadata?: Record<string, unknown>) => unknown;
}

export type TypedEventPayloadMap = Record<string, Record<string, unknown> | undefined>;

export interface TypedTrackerOptions {
  onError?: ((error: unknown) => void) | undefined;
}

export interface TypedTracker<TPayloads extends TypedEventPayloadMap> {
  track<K extends keyof TPayloads & string>(
    event: K,
    ...args: undefined extends TPayloads[K]
      ? [metadata?: TPayloads[K]]
      : [metadata: TPayloads[K]]
  ): void;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

export function defineAnalyticsTaxonomy<const T extends Record<string, string>>(
  events: T
): Readonly<T> {
  if (!isPlainRecord(events)) {
    throw new TypeError("Analytics taxonomy must be a plain object mapping keys to snake_case event names.");
  }

  const seenValues = new Set<string>();
  const result = Object.create(null) as Record<string, string>;

  for (const key of Object.getOwnPropertyNames(events)) {
    if (BLOCKED_TAXONOMY_KEYS.has(key)) {
      throw new TypeError(`Forbidden analytics taxonomy key "${key}".`);
    }
    const desc = Object.getOwnPropertyDescriptor(events, key);
    if (!desc?.enumerable) continue;

    const value = desc.value;
    if (typeof value !== "string" || !CANONICAL_EVENT_NAME_RE.test(value)) {
      throw new TypeError(
        `Invalid analytics event name "${String(value)}" for key "${key}". Expected canonical snake_case matching /^[a-z][a-z0-9_]{0,39}$/.`
      );
    }
    if (seenValues.has(value)) {
      throw new TypeError(
        `Duplicate analytics event name "${value}" for key "${key}". Every taxonomy entry must map to a unique canonical event name.`
      );
    }
    seenValues.add(value);
    Object.defineProperty(result, key, {
      value,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }

  return Object.freeze({ ...result } as T);
}

export function createTypedTracker<TPayloads extends TypedEventPayloadMap>(
  sink: AnalyticsTrackSink,
  options?: TypedTrackerOptions
): TypedTracker<TPayloads> {
  const reportError = (err: unknown): void => {
    if (!options?.onError) return;
    try {
      options.onError(err);
    } catch {
      // Never allow telemetry error callbacks to throw into callers.
    }
  };

  return {
    track(event, ...args): void {
      const metadata = args[0] as Record<string, unknown> | undefined;
      try {
        catchIfThenable(sink.track(event, metadata), reportError);
      } catch (err) {
        reportError(err);
      }
    },
  };
}
