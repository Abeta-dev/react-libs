import { useSyncExternalStore } from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  createApiVersionStore,
  type ApiVersionMismatchEvent,
} from "../utils";

describe("createApiVersionStore", () => {
  it("tracks X-App-Version and X-API-Version response headers in priority order", () => {
    const store = createApiVersionStore();
    expect(store.getVersion()).toBeNull();
    expect(store.hasMismatch()).toBe(false);

    // Falls back to X-API-Version when X-App-Version is absent
    expect(
      store.observeResponse({
        headers: new Headers({ "X-API-Version": "2026.12.1" }),
      })
    ).toBe(true);
    expect(store.getVersion()).toBe("2026.12.1");
    expect(store.hasMismatch()).toBe(false);

    // X-App-Version takes precedence when both headers are present
    expect(
      store.observeResponse({
        headers: new Headers({
          "X-App-Version": "2026.12.2",
          "X-API-Version": "2026.12.1",
        }),
      })
    ).toBe(true);
    expect(store.getVersion()).toBe("2026.12.2");
    expect(store.hasMismatch()).toBe(true);
  });

  it("notifies subscribers on change and mismatch, and ignores unchanged or malformed headers", () => {
    const onChange = vi.fn();
    const mismatches: ApiVersionMismatchEvent[] = [];
    const listener = vi.fn();
    const throwingListener = vi.fn(() => {
      throw new Error("subscriber failed");
    });

    const store = createApiVersionStore({
      expectedVersion: "v1.0.0",
      onChange,
      onMismatch: (event) => {
        mismatches.push(event);
      },
    });
    const unsubThrowing = store.subscribe(throwingListener);
    const unsub = store.subscribe(listener);

    // Rejects blank, control-char, and oversized headers
    expect(store.observeHeader(null)).toBe(false);
    expect(store.observeHeader(undefined)).toBe(false);
    expect(store.observeHeader("   ")).toBe(false);
    expect(store.observeHeader("v1.0.0\r\nX-Injected: 1")).toBe(false);
    expect(store.observeHeader("v".repeat(200))).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    // Matching expected version updates without mismatch
    expect(store.observeHeader("  v1.0.0  ")).toBe(true);
    expect(store.getVersion()).toBe("v1.0.0");
    expect(store.hasMismatch()).toBe(false);
    expect(mismatches).toHaveLength(0);
    expect(listener).toHaveBeenCalledWith("v1.0.0", null);
    expect(onChange).toHaveBeenCalledWith("v1.0.0", null);

    // Repeating same version does not fire duplicate notifications
    expect(store.observeHeader("v1.0.0")).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    // Different version triggers expected_mismatch
    expect(store.observeHeader("v1.1.0")).toBe(true);
    expect(store.hasMismatch()).toBe(true);
    expect(mismatches).toEqual([
      {
        observed: "v1.1.0",
        previous: "v1.0.0",
        expected: "v1.0.0",
        reason: "expected_mismatch",
      },
    ]);
    expect(store.getSnapshot()).toEqual({
      version: "v1.1.0",
      previousVersion: "v1.0.0",
      expectedVersion: "v1.0.0",
      mismatched: true,
      observedCount: 3,
    });

    // Reset clears tracked version and notifies remaining subscribers
    unsubThrowing();
    store.reset();
    expect(store.getVersion()).toBeNull();
    expect(store.hasMismatch()).toBe(false);
    expect(listener).toHaveBeenLastCalledWith(null, "v1.1.0");
    expect(throwingListener).toHaveBeenCalledTimes(2);

    // Unsubscribe is idempotent
    unsub();
    unsub();
    store.observeHeader("v1.2.0");
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("integrates directly with React useSyncExternalStore and handles custom headerNames and response errors", () => {
    const store = createApiVersionStore({
      initialVersion: "0.9.0",
      headerNames: ["X-Build-Rev"],
    });

    const { result } = renderHook(() =>
      useSyncExternalStore(store.subscribe, store.getVersion, () => null)
    );
    expect(result.current).toBe("0.9.0");

    act(() => {
      store.observeResponse({
        headers: new Headers({ "X-Build-Rev": "0.10.0" }),
      });
    });
    expect(result.current).toBe("0.10.0");

    // Null or throwing response fails safely
    expect(store.observeResponse(null)).toBe(false);
    expect(
      store.observeResponse({
        headers: {
          get: () => {
            throw new Error("headers unavailable");
          },
        },
      })
    ).toBe(false);

    act(() => {
      store.reset();
    });
    expect(result.current).toBe("0.9.0");
  });

  it("caches frozen getSnapshot references for direct React useSyncExternalStore usage", () => {
    const store = createApiVersionStore({
      initialVersion: "1.0.0",
      expectedVersion: "1.0.0",
    });

    const firstSnap = store.getSnapshot();
    expect(store.getSnapshot()).toBe(firstSnap);
    expect(Object.isFrozen(firstSnap)).toBe(true);

    const { result } = renderHook(() =>
      useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    );
    expect(result.current).toBe(firstSnap);
    expect(result.current.version).toBe("1.0.0");
    expect(result.current.mismatched).toBe(false);

    act(() => {
      store.observeHeader("1.1.0");
    });
    expect(result.current.version).toBe("1.1.0");
    expect(result.current.mismatched).toBe(true);
    expect(store.getSnapshot()).toBe(result.current);

    act(() => {
      store.reset();
    });
    expect(result.current.version).toBe("1.0.0");
    expect(result.current.mismatched).toBe(false);
  });
});
