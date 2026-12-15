/**
 * Pure RSC/Node-safe status classification and expiry/SLA window evaluation helpers.
 * Zero React or DOM dependencies.
 */

export type RagTone = "green" | "amber" | "red" | "info" | "neutral";
export type ExpiryStatus = "VERIFIED" | "EXPIRING" | "EXPIRED" | "PENDING";
export type ExpiryUrgency = "expired" | "critical" | "warning" | "ok" | "pending";
export type DateInput = Date | string | number;
export type RagToneOverrides = Readonly<Record<string, RagTone>> | ReadonlyMap<string, RagTone>;

export interface ExpiryInputItem {
  id: string;
  label: string;
  subtitle?: string | undefined;
  expiresAt?: DateInput | null | undefined;
  startedAt?: DateInput | null | undefined;
  warnDays?: number | undefined;
  criticalDays?: number | undefined;
  windowDays?: number | undefined;
  progressPct?: number | undefined;
}

export interface EvaluateExpiryOptions {
  now?: DateInput | undefined;
  warnDays?: number | undefined;
  criticalDays?: number | undefined;
}

export interface EvaluatedExpiryItem {
  id: string;
  label: string;
  subtitle?: string | undefined;
  status: ExpiryStatus;
  urgency: ExpiryUrgency;
  tone: RagTone;
  daysLeft: number | null;
  progressPct: number;
  expiresAt: Date | null;
}

const DAY_MS = 86_400_000;

const DEFAULT_RAG_MAP = new Map<string, RagTone>(
  (
    [
      ["green", "green,ok,healthy,active,verified,approved,completed,passed,paid,success"],
      ["amber", "amber,warning,warn,pending,expiring,expiring_soon,on_hold,degraded,partial"],
      ["red", "red,critical,error,failed,expired,overdue,rejected,blocked,suspended,invalid,cancelled"],
      ["info", "info,in_progress,running,processing,open,syncing"],
    ] as const
  ).flatMap(([tone, words]) => words.split(",").map((w) => [w, tone] as const))
);

function normToken(raw: string): string {
  return (raw.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("_");
}

function findOverride(norm: string, ov?: RagToneOverrides): RagTone | undefined {
  if (!ov) return undefined;
  const entries = ov instanceof Map ? ov.entries() : Object.entries(ov);
  for (const [k, v] of entries) {
    if (normToken(k) === norm) return v;
  }
  return undefined;
}

/** Normalizes an arbitrary status token into one of 5 WCAG 2.2 AA RAG tones. */
export function normalizeRagTone(
  status: string | null | undefined,
  overrides?: RagToneOverrides
): RagTone {
  if (!status) return "neutral";
  const norm = normToken(status);
  if (!norm) return "neutral";
  return findOverride(norm, overrides) ?? DEFAULT_RAG_MAP.get(norm) ?? "neutral";
}

function parseDate(v: DateInput | null | undefined): Date | null {
  if (v == null || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function clampPct(v: number): number {
  return Number.isFinite(v) ? Math.round(Math.min(100, Math.max(0, v))) : 0;
}

function nonNeg(v: number | undefined, fallback: number): number {
  return v !== undefined && Number.isFinite(v) && v >= 0 ? v : fallback;
}

function classify(remMs: number, warn: number, crit: number): readonly [ExpiryStatus, ExpiryUrgency, RagTone] {
  if (remMs <= 0) return ["EXPIRED", "expired", "red"];
  if (remMs <= crit * DAY_MS) return ["EXPIRING", "critical", "red"];
  if (remMs <= warn * DAY_MS) return ["EXPIRING", "warning", "amber"];
  return ["VERIFIED", "ok", "green"];
}

function calcProgress(item: ExpiryInputItem, remMs: number, exp: Date, warn: number): number {
  if (item.progressPct !== undefined) return clampPct(item.progressPct);
  if (remMs <= 0) return 0;
  const start = parseDate(item.startedAt);
  const span =
    start && exp > start
      ? exp.getTime() - start.getTime()
      : Math.max(1, nonNeg(item.windowDays, warn || 30)) * DAY_MS;
  return clampPct((remMs / span) * 100);
}

/**
 * Deterministically evaluates an expiry/SLA item against `options.now`, mirroring
 * `go-app-kit/expirywatch` (`VERIFIED` | `EXPIRING` | `EXPIRED` | `PENDING`).
 */
export function evaluateExpiryItem(
  item: ExpiryInputItem,
  options?: EvaluateExpiryOptions
): EvaluatedExpiryItem {
  const ref = parseDate(options?.now) ?? new Date();
  const exp = parseDate(item.expiresAt);
  const warn = nonNeg(item.warnDays ?? options?.warnDays, 30);
  const crit = Math.min(nonNeg(item.criticalDays ?? options?.criticalDays, 7), warn);
  const remMs = exp ? exp.getTime() - ref.getTime() : 0;
  const [status, urgency, tone] = exp
    ? classify(remMs, warn, crit)
    : (["PENDING", "pending", "neutral"] as const);

  return {
    id: item.id,
    label: item.label,
    ...(item.subtitle !== undefined ? { subtitle: item.subtitle } : {}),
    status,
    urgency,
    tone,
    daysLeft: exp ? Math.floor(remMs / DAY_MS) : null,
    progressPct: exp ? calcProgress(item, remMs, exp, warn) : clampPct(item.progressPct ?? 0),
    expiresAt: exp,
  };
}
