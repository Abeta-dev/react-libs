import * as React from "react";
import { useAnalytics } from "./provider";

export interface PageViewTrackerProps {
  pageTitle?: string | undefined;
  path?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
}

class UnserializableMetadataError extends Error {
  constructor() {
    super("Metadata value cannot be deterministically serialized");
  }
}

function serializePrimitive(val: unknown): string | null {
  if (val === null) return "null";
  if (val === undefined) return "undefined";
  const type = typeof val;
  if (type === "string") return JSON.stringify(val);
  if (type === "number") return Object.is(val, -0) ? "-0" : String(val);
  if (type === "boolean") return val ? "true" : "false";
  if (type === "bigint") return `bigint:${(val as bigint).toString()}`;
  if (type === "symbol") throw new UnserializableMetadataError();
  if (type === "function") return "undefined";
  return null;
}

function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function serializeObjectValue(
  obj: object,
  ancestors: Set<object>,
  allowToJson: boolean
): string {
  if (ancestors.has(obj)) {
    return "[Circular]";
  }

  if (allowToJson) {
    const maybeToJson: unknown = Reflect.get(obj, "toJSON");
    if (typeof maybeToJson === "function") {
      const jsonVal: unknown = (maybeToJson as () => unknown).call(obj);
      if (jsonVal === undefined) {
        throw new UnserializableMetadataError();
      }
      if (jsonVal === obj) {
        return serializeObjectValue(obj, ancestors, false);
      }
      return serializeCanonicalValue(jsonVal, ancestors, false);
    }
  }

  if (obj instanceof RegExp) {
    return `regexp:${JSON.stringify(obj.source)}/${obj.flags}`;
  }

  ancestors.add(obj);
  try {
    if (Array.isArray(obj)) {
      const items = obj.map((item) => serializeCanonicalValue(item, ancestors, true));
      return `[${items.join(",")}]`;
    }

    const keys = Object.keys(obj).sort(compareKeys);
    const entries: string[] = [];
    for (const key of keys) {
      const propVal: unknown = Reflect.get(obj, key);
      if (propVal === undefined || typeof propVal === "function") {
        continue;
      }
      entries.push(`${JSON.stringify(key)}:${serializeCanonicalValue(propVal, ancestors, true)}`);
    }
    return `{${entries.join(",")}}`;
  } finally {
    ancestors.delete(obj);
  }
}

function serializeCanonicalValue(
  val: unknown,
  ancestors: Set<object>,
  allowToJson: boolean
): string {
  const primitive = serializePrimitive(val);
  if (primitive !== null) {
    return primitive;
  }
  return serializeObjectValue(val as object, ancestors, allowToJson);
}

function serializeMetadataKey(
  metadata: Record<string, unknown> | undefined
): string | Record<string, unknown> {
  if (metadata === undefined) return "";
  try {
    return serializeCanonicalValue(metadata, new Set<object>(), true);
  } catch {
    return metadata;
  }
}

export function PageViewTracker({
  pageTitle,
  path,
  metadata,
}: PageViewTrackerProps) {
  const { trackPageView } = useAnalytics();

  const metadataRef = React.useRef<Record<string, unknown> | undefined>(metadata);

  React.useEffect(() => {
    metadataRef.current = metadata;
  }, [metadata]);

  const serializedMetadata = React.useMemo(
    () => serializeMetadataKey(metadata),
    [metadata]
  );
  const hasMetadata = metadata !== undefined;

  React.useEffect(() => {
    trackPageView(
      {
        ...(pageTitle !== undefined ? { title: pageTitle } : {}),
        ...(path !== undefined ? { path } : {}),
      },
      hasMetadata ? metadataRef.current : undefined
    );
  }, [pageTitle, path, hasMetadata, serializedMetadata, trackPageView]);

  return null;
}
