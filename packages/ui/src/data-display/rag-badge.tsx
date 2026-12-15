"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { normalizeRagTone, type RagTone, type RagToneOverrides } from "../lib/status-helpers";

export interface RagBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Raw status token normalized via `normalizeRagTone` into one of 5 WCAG 2.2 AA tones. */
  status?: string | null | undefined;
  /** Explicit RAG tone override (`"green" | "amber" | "red" | "info" | "neutral"`). Takes precedence over `status`. */
  tone?: RagTone | undefined;
  /** Optional custom status-to-tone mapping passed to `normalizeRagTone`. */
  overrides?: RagToneOverrides | undefined;
  /** Visible text or element rendered inside the pill. Defaults to a formatted `status` or tone label. */
  label?: React.ReactNode | undefined;
  /** Render a decorative leading tone dot (default: `true`). */
  showDot?: boolean | undefined;
  /** Pill padding scale (`"sm"` for dense tables, `"default"` for cards/headers). */
  size?: "sm" | "default" | undefined;
}

interface RagToneStyles {
  container: string;
  dot: string;
}

function getRagToneStyles(tone: RagTone): RagToneStyles {
  switch (tone) {
    case "green":
      return {
        container:
          "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100",
        dot: "bg-emerald-600 dark:bg-emerald-400",
      };
    case "amber":
      return {
        container:
          "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100",
        dot: "bg-amber-600 dark:bg-amber-400",
      };
    case "red":
      return {
        container:
          "border-red-200 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/50 dark:text-red-100",
        dot: "bg-red-600 dark:bg-red-400",
      };
    case "info":
      return {
        container:
          "border-blue-200 bg-blue-50 text-blue-950 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100",
        dot: "bg-blue-600 dark:bg-blue-400",
      };
    case "neutral":
    default:
      return {
        container: "border-border bg-muted text-foreground",
        dot: "bg-muted-foreground",
      };
  }
}

function formatDefaultRagLabel(status: string | null | undefined, tone: RagTone): string {
  const source = status?.trim() || tone;
  return source
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * WCAG 2.2 AA 5-tone (`green` | `amber` | `red` | `info` | `neutral`) RAG status pill.
 *
 * Deliberately omits `role="status"` so rendering many badges in static tables or grids
 * never floods assistive technology live regions.
 */
export const RagBadge = React.forwardRef<HTMLSpanElement, RagBadgeProps>(function RagBadge(
  {
    status,
    tone,
    overrides,
    label,
    showDot = true,
    size = "default",
    className,
    children,
    ...props
  },
  ref
) {
  const resolvedTone = tone ?? normalizeRagTone(status, overrides);
  const styles = getRagToneStyles(resolvedTone);
  const displayContent = children ?? label ?? formatDefaultRagLabel(status, resolvedTone);

  return (
    <span
      ref={ref}
      data-slot="rag-badge"
      data-tone={resolvedTone}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-medium leading-none",
        size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-xs",
        styles.container,
        className
      )}
      {...props}
    >
      {showDot ? (
        <span
          data-slot="rag-badge-dot"
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 shrink-0 rounded-full", styles.dot)}
        />
      ) : null}
      <span>{displayContent}</span>
    </span>
  );
});

RagBadge.displayName = "RagBadge";
