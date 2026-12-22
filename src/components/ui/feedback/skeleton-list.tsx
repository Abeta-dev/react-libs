"use client";

import { cn } from "../../../lib/utils";
import { Skeleton } from "../feedback/skeleton";

export interface SkeletonListProps {
  count?: number | undefined;
  className?: string | undefined;
}

export function SkeletonList({ count = 5, className }: SkeletonListProps) {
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
