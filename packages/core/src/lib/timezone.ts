/**
 * Pure IANA timezone and ISO-8601 date conversion helpers.
 *
 * Uses standard `Intl.DateTimeFormat` with DST-safe offset iteration and zero
 * DOM or third-party timezone bundle dependencies. 100% RSC/Node-safe.
 */

const DATE_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Transition-sensitive annual probes (covers Jan/Jul solstices plus Mar/Apr/Sep/Oct/Nov DST windows)
const DST_PROBE_DATES: ReadonlyArray<readonly [number, number]> = [
  [0, 15],
  [2, 1],
  [2, 15],
  [2, 28],
  [3, 10],
  [3, 25],
  [6, 15],
  [8, 15],
  [9, 10],
  [9, 28],
  [10, 5],
  [10, 15],
];

function parseValidDate(value: Date | string | number | null | undefined): Date | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function extractWallClockParts(
  date: Date,
  timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number; second: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);

    const map = new Map<string, number>();
    for (const part of parts) {
      if (part.type !== "literal") {
        map.set(part.type, Number(part.value));
      }
    }

    const year = map.get("year");
    const month = map.get("month");
    const day = map.get("day");
    const hour = map.get("hour");
    const minute = map.get("minute");
    const second = map.get("second");

    if (
      year === undefined ||
      month === undefined ||
      day === undefined ||
      hour === undefined ||
      minute === undefined ||
      second === undefined
    ) {
      return null;
    }
    return {
      year,
      month,
      day,
      hour: hour === 24 ? 0 : hour,
      minute,
      second,
    };
  } catch {
    return null;
  }
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number | null {
  const parts = extractWallClockParts(new Date(utcMs), timeZone);
  if (!parts) return null;
  const wallDate = new Date(0);
  wallDate.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  wallDate.setUTCHours(
    parts.hour,
    parts.minute,
    parts.second,
    utcMs - Math.floor(utcMs / 1000) * 1000
  );
  return wallDate.getTime() - utcMs;
}

/**
 * Normalizes a `Date`, ISO string, or epoch millisecond timestamp to a canonical
 * ISO-8601 UTC string, or `null` when invalid or empty.
 */
export function toISO(value: Date | string | number | null | undefined): string | null {
  const d = parseValidDate(value);
  return d ? d.toISOString() : null;
}

/**
 * Formats an ISO timestamp or `Date` as an HTML `<input type="date">` value (`YYYY-MM-DD`)
 * in the given IANA timezone (defaults to `"UTC"`). Returns `""` on invalid input.
 */
export function isoToDateInput(
  iso: string | Date | null | undefined,
  timeZone = "UTC"
): string {
  const d = parseValidDate(iso);
  if (!d) return "";
  const parts = extractWallClockParts(d, timeZone);
  if (!parts) return "";
  const y = String(parts.year).padStart(4, "0");
  const m = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Converts a `YYYY-MM-DD` HTML date input into the exact end-of-day (`23:59:59.999`)
 * UTC ISO-8601 timestamp in the specified IANA timezone (DST-safe).
 * Returns `null` for malformed, rolled-over (e.g. `2026-02-30`), or invalid timezone inputs.
 */
export function dateInputToEndOfDayISO(
  dateInput: string,
  timeZone = "UTC"
): string | null {
  if (typeof dateInput !== "string") return null;
  const match = DATE_INPUT_RE.exec(dateInput.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const probe = new Date(0);
  probe.setUTCFullYear(year, month - 1, day);
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  probe.setUTCHours(23, 59, 59, 999);
  const targetWallUtc = probe.getTime();
  const off1 = getTimeZoneOffsetMs(targetWallUtc, timeZone);
  if (off1 === null) return null;
  const guess1 = targetWallUtc - off1;

  const off2 = getTimeZoneOffsetMs(guess1, timeZone);
  if (off2 === null) return null;
  const resolvedMs = targetWallUtc - off2;

  return new Date(resolvedMs).toISOString();
}

function resolveCanonicalTimeZone(timeZone: string | null | undefined): string | null {
  if (typeof timeZone !== "string" || timeZone.trim().length === 0) {
    return null;
  }
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: timeZone.trim() }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * Returns `true` if two IANA timezone identifiers represent the same timezone or
 * observe identical UTC offsets across annual DST transition probes and `referenceDate`.
 */
export function sameTimezone(
  tzA: string | null | undefined,
  tzB: string | null | undefined,
  referenceDate?: Date
): boolean {
  if (referenceDate !== undefined && Number.isNaN(referenceDate.getTime())) {
    return false;
  }
  const canonA = resolveCanonicalTimeZone(tzA);
  const canonB = resolveCanonicalTimeZone(tzB);
  if (!canonA || !canonB) return false;
  if (canonA === canonB) return true;

  const ref = referenceDate ?? new Date(Date.UTC(2026, 0, 15));
  const year = ref.getUTCFullYear();
  const sampleInstants = [
    ...DST_PROBE_DATES.map(([m, d]) => Date.UTC(year, m, d, 12, 0, 0)),
    ref.getTime(),
  ];

  for (const instant of sampleInstants) {
    const offA = getTimeZoneOffsetMs(instant, canonA);
    const offB = getTimeZoneOffsetMs(instant, canonB);
    if (offA === null || offB === null || offA !== offB) {
      return false;
    }
  }
  return true;
}

/**
 * Maps an integer UTC hour (`0..23`) on `referenceDate` (default: `2026-01-15 UTC`) to the
 * corresponding local 24-hour clock hour (`0..23`) in the given IANA timezone.
 * Returns `NaN` if `utcHour` is out of range, non-integer, `referenceDate` is invalid, or `timeZone` is invalid.
 */
export function utcHourLocal(
  utcHour: number,
  timeZone: string,
  referenceDate?: Date
): number {
  if (!Number.isInteger(utcHour) || utcHour < 0 || utcHour > 23) {
    return Number.NaN;
  }
  if (referenceDate !== undefined && Number.isNaN(referenceDate.getTime())) {
    return Number.NaN;
  }
  const ref = referenceDate ?? new Date(Date.UTC(2026, 0, 15));
  const instant = new Date(
    Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate(), utcHour, 0, 0)
  );
  const parts = extractWallClockParts(instant, timeZone);
  return parts ? parts.hour : Number.NaN;
}
