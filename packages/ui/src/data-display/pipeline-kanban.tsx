"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { cn } from "../lib/utils";

export interface KanbanCardItem {
  id: string;
  title: string;
  subtitle?: string | undefined;
  tag?: string | undefined;
  score?: number | undefined;
  /** Optional custom score/metric badge label (e.g., "94%", "$50k", "Priority High"). Overrides score display. */
  scoreLabel?: string | undefined;
  avatarUrl?: string | undefined;
  /** Optional arbitrary metadata attached to the card item. */
  metadata?: Record<string, unknown> | undefined;
}

export interface KanbanColumn {
  id: string;
  title: string;
  /**
   * Explicit count for the column badge (useful for paginated/virtualized stage items).
   * If omitted, defaults to `items.length`.
   */
  count?: number | undefined;
  items: KanbanCardItem[];
  tone?: "default" | "indigo" | "emerald" | "amber" | "rose" | "purple" | undefined;
  /** Optional empty state label when the column has 0 items. Defaults to "No items". */
  emptyMessage?: string | undefined;
}

export interface PipelineKanbanProps extends React.HTMLAttributes<HTMLDivElement> {
  columns: KanbanColumn[];
  /** Makes each card a keyboard-operable button. Without it, cards are plain content. */
  onCardClick?: ((item: KanbanCardItem, columnId: string) => void) | undefined;
  /** Shows an "Add item" button in each column header. */
  onAddCard?: ((columnId: string) => void) | undefined;
  /** Global empty state message for columns with 0 items. Defaults to "No items". */
  emptyMessage?: string | undefined;
}

/**
 * Column accent colours. Each tone maps to a theme token (success, warning,
 * destructive, info) so it follows light/dark mode and keeps AA contrast;
 * purple has no semantic token and keeps its Tailwind hue.
 */
function getHeaderTone(tone: KanbanColumn["tone"]): string {
  switch (tone) {
    case "emerald":
      return "border-success text-success";
    case "amber":
      return "border-warning text-warning";
    case "rose":
      return "border-destructive text-destructive";
    case "purple":
      return "border-purple-500 text-purple-700 dark:text-purple-300";
    case "indigo":
      return "border-info text-info";
    default:
      return "border-border text-foreground";
  }
}

// Focus ring that stays visible in Windows High Contrast / forced-colors mode:
// the transparent outline is repainted with the system colour there.
const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring";

function KanbanCard({
  item,
  columnId,
  onCardClick,
}: {
  item: KanbanCardItem;
  columnId: string;
  onCardClick?: ((item: KanbanCardItem, columnId: string) => void) | undefined;
}) {
  const metricBadge = item.scoreLabel ?? (item.score !== undefined ? `${item.score}%` : null);

  return (
    <div
      // Cards are interactive only when a click handler is given;
      // otherwise they are plain content and stay out of the tab order.
      {...(onCardClick
        ? {
            role: "button",
            tabIndex: 0,
            onClick: () => onCardClick(item, columnId),
            onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onCardClick(item, columnId);
              }
            },
          }
        : {})}
      className={cn(
        "rounded-lg border border-border bg-card p-3 text-card-foreground shadow-2xs",
        onCardClick && cn("cursor-pointer transition-all hover:border-primary hover:shadow-xs", FOCUS_RING)
      )}
    >
      <div className="flex items-start justify-between gap-2">
        {/* Not a heading: a role="button" card's children are presentational. */}
        <p className="text-xs font-bold line-clamp-1">{item.title}</p>
        {metricBadge ? (
          <span className="rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-extrabold text-success">
            {metricBadge}
          </span>
        ) : null}
      </div>

      {item.subtitle ? (
        <p className="mt-1 text-[11px] text-muted-foreground line-clamp-1">{item.subtitle}</p>
      ) : null}

      {item.tag ? (
        <div className="mt-2 flex items-center justify-between">
          <span className="rounded bg-secondary px-1.5 py-0.5 text-[9px] font-medium text-secondary-foreground">
            {item.tag}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function PipelineKanban({
  columns = [],
  onCardClick,
  onAddCard,
  emptyMessage = "No items",
  className,
  ...props
}: PipelineKanbanProps) {
  return (
    <div
      className={cn("flex gap-4 overflow-x-auto pb-4 custom-scrollbar", className)}
      {...props}
    >
      {columns.map((col) => {
        const displayCount = col.count !== undefined ? col.count : col.items.length;
        const colEmptyMessage = col.emptyMessage ?? emptyMessage;

        return (
          <div
            key={col.id}
            className="flex flex-col min-w-[280px] max-w-[320px] shrink-0 rounded-xl border border-border bg-muted/40 p-3"
          >
            {/* Column Header */}
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-border">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "border-l-[3px] pl-2 font-bold text-xs uppercase tracking-wider",
                    getHeaderTone(col.tone)
                  )}
                >
                  {col.title}
                </span>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-secondary-foreground">
                  {displayCount}
                </span>
              </div>
              {onAddCard && (
                <button
                  type="button"
                  onClick={() => onAddCard(col.id)}
                  className={cn(
                    // 44x44 touch target on small screens, 32x32 from sm up (WCAG 2.5.8 needs 24x24).
                    "inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground",
                    FOCUS_RING
                  )}
                  aria-label={`Add item to ${col.title}`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Cards Stack */}
            <div className="space-y-2.5 flex-1 min-h-32">
              {col.items.map((item) => (
                <KanbanCard key={item.id} item={item} columnId={col.id} onCardClick={onCardClick} />
              ))}

              {col.items.length === 0 && (
                <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-border text-center text-xs text-muted-foreground">
                  {colEmptyMessage}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
