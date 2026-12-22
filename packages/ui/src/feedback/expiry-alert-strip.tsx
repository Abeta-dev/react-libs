"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { RagBadge } from "../data-display/rag-badge";
import {
  evaluateExpiryItem,
  type DateInput,
  type EvaluatedExpiryItem,
  type ExpiryInputItem,
  type ExpiryUrgency,
  type RagTone,
} from "../lib/status-helpers";

export interface ExpiryAlertItem extends ExpiryInputItem {
  /** Optional trailing action slot (e.g., renew button or link). */
  action?: React.ReactNode | undefined;
}

export interface ExpiryAlertStripLabels {
  /** Accessible `aria-label` on the strip `<section>` container. */
  regionLabel?: string | undefined;
  /** Formats overdue days for expired items. */
  expiredText?: ((daysOverdue: number) => string) | undefined;
  /** Label used when an item expires within the current 24-hour window (`daysLeft === 0`). */
  dueTodayText?: string | undefined;
  /** Formats positive remaining days. */
  daysLeftText?: ((daysRemaining: number) => string) | undefined;
  /** Label shown when `expiresAt` is missing or unscheduled. */
  pendingText?: string | undefined;
  /** Optional urgency badge text overrides keyed by `ExpiryUrgency`. */
  statusLabels?: Partial<Record<ExpiryUrgency, string>> | undefined;
  /** Accessible `aria-label` formatter for each item's `role="progressbar"`. */
  progressAriaLabel?: ((label: string, progressPct: number) => string) | undefined;
  /** Overflow indicator formatter when `maxVisible` truncates the list. */
  moreText?: ((hiddenCount: number) => string) | undefined;
}

export interface ExpiryAlertStripProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
  /** Tracked expiry, certificate, license, or SLA items. */
  items: readonly ExpiryAlertItem[];
  /**
   * Deterministic reference timestamp (`Date`, ISO string, or epoch ms).
   * Pass explicitly during SSR for hydration parity; when omitted, client time is populated after mount.
   */
  now?: DateInput | undefined;
  /** Default warning threshold in days before expiration (default: `30`). */
  warnDays?: number | undefined;
  /** Default critical threshold in days before expiration (default: `7`). */
  criticalDays?: number | undefined;
  /** Sort items soonest-first (expired -> critical -> warning -> ok -> pending; default: `true`). */
  sortByUrgency?: boolean | undefined;
  /** Optional maximum number of items displayed before collapsing the remainder into a count indicator. */
  maxVisible?: number | undefined;
  /** Optional heading rendered above the strip items. */
  title?: React.ReactNode | undefined;
  /** Message displayed when `items` is empty (default: `"All tracked items are up to date."`). */
  emptyText?: React.ReactNode | undefined;
  /** Compact density mode for inline headers and sidebars. */
  compact?: boolean | undefined;
  /** Optional i18n label and formatter overrides. */
  labels?: ExpiryAlertStripLabels | undefined;
  /** Optional click handler making each row an accessible interactive button (`>= 44px` touch target). */
  onItemClick?: ((item: EvaluatedExpiryItem) => void) | undefined;
}

interface EvaluatedEntry {
  source: ExpiryAlertItem;
  evaluated: EvaluatedExpiryItem;
}

function getUrgencyRank(urgency: ExpiryUrgency): number {
  switch (urgency) {
    case "expired":
      return 0;
    case "critical":
      return 1;
    case "warning":
      return 2;
    case "ok":
      return 3;
    case "pending":
    default:
      return 4;
  }
}

function getProgressBarFillClass(tone: RagTone): string {
  switch (tone) {
    case "red":
      return "bg-red-600 dark:bg-red-400";
    case "amber":
      return "bg-amber-600 dark:bg-amber-400";
    case "green":
      return "bg-emerald-600 dark:bg-emerald-400";
    case "info":
      return "bg-blue-600 dark:bg-blue-400";
    case "neutral":
    default:
      return "bg-muted-foreground";
  }
}

function resolveUrgencyBadgeLabel(
  urgency: ExpiryUrgency,
  statusLabels?: Partial<Record<ExpiryUrgency, string>>
): string {
  switch (urgency) {
    case "expired":
      return statusLabels?.expired ?? "Expired";
    case "critical":
      return statusLabels?.critical ?? "Critical";
    case "warning":
      return statusLabels?.warning ?? "Expiring";
    case "ok":
      return statusLabels?.ok ?? "Healthy";
    case "pending":
    default:
      return statusLabels?.pending ?? "Pending";
  }
}

