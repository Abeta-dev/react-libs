const CANONICAL_EVENT_NAME_RE = /^[a-z][a-z0-9_]{0,39}$/;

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
    ...args: TPayloads[K] extends undefined
      ? [metadata?: undefined]
      : [metadata: TPayloads[K]]
  ): void;
}

export function defineAnalyticsTaxonomy<const T extends Record<string, string>>(
  events: T
): Readonly<T> {
  const entries: Array<[string, string]> = [];
  for (const key of Object.keys(events)) {
    const desc = Object.getOwnPropertyDescriptor(events, key);
    const value = desc?.value;
    if (typeof value !== "string" || !CANONICAL_EVENT_NAME_RE.test(value)) {
      throw new TypeError(
        `Invalid analytics event name "${String(value)}" for key "${key}". Expected canonical snake_case matching /^[a-z][a-z0-9_]{0,39}$/.`
      );
    }
    entries.push([key, value]);
  }
  return Object.freeze(Object.fromEntries(entries) as T);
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
        const res = sink.track(event, metadata);
        if (res instanceof Promise) {
          res.catch(reportError);
        }
      } catch (err) {
        reportError(err);
      }
    },
  };
}
