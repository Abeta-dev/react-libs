/**
 * Pure RSC/Node-safe status classification and expiry/SLA window evaluation helpers.
 * Zero React or DOM dependencies.
 */

import { normalizeCsvHeader } from "./spreadsheet";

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

const TONES: ReadonlyArray<readonly [RagTone, string]> = [
  ["green", " green ok healthy active verified approved completed passed paid success "],
  ["amber", " amber warning warn pending expiring expiring_soon on_hold degraded partial "],
  [
    "red",
    " red critical error failed expired overdue rejected blocked suspended invalid cancelled canceled ",
  ],
  ["info", " info in_progress running processing open syncing "],
];

/** Normalizes an arbitrary status token into one of 5 WCAG 2.2 AA RAG tones. */
export function normalizeRagTone(
  status: string | null | undefined,
  overrides?: RagToneOverrides
): RagTone {
  const norm = status ? normalizeCsvHeader(status) : "";
  if (!norm) return "neutral";
  if (overrides) {
    for (const [k, v] of overrides instanceof Map ? overrides : Object.entries(overrides)) {
      if (normalizeCsvHeader(k) === norm) return v;
    }
  }
  const needle = ` ${norm} `;
  return TONES.find(([, words]) => words.includes(needle))?.[0] ?? "neutral";
}

function toDate(v: DateInput | null | undefined): Date | null {
  if (
    v == null ||
    v === "" ||
    !(v instanceof Date || typeof v === "string" || (typeof v === "number" && Number.isFinite(v)))
  ) {
    return null;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function nonNeg(v: number | undefined, fallback: number): number {
  return v !== undefined && v >= 0 && Number.isFinite(v) ? v : fallback;
}

function classify(
  exp: Date | null,
  days: number,
  warn: number,
  crit: number
): readonly [ExpiryStatus, ExpiryUrgency, RagTone] {
  if (!exp) return ["PENDING", "pending", "neutral"];
  if (days <= 0) return ["EXPIRED", "expired", "red"];
  if (days <= crit) return ["EXPIRING", "critical", "red"];
  if (days <= warn) return ["EXPIRING", "warning", "amber"];
  return ["VERIFIED", "ok", "green"];
}

/**
 * Deterministically evaluates an expiry/SLA item against `options.now`, mirroring
 * `go-app-kit/expirywatch` (`VERIFIED` | `EXPIRING` | `EXPIRED` | `PENDING`).
 */
export function evaluateExpiryItem(
  item: ExpiryInputItem,
  options?: EvaluateExpiryOptions
): EvaluatedExpiryItem {
  const exp = toDate(item.expiresAt);
  const warn = nonNeg(item.warnDays, nonNeg(options?.warnDays, 30));
  const crit = Math.min(nonNeg(item.criticalDays, nonNeg(options?.criticalDays, 7)), warn);
  const days = exp ? (+exp - +(toDate(options?.now) ?? new Date())) / 86_400_000 : 0;
  const [status, urgency, tone] = classify(exp, days, warn, crit);
  const st = toDate(item.startedAt);
  const span =
    st && exp && exp > st
      ? (+exp - +st) / 86_400_000
      : Math.max(1, nonNeg(item.windowDays, warn || 30));
  const rawPct = item.progressPct ?? (exp && days > 0 ? (days / span) * 100 : 0);

  return {
    id: item.id,
    label: item.label,
    ...(item.subtitle !== undefined ? { subtitle: item.subtitle } : {}),
    status,
    urgency,
    tone,
    daysLeft: exp ? Math.floor(days) : null,
    progressPct: Number.isFinite(rawPct) ? Math.round(Math.min(100, Math.max(0, rawPct))) : 0,
    expiresAt: exp,
  };
}
