/**
 * Pure RSC/Node-safe feature flag evaluation and normalization helpers.
 * Zero React, zero DOM, and zero browser runtime dependencies.
 */

export interface FeatureFlagDecision {
  /** Stable feature flag identifier (e.g., `"billing_v2"`). */
  key: string;
  /** Whether the feature is enabled for the evaluated context. */
  enabled: boolean;
  /** Optional evaluation source (e.g., `"static"`, `"remote"`, `"override"`). */
  source?: string | undefined;
  /** Optional percentage rollout (0–100) recorded by the flag evaluator. */
  rolloutPct?: number | undefined;
}

/**
 * Dictionary of feature flags keyed by flag identifier.
 * Values may be plain booleans or rich `FeatureFlagDecision` objects.
 */
export type FeatureFlagMap = Readonly<Record<string, boolean | FeatureFlagDecision>>;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function extractDecisionBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") {
    return value;
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "enabled" in value &&
    typeof (value as { enabled?: unknown }).enabled === "boolean"
  ) {
    return (value as { enabled: boolean }).enabled;
  }
  return undefined;
}

/**
 * Normalizes a `FeatureFlagMap` or an array of `FeatureFlagDecision` entries
 * into a flat, prototype-pollution-safe `Record<string, boolean>`.
 */
export function normalizeFeatureFlagMap(
  input: FeatureFlagMap | readonly FeatureFlagDecision[] | null | undefined
): Record<string, boolean> {
  const entries = new Map<string, boolean>();
  if (!input || typeof input !== "object") {
    return {};
  }

  if (Array.isArray(input)) {
    for (const item of input) {
      if (
        item &&
        typeof item === "object" &&
        typeof item.key === "string" &&
        item.key.length > 0 &&
        !FORBIDDEN_KEYS.has(item.key) &&
        typeof item.enabled === "boolean"
      ) {
        entries.set(item.key, item.enabled);
      }
    }
    return Object.fromEntries(entries);
  }

  for (const [key, rawValue] of Object.entries(input)) {
    if (key.length === 0 || FORBIDDEN_KEYS.has(key)) {
      continue;
    }
    const boolVal = extractDecisionBoolean(rawValue);
    if (boolVal !== undefined) {
      entries.set(key, boolVal);
    }
  }

  return Object.fromEntries(entries);
}

/**
 * Evaluates whether `flagKey` is enabled in `flags`, returning `fallback`
 * (default `false`, fail-closed) when `flags` is nullish or the key is absent.
 */
export function isFeatureEnabled(
  flags: FeatureFlagMap | null | undefined,
  flagKey: string,
  fallback = false
): boolean {
  if (
    !flags ||
    typeof flags !== "object" ||
    Array.isArray(flags) ||
    typeof flagKey !== "string" ||
    flagKey.length === 0 ||
    FORBIDDEN_KEYS.has(flagKey)
  ) {
    return fallback;
  }

  const descriptor = Object.getOwnPropertyDescriptor(flags, flagKey);
  if (!descriptor || !descriptor.enumerable) {
    return fallback;
  }

  const boolVal = extractDecisionBoolean(descriptor.value);
  return boolVal ?? fallback;
}
