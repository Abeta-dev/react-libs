"use client";

import * as React from "react";

/**
 * Resolves a process-wide React Context backed by a well-known `Symbol.for(...)` key on
 * `globalThis` so components imported from separate `@abeta.dev/ui/<leaf>` micro-bundles
 * and the `@abeta.dev/ui` root barrel always share the exact same Context identity.
 */
export function getSharedContext<T>(key: symbol, defaultValue: T): React.Context<T> {
  let ctx = Reflect.get(globalThis, key) as React.Context<T> | undefined;
  if (!ctx) {
    ctx = React.createContext<T>(defaultValue);
    Reflect.set(globalThis, key, ctx);
  }
  return ctx;
}
