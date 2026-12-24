/**
 * Pure RFC 8693 (`act` actor claim) impersonation claim parser and expiry helpers.
 * Zero React, zero DOM, and zero browser runtime dependencies.
 *
 * Security note: This parser inspects already-decoded JWT payloads on the client
 * or server to render indicators and enforce fail-closed UI modes. Backend APIs
 * MUST cryptographically verify the JWT signature and authorize `act` claims.
 */

export type ImpersonationMode = "read_only" | "full";

/**
 * Canonical HTTP response headers stamped on impersonated responses
 * (wire-parity with `go-libs/impersonation` and `impersonation-wire-v1`).
 */
export const IMPERSONATION_HEADERS = {
  active: "X-Impersonation-Active",
  mode: "X-Impersonation-Mode",
} as const;

/**
 * Canonical fail-closed error codes returned by impersonation middleware
 * (wire-parity with `go-libs/impersonation` and `impersonation-wire-v1`).
 */
export const IMPERSONATION_ERROR_CODES = {
  expired: "IMPERSONATION_EXPIRED",
  blocked: "IMPERSONATION_BLOCKED",
} as const;

export type ImpersonationErrorCode =
  (typeof IMPERSONATION_ERROR_CODES)[keyof typeof IMPERSONATION_ERROR_CODES];

export interface ImpersonationClaim {
  /** Optional impersonation session identifier (`act.session_id` / `act.sessionId`). */
  sessionId?: string | undefined;
  /** Subject identifier (`act.sub`) of the acting operator performing impersonation. */
  actorId: string;
  /** Optional operator email (`act.email` / `act.actor_email`). */
  actorEmail?: string | undefined;
  /** Target subject identifier (`sub`) being impersonated. */
  subjectId: string;
  /** Optional tenant identifier (`act.tenant_id` / `act.tenantId` / `jwt.tenant_id`). */
  tenantId?: string | undefined;
  /** Impersonation privilege level; always defaults fail-closed to `"read_only"`. */
  mode: ImpersonationMode;
  /** Optional audit reason or ticket reference recorded in the claim. */
  reason?: string | undefined;
  /** Optional expiration timestamp in Unix epoch milliseconds. */
  expiresAt?: number | undefined;
}

const SECONDS_CUTOFF = 10_000_000_000;
const RFC3339_DATE_TIME_PREFIX_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/i;
const RFC3339_OFFSET_SUFFIX_RE = /^(?:Z|[+-]\d{2}:\d{2})$/i;

function isRfc3339Timestamp(value: string): boolean {
  if (!RFC3339_DATE_TIME_PREFIX_RE.test(value)) {
    return false;
  }
  let rest = value.slice(19);
  if (rest.startsWith(".")) {
    let end = 1;
    while (end < rest.length && rest.charCodeAt(end) >= 48 && rest.charCodeAt(end) <= 57) {
      end += 1;
    }
    if (end === 1) return false;
    rest = rest.slice(end);
  }
  return RFC3339_OFFSET_SUFFIX_RE.test(rest);
}

function readNonEmptyString(...candidates: unknown[]): string | undefined {
  for (const value of candidates) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return undefined;
}

function toEpochMs(value: unknown): number | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!isRfc3339Timestamp(trimmed)) {
      return undefined;
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isFinite(parsed)) {
      return undefined;
    }
    return parsed < SECONDS_CUTOFF ? 0 : Math.trunc(parsed);
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return undefined;
  }
  if (value <= 0) {
    return 0;
  }
  const ms = value < SECONDS_CUTOFF ? Math.trunc(value * 1000) : Math.trunc(value);
  return ms < SECONDS_CUTOFF ? 0 : ms;
}

function resolveImpersonationMode(rawMode: unknown): ImpersonationMode {
  return rawMode === "full" ? "full" : "read_only";
}

function resolveExpiresAt(
  act: Record<string, unknown>,
  jwtPayload: Record<string, unknown>
): number | undefined {
  const actExp = toEpochMs(act.exp ?? act.expiresAt ?? act.expires_at);
  const tokenExp = toEpochMs(jwtPayload.exp);
  if (actExp !== undefined && tokenExp !== undefined) {
    return Math.min(actExp, tokenExp);
  }
  return actExp ?? tokenExp;
}

/**
 * Parses an RFC 8693 `act` (actor) claim from a decoded JWT payload.
 * Returns `null` when no valid impersonation claim is present.
 * Defaults `mode` fail-closed to `"read_only"` unless explicitly `"full"`.
 */
export function parseImpersonationClaim(
  jwtPayload: Record<string, unknown> | null | undefined
): ImpersonationClaim | null {
  if (!jwtPayload || typeof jwtPayload !== "object" || Array.isArray(jwtPayload)) {
    return null;
  }

  const rawAct = jwtPayload.act;
  if (!rawAct || typeof rawAct !== "object" || Array.isArray(rawAct)) {
    return null;
  }

  const act = rawAct as Record<string, unknown>;
  const actorId = readNonEmptyString(act.sub, act.actor_id, act.actorId);
  const subjectId = readNonEmptyString(jwtPayload.sub, act.subject_id, act.subjectId);

  if (!actorId || !subjectId) {
    return null;
  }

  const sessionId = readNonEmptyString(
    act.session_id,
    act.sessionId,
    jwtPayload.session_id,
    jwtPayload.sessionId
  );
  const tenantId = readNonEmptyString(
    act.tenant_id,
    act.tenantId,
    jwtPayload.tenant_id,
    jwtPayload.tenantId
  );
  const actorEmail = readNonEmptyString(act.email, act.actor_email, act.actorEmail);
  const reason = readNonEmptyString(act.reason, jwtPayload.impersonation_reason);
  const mode = resolveImpersonationMode(
    act.mode ?? act.impersonation_mode ?? jwtPayload.impersonation_mode
  );
  const expiresAt = resolveExpiresAt(act, jwtPayload);

  const claim: ImpersonationClaim = {
    actorId,
    subjectId,
    mode,
  };
  if (sessionId !== undefined) {
    claim.sessionId = sessionId;
  }
  if (actorEmail !== undefined) {
    claim.actorEmail = actorEmail;
  }
  if (tenantId !== undefined) {
    claim.tenantId = tenantId;
  }
  if (reason !== undefined) {
    claim.reason = reason;
  }
  if (expiresAt !== undefined) {
    claim.expiresAt = expiresAt;
  }

  return claim;
}

/**
 * Returns `true` when `claim` is missing (`null`/`undefined`), has a non-finite
 * `expiresAt`, or its `expiresAt` timestamp has elapsed relative to `nowMs`.
 * Returns `false` when a valid claim has no `expiresAt` or expires in the future.
 */
export function isImpersonationExpired(
  claim: ImpersonationClaim | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!claim) {
    return true;
  }
  if (claim.expiresAt === undefined) {
    return false;
  }
  const expMs = toEpochMs(claim.expiresAt);
  if (expMs === undefined || expMs <= 0) {
    return true;
  }
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return expMs <= safeNow;
}

/**
 * Returns milliseconds remaining until `claim.expiresAt` relative to `nowMs`,
 * `0` if already expired or malformed, or `undefined` if `claim` has no expiration.
 */
export function getImpersonationRemainingMs(
  claim: ImpersonationClaim | null | undefined,
  nowMs: number = Date.now()
): number | undefined {
  if (!claim || claim.expiresAt === undefined) {
    return undefined;
  }
  const expMs = toEpochMs(claim.expiresAt);
  if (expMs === undefined || expMs <= 0) {
    return 0;
  }
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return Math.max(0, expMs - safeNow);
}
