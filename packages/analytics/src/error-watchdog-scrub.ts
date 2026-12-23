import type { RuntimeErrorEvent } from "./error-watchdog-types";

export interface WatchdogScrubOptions {
  scrubSecrets: boolean;
  sanitizeText?: ((text: string) => string) | undefined;
  reportInternalError: (err: unknown) => void;
}

export interface WatchdogScrubber {
  scrub: (value: string | undefined) => string | undefined;
  scrubMetadata: (
    meta: Record<string, unknown> | undefined,
    sourceObjects: ReadonlyArray<Record<string, unknown> | undefined>
  ) => Record<string, unknown> | undefined;
  applySanitization: (
    event: Omit<RuntimeErrorEvent, "count" | "timestamp">
  ) => Omit<RuntimeErrorEvent, "count" | "timestamp">;
}

const WATCHDOG_SECRET_KEYS = new Set([
  "access_token",
  "accesstoken",
  "refresh_token",
  "refreshtoken",
  "id_token",
  "idtoken",
  "session_token",
  "sessiontoken",
  "csrf_token",
  "csrftoken",
  "api_key",
  "api-key",
  "apikey",
  "x_api_key",
  "x-api-key",
  "password",
  "passwd",
  "pwd",
  "secret",
  "client_secret",
  "clientsecret",
  "private_key",
  "privatekey",
  "authorization",
  "auth_token",
  "authtoken",
  "cookie",
  "set_cookie",
  "set-cookie",
  "token",
]);

const WATCHDOG_SECRET_TOKENS = new Set([
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "apikey",
  "privatekey",
]);

const BLOCKED_META_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const WATCHDOG_SENTINEL_ORIGIN = "https://abeta.invalid";

function isSensitiveSecretKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (WATCHDOG_SECRET_KEYS.has(lower)) return true;
  const snake = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  if (WATCHDOG_SECRET_KEYS.has(snake)) return true;
  return snake.split(/[_-]+/).some((part) => WATCHDOG_SECRET_TOKENS.has(part));
}

export function buildFingerprint(parts: Array<string | number | undefined>): string {
  return parts
    .map((p) => (p === undefined ? "" : String(p)))
    .join("|");
}

export function extractErrorDetails(error: unknown): { message: string; stack?: string | undefined } {
  if (error instanceof Error) {
    return {
      message: error.message || error.name || "Unknown error",
      stack: error.stack,
    };
  }
  if (typeof error === "string") {
    return { message: error };
  }
  try {
    return { message: JSON.stringify(error) };
  } catch {
    return { message: String(error) };
  }
}

export function stripQueryAndHash(url: string): string {
  const queryIdx = url.indexOf("?");
  const hashIdx = url.indexOf("#");
  let end = url.length;
  if (queryIdx !== -1 && queryIdx < end) end = queryIdx;
  if (hashIdx !== -1 && hashIdx < end) end = hashIdx;
  return url.slice(0, end);
}

export function defaultNormalizeLoopKey(input: { method: string; url: string }): string {
  return `${input.method} ${stripQueryAndHash(input.url)}`;
}