function formatCountdownText(
  evaluated: EvaluatedExpiryItem,
  labels?: ExpiryAlertStripLabels
): string {
  if (evaluated.daysLeft === null || evaluated.urgency === "pending") {
    return labels?.pendingText ?? "Pending";
  }
  if (evaluated.urgency === "expired") {
    const overdue = Math.abs(evaluated.daysLeft);
    if (labels?.expiredText) {
      return labels.expiredText(overdue);
    }
    return overdue === 0 ? "Expired today" : `Expired ${overdue}d ago`;
  }
  if (evaluated.daysLeft === 0) {
    return labels?.dueTodayText ?? "Expires today";
  }
  if (labels?.daysLeftText) {
    return labels.daysLeftText(evaluated.daysLeft);
  }
  return `${evaluated.daysLeft}d left`;
}

function createPendingPlaceholder(item: ExpiryAlertItem): EvaluatedExpiryItem {
  const base =
    item.subtitle !== undefined
      ? { id: item.id, label: item.label, subtitle: item.subtitle }
      : { id: item.id, label: item.label };
  const pct =
    item.progressPct !== undefined && Number.isFinite(item.progressPct)
      ? Math.round(Math.min(100, Math.max(0, item.progressPct)))
      : 0;
  return {
    ...base,
    status: "PENDING",
    urgency: "pending",
    tone: "neutral",
    daysLeft: null,
    progressPct: pct,
    expiresAt: null,
  };
}

function parseValidNow(now: DateInput | undefined): Date | null {
  if (
    now == null ||
    now === "" ||
    !(
      now instanceof Date ||
      typeof now === "string" ||
      (typeof now === "number" && Number.isFinite(now))
    )
  ) {
    return null;
  }
  const d = new Date(now);
  return Number.isNaN(d.getTime()) ? null : d;
}

function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function sortEntries(entries: EvaluatedEntry[]): EvaluatedEntry[] {
  return [...entries].sort((a, b) => {
    const rankDiff = getUrgencyRank(a.evaluated.urgency) - getUrgencyRank(b.evaluated.urgency);
    if (rankDiff !== 0) return rankDiff;
    const timeA = a.evaluated.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const timeB = b.evaluated.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
    if (timeA !== timeB) return timeA - timeB;
    return compareIds(a.evaluated.id, b.evaluated.id);
  });
}

