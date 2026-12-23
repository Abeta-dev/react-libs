"use client";

import * as React from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

export type BaseUiDirection = "ltr" | "rtl";

/**
 * Conditionally wraps a Base UI subtree in `DirectionProvider` when an explicit
 * Radix-compatible `dir` prop is supplied. Isolated in its own module so overlays
 * without `dir` (`Dialog`, `Popover`, `Command`, `Calendar`) stay tree-shaken.
 */
export function wrapDirection(
  dir: BaseUiDirection | undefined,
  node: React.ReactElement
): React.ReactElement {
  return dir ? <DirectionProvider direction={dir}>{node}</DirectionProvider> : node;
}
