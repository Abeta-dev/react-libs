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

export interface SkeletonListProps {
  count?: number | undefined;
  className?: string | undefined;
}

/**
 * SkeletonList — dark-mode-safe semantic placeholder list built with `Skeleton`
 * and design-system tokens (`bg-card`, `border-border`, `bg-muted`).
 */
function SkeletonList({ count = 5, className }: SkeletonListProps) {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return (
    <div
      className={cn(
        "space-y-4 w-full p-4 border border-border shadow-sm rounded-lg bg-card",
        className
      )}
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