function ExpiryAlertRow({
  entry,
  compact,
  labels,
  onItemClick,
}: {
  entry: EvaluatedEntry;
  compact: boolean;
  labels?: ExpiryAlertStripLabels | undefined;
  onItemClick?: ((item: EvaluatedExpiryItem) => void) | undefined;
}) {
  const { evaluated, source } = entry;
  const countdown = formatCountdownText(evaluated, labels);
  const badgeLabel = resolveUrgencyBadgeLabel(evaluated.urgency, labels?.statusLabels);
  const progressAria = labels?.progressAriaLabel
    ? labels.progressAriaLabel(evaluated.label, evaluated.progressPct)
    : `${evaluated.label}: ${evaluated.progressPct}% remaining`;

  const body = (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between",
        compact ? "gap-1.5" : "gap-2.5"
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">{evaluated.label}</span>
          <RagBadge tone={evaluated.tone} size="sm" label={badgeLabel} />
        </div>
        {evaluated.subtitle && !compact ? (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{evaluated.subtitle}</p>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-3 sm:w-52">
        <div
          role="progressbar"
          aria-label={progressAria}
          aria-valuenow={evaluated.progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn(
              "h-full rounded-full transition-all duration-300 motion-reduce:transition-none",
              getProgressBarFillClass(evaluated.tone)
            )}
            style={{ width: `${evaluated.progressPct}%` }}
          />
        </div>
        <span className="w-24 shrink-0 text-right text-xs font-medium tabular-nums text-muted-foreground">
          {countdown}
        </span>
      </div>
    </div>
  );

  let rowPaddingClass = "px-3.5 py-2.5";
  if (onItemClick) {
    rowPaddingClass = "p-0";
  } else if (compact) {
    rowPaddingClass = "px-3 py-2";
  }

  return (
    <li
      data-slot="expiry-alert-item"
      data-urgency={evaluated.urgency}
      className={cn(
        "flex items-center gap-2 rounded-lg border border-border bg-background transition-colors",
        rowPaddingClass
      )}
    >
      {onItemClick ? (
        <button
          type="button"
          onClick={() => onItemClick(evaluated)}
          className={cn(
            "flex min-h-[44px] w-full min-w-0 flex-1 cursor-pointer items-center rounded-lg text-left transition-colors hover:bg-abeta-accent-hover/50",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            compact ? "px-3 py-2" : "px-3.5 py-2.5"
          )}
        >
          {body}
        </button>
      ) : (
        <div className="min-w-0 flex-1">{body}</div>
      )}
      {source.action ? <div className="shrink-0 pr-2">{source.action}</div> : null}
    </li>
  );
}

function resolveVisibleLimit(maxVisible: number | undefined, total: number): number {
  return maxVisible !== undefined && Number.isFinite(maxVisible) && maxVisible > 0
    ? Math.floor(maxVisible)
    : total;
}

function formatUrgentSummary(entries: readonly EvaluatedEntry[]): string | null {
  let expiredCount = 0;
  let criticalCount = 0;
  for (const entry of entries) {
    if (entry.evaluated.urgency === "expired") expiredCount += 1;
    else if (entry.evaluated.urgency === "critical") criticalCount += 1;
  }
  const parts: string[] = [];
  if (expiredCount > 0) parts.push(`${expiredCount} expired`);
  if (criticalCount > 0) parts.push(`${criticalCount} critical`);
  return parts.length > 0 ? `${parts.join(", ")} out of ${entries.length} tracked items` : null;
}

/**
 * Generic, accessible expiry / SLA / renewal progress tracker strip.
 *
 * Evaluates items deterministically via `evaluateExpiryItem` (mirroring `go-app-kit/expirywatch`),
 * renders WCAG 2.2 AA `RagBadge` urgency pills alongside accessible `role="progressbar"` meters,
 * and supports full i18n label overrides without hardcoding any locale inside the library.
 */
export const ExpiryAlertStrip = React.forwardRef<HTMLElement, ExpiryAlertStripProps>(
  function ExpiryAlertStrip(
    {
      items,
      now,
      warnDays = 30,
      criticalDays = 7,
      sortByUrgency = true,
      maxVisible,
      title,
      emptyText = "All tracked items are up to date.",
      compact = false,
      labels,
      onItemClick,
      className,
      ...props
    },
    ref
  ) {
    const validNow = React.useMemo(() => parseValidNow(now), [now]);
    const [hydratedNow, setHydratedNow] = React.useState<Date | null>(null);

    React.useEffect(() => {
      if (validNow === null) {
        setHydratedNow(new Date());
      }
    }, [validNow]);

    const effectiveNow = validNow ?? hydratedNow;

    const entries = React.useMemo(() => {
      const evaluatedList: EvaluatedEntry[] = items.map((source) => ({
        source,
        evaluated:
          effectiveNow === null
            ? createPendingPlaceholder(source)
            : evaluateExpiryItem(source, { now: effectiveNow, warnDays, criticalDays }),
      }));
      return sortByUrgency ? sortEntries(evaluatedList) : evaluatedList;
    }, [items, effectiveNow, warnDays, criticalDays, sortByUrgency]);

    const limit = resolveVisibleLimit(maxVisible, entries.length);
    const visibleEntries = entries.slice(0, limit);
    const hiddenCount = Math.max(0, entries.length - visibleEntries.length);
    const urgentSummary = formatUrgentSummary(entries);

    return (
      <section
        ref={ref}
        data-slot="expiry-alert-strip"
        data-compact={compact ? "true" : "false"}
        aria-label={labels?.regionLabel ?? "Expiry and SLA tracker"}
        className={cn(
          "w-full rounded-xl border border-border bg-card text-card-foreground",
          compact ? "p-3" : "p-4",
          className
        )}
        {...props}
      >
        {urgentSummary ? (
          <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {urgentSummary}
          </p>
        ) : null}

        {title ? (
          <div className={cn("flex items-center justify-between gap-2", compact ? "mb-2" : "mb-3")}>
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            {entries.length > 0 ? (
              <span className="text-xs font-medium tabular-nums text-muted-foreground">
                {entries.length}
              </span>
            ) : null}
          </div>
        ) : null}

        {visibleEntries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <ul className={cn("flex flex-col", compact ? "gap-1.5" : "gap-2")}>
            {visibleEntries.map((entry) => (
              <ExpiryAlertRow
                key={entry.evaluated.id}
                entry={entry}
                compact={compact}
                labels={labels}
                onItemClick={onItemClick}
              />
            ))}
          </ul>
        )}

        {hiddenCount > 0 ? (
          <p className="mt-2 text-right text-xs font-medium tabular-nums text-muted-foreground">
            {labels?.moreText ? labels.moreText(hiddenCount) : `+${hiddenCount} more`}
          </p>
        ) : null}
      </section>
    );
  }
);

ExpiryAlertStrip.displayName = "ExpiryAlertStrip";