function normalizeTrailingSlashes(path: string): string {
  if (path.length <= 1) return path;
  let end = path.length;
  while (end > 1 && path.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return path.slice(0, end);
}

function scrubSensitiveKeyValues(value: string): string {
  const afterEq = value.replace(
    /(\b[A-Za-z][A-Za-z0-9_-]{2,32})=([^\s&#;]+)/g,
    (match, key: string) =>
      isSensitiveSecretKey(key) ? `${key}=[REDACTED]` : match
  );
  const afterQuotedColon = afterEq.replace(
    /(["']?)([A-Za-z][A-Za-z0-9_-]{2,32})\1(\s*:\s*)(["'])[^"']*\4/g,
    (match, q1: string, key: string, sep: string, q2: string) =>
      isSensitiveSecretKey(key)
        ? `${q1}${key}${q1}${sep}${q2}[REDACTED]${q2}`
        : match
  );
  return afterQuotedColon.replace(
    /(\b[A-Za-z][A-Za-z0-9_-]{2,32})(\s*:\s*)(?!\[REDACTED\]|["'{[])([^\s,;}\]'"`]+)/g,
    (match, key: string, sep: string) =>
      isSensitiveSecretKey(key) ? `${key}${sep}[REDACTED]` : match
  );
}

export function defaultScrubSecrets(value: string): string {
  const redactedCreds = value
    .replace(/\b(Bearer|Basic)\s+(?!\[REDACTED\])[a-z0-9._~+/=-]{6,}/gi, "$1 [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, "[REDACTED_JWT]")
    .replace(/(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, "$1[REDACTED]:[REDACTED]@");

  return scrubSensitiveKeyValues(redactedCreds)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "[REDACTED_PAN]")
    .replace(/(?<![\dA-Za-z])[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?![\dA-Za-z])/g, "[REDACTED_AADHAAR]")
    .replace(/\+\d{10,15}\b/g, "[REDACTED_PHONE]")
    .replace(/\+\d{1,3}[\s.-]\d{3,5}[\s.-]\d{4,6}\b/g, "[REDACTED_PHONE]")
    .replace(/\+\d{1,3}-\d{3}-\d{3}-\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/\(\d{3}\)\s?\d{3}-\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/\b\d{3}-\d{3}-\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/(?<![\dA-Za-z])[6-9]\d{9}(?![\dA-Za-z])/g, "[REDACTED_PHONE]");
}

export function isSameEndpoint(targetUrl: string, watchdogEndpoint: string): boolean {
  const normTarget = normalizeTrailingSlashes(stripQueryAndHash(targetUrl).trim());
  const normEndpoint = normalizeTrailingSlashes(stripQueryAndHash(watchdogEndpoint).trim());
  if (!normTarget || !normEndpoint) return false;
  if (normTarget === normEndpoint) return true;
  try {
    const base =
      typeof window !== "undefined" &&
      typeof window.location?.origin === "string" &&
      window.location.origin !== "null"
        ? window.location.origin
        : WATCHDOG_SENTINEL_ORIGIN;
    const a = new URL(normTarget, base);
    const b = new URL(normEndpoint, base);
    return (
      a.origin === b.origin &&
      normalizeTrailingSlashes(a.pathname) === normalizeTrailingSlashes(b.pathname)
    );
  } catch {
    return false;
  }
}

export function safeJsonStringify(value: unknown): string {
  const ancestors: object[] = [];
  return JSON.stringify(value, function (this: unknown, _key: string, val: unknown) {
    if (typeof val === "bigint") {
      return val.toString();
    }
    if (val && typeof val === "object") {
      while (ancestors.length > 0 && ancestors.at(-1) !== this) {
        ancestors.pop();
      }
      if (ancestors.includes(val)) {
        return "[Circular]";
      }
      ancestors.push(val);
    }
    return val;
  });
}

export function createWatchdogScrubber(options: WatchdogScrubOptions): WatchdogScrubber {
  const scrub = (value: string | undefined): string | undefined => {
    if (value === undefined) return undefined;
    let cleaned = value;
    if (options.sanitizeText) {
      try {
        cleaned = options.sanitizeText(cleaned);
      } catch (err) {
        options.reportInternalError(err);
        return "[REDACTED]";
      }
    }
    return options.scrubSecrets ? defaultScrubSecrets(cleaned) : cleaned;
  };

  const scrubMetadataValue = (val: unknown, depth: number, ancestors: Set<object>): unknown => {
    if (typeof val === "string") return scrub(val) ?? val;
    if (!val || typeof val !== "object") return val;
    if (ancestors.has(val)) return "[Circular]";
    if (depth <= 0) return "[Truncated]";
    ancestors.add(val);
    try {
      if (Array.isArray(val)) {
        return val.map((item) => scrubMetadataValue(item, depth - 1, ancestors));
      }
      const record = val as Record<string, unknown>;
      const entries: Array<[string, unknown]> = [];
      for (const k of Object.keys(record)) {
        if (BLOCKED_META_KEYS.has(k)) continue;
        const desc = Object.getOwnPropertyDescriptor(record, k);
        if (!desc) continue;
        entries.push([
          k,
          isSensitiveSecretKey(k) ? "[REDACTED]" : scrubMetadataValue(desc.value, depth - 1, ancestors),
        ]);
      }
      return Object.fromEntries(entries);
    } finally {
      ancestors.delete(val);
    }
  };

  const scrubMetadata = (
    meta: Record<string, unknown> | undefined,
    sourceObjects: ReadonlyArray<Record<string, unknown> | undefined>
  ): Record<string, unknown> | undefined => {
    if (!meta) return undefined;
    if (!options.sanitizeText && !options.scrubSecrets) return meta;
    const ancestors = new Set<object>();
    for (const src of sourceObjects) {
      if (src) ancestors.add(src);
    }
    return scrubMetadataValue(meta, 4, ancestors) as Record<string, unknown>;
  };

  const applySanitization = (
    event: Omit<RuntimeErrorEvent, "count" | "timestamp">
  ): Omit<RuntimeErrorEvent, "count" | "timestamp"> => {
    const cleanMessage = scrub(event.message) ?? event.message;
    const cleanStack = scrub(event.stack);
    const cleanSource = scrub(event.source);
    const cleanUrl = scrub(event.url);
    const cleanFingerprint = scrub(event.fingerprint) ?? event.fingerprint;
    return {
      ...event,
      message: cleanMessage,
      fingerprint: cleanFingerprint,
      ...(cleanStack !== undefined ? { stack: cleanStack } : {}),
      ...(cleanSource !== undefined ? { source: cleanSource } : {}),
      ...(cleanUrl !== undefined ? { url: cleanUrl } : {}),
    };
  };

  return { scrub, scrubMetadata, applySanitization };
}
