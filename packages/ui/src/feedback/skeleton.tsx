"use client";

import * as React from "react";
import { cn } from "../lib/utils";

/**
 * Skeleton — pulsing placeholder for loading states.
 *
 * Uses `bg-muted` by default. The pulse animation is handled
 * by Tailwind's `animate-pulse` which already uses CSS keyframes.
 */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse motion-reduce:animate-none rounded-md bg-muted/80",
        className
      )}
      {...props}
    />
  );
}

const MAX_SKELETON_LIST_COUNT = 200;

export interface SkeletonListProps extends React.HTMLAttributes<HTMLDivElement> {
  count?: number | undefined;
}

/**
 * SkeletonList — dark-mode-safe semantic placeholder list built with `Skeleton`
 * and design-system tokens (`bg-card`, `border-border`, `bg-muted`).
 */
function SkeletonList({
  count = 5,
  className,
  role = "status",
  "aria-busy": ariaBusy = true,
  "aria-label": ariaLabel = "Loading",
  ...props
}: SkeletonListProps) {
  const safeCount =
    Number.isFinite(count) && count > 0
      ? Math.min(Math.floor(count), MAX_SKELETON_LIST_COUNT)
      : 0;
  return (
    <div
      role={role}
      aria-busy={ariaBusy}
      aria-label={ariaLabel}
      className={cn(
        "space-y-4 w-full p-4 border border-border shadow-sm rounded-lg bg-card",
        className
      )}
      {...props}
    >
      <div className="flex items-center gap-4 mb-6">
        <Skeleton className="h-10 w-64 bg-muted" />
        <Skeleton className="h-10 w-32 bg-muted" />
        <Skeleton className="h-10 w-32 bg-muted" />
      </div>

      <div className="space-y-3">
        {Array.from({ length: safeCount }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-4 border-b border-border/60 pb-3 last:border-b-0"
          >
            <Skeleton className="h-12 w-full bg-muted/60" />
          </div>
        ))}
      </div>
    </div>
  );
}

export { Skeleton, SkeletonList };
