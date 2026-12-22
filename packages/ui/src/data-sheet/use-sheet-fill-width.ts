"use client";

import * as React from "react";

/** Column sizing descriptor passed to {@link computeFilledColumnWidths}. */
export interface FillWidthColumnInput {
  id: string;
  baseSize: number;
  minSize: number;
  maxSize?: number | undefined;
  /** Locked columns (selection checkbox, non-resizable, or user-resized) stay at `baseSize`. */
  locked: boolean;
}

const MAX_EXPLICIT_COLUMN_WIDTH = 1_000_000;

function resolveFiniteMax(col: FillWidthColumnInput, floorSize: number): number {
  if (
    col.maxSize !== undefined &&
    Number.isFinite(col.maxSize) &&
    col.maxSize < MAX_EXPLICIT_COLUMN_WIDTH
  ) {
    return Math.max(floorSize, Math.floor(col.maxSize));
  }
  return Number.POSITIVE_INFINITY;
}

function distributeWidthRemainder(
  widths: Map<string, number>,
  activeIds: readonly string[],
  maxById: ReadonlyMap<string, number>,
  remainder: number
): void {
  let left = remainder;
  while (left > 0) {
    let progressed = false;
    for (const id of activeIds) {
      if (left <= 0) break;
      const cur = widths.get(id) ?? 0;
      const cap = maxById.get(id) ?? Number.POSITIVE_INFINITY;
      if (cur < cap) {
        widths.set(id, cur + 1);
        left -= 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }
}

function runProportionalPass(
  widths: Map<string, number>,
  activeIds: readonly string[],
  baseById: ReadonlyMap<string, number>,
  maxById: ReadonlyMap<string, number>,
  remainingExtra: number
): { nextActive: string[]; allocated: number; cappedAny: boolean } {
  const activeBaseSum = activeIds.reduce((sum, id) => sum + Math.max(1, baseById.get(id) ?? 1), 0);
  const nextActive: string[] = [];
  let cappedAny = false;
  let allocated = 0;

  for (const id of activeIds) {
    const weight = Math.max(1, baseById.get(id) ?? 1);
    const cur = widths.get(id) ?? 0;
    const cap = maxById.get(id) ?? Number.POSITIVE_INFINITY;
    const share = Math.floor((remainingExtra * weight) / activeBaseSum);
    const desired = cur + share;
    if (desired >= cap) {
      allocated += cap - cur;
      widths.set(id, cap);
      cappedAny = true;
    } else {
      allocated += share;
      widths.set(id, desired);
      nextActive.push(id);
    }
  }

  return { nextActive, allocated, cappedAny };
}

function seedBaseColumnWidths(columns: ReadonlyArray<FillWidthColumnInput>): {
  widths: Map<string, number>;
  baseById: Map<string, number>;
  maxById: Map<string, number>;
  totalBase: number;
} {
  const widths = new Map<string, number>();
  const baseById = new Map<string, number>();
  const maxById = new Map<string, number>();
  let totalBase = 0;

  for (const col of columns) {
    const safeMin = Number.isFinite(col.minSize) && col.minSize > 0 ? Math.floor(col.minSize) : 0;
    const rawBase =
      Number.isFinite(col.baseSize) && col.baseSize > 0 ? Math.round(col.baseSize) : safeMin;
    const effectiveBase = Math.max(safeMin, rawBase);
    widths.set(col.id, effectiveBase);
    baseById.set(col.id, effectiveBase);
    maxById.set(col.id, resolveFiniteMax(col, effectiveBase));
    totalBase += effectiveBase;
  }

  return { widths, baseById, maxById, totalBase };
}

/**
 * Pure: proportionally expands unlocked columns so the table fills `containerWidth`
 * on wide viewports while preserving user manual resizes, fixed columns, and `minSize` / `maxSize`.
 */
export function computeFilledColumnWidths(
  columns: ReadonlyArray<FillWidthColumnInput>,
  containerWidth: number
): Map<string, number> {
  const { widths, baseById, maxById, totalBase } = seedBaseColumnWidths(columns);
  const targetTotal = Number.isFinite(containerWidth) ? Math.floor(containerWidth) : 0;
  if (targetTotal <= 0 || totalBase >= targetTotal) {
    return widths;
  }

  let activeIds = columns.filter((c) => !c.locked).map((c) => c.id);
  let remainingExtra = targetTotal - totalBase;

  while (remainingExtra > 0 && activeIds.length > 0) {
    const pass = runProportionalPass(widths, activeIds, baseById, maxById, remainingExtra);
    remainingExtra -= pass.allocated;
    activeIds = pass.nextActive;
    if (!pass.cappedAny) {
      distributeWidthRemainder(widths, activeIds, maxById, remainingExtra);
      break;
    }
  }

  return widths;
}

/**
 * SSR-safe `ResizeObserver` container width tracker for `DataSheet` `fillWidth`.
 * Always returns `0` during SSR and initial hydration, then syncs inside `useEffect`.
 */
export function useSheetContainerWidth(enabled: boolean): {
  containerRef: React.RefObject<HTMLDivElement | null>;
  containerWidth: number;
} {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = React.useState(0);

  React.useEffect(() => {
    if (!enabled) {
      setContainerWidth((prev) => (prev === 0 ? prev : 0));
      return;
    }
    const el = containerRef.current;
    if (!el) return;

    const commitWidth = (rawWidth: number) => {
      const next = Number.isFinite(rawWidth) && rawWidth > 0 ? Math.floor(rawWidth) : 0;
      setContainerWidth((prev) => (prev === next ? prev : next));
    };

    if (el.clientWidth > 0) {
      commitWidth(el.clientWidth);
    }

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries.at(0);
      if (!entry) return;
      const measured = entry.contentRect.width > 0 ? entry.contentRect.width : el.clientWidth;
      commitWidth(measured);
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, [enabled]);

  return { containerRef, containerWidth };
}
