import { useSyncExternalStore } from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  createScopedHeaderStore,
  type ScopedHeaderEventTargetLike,
  type ScopedHeaderStorageEventLike,
  type VersionCacheStorageLike,
} from "../utils";

function createMemoryStorage(initial: Record<string, string> = {}): VersionCacheStorageLike & {
  map: Map<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    keys: () => Array.from(map.keys()),
  };
}

function createMockEventTarget(): {
  target: ScopedHeaderEventTargetLike;
  emit: (event: ScopedHeaderStorageEventLike) => void;
  listenerCount: () => number;
} {
  const listeners = new Set<(event: ScopedHeaderStorageEventLike) => void>();
  return {
    target: {
      addEventListener: (_type, listener) => {
        listeners.add(listener);
      },
      removeEventListener: (_type, listener) => {
        listeners.delete(listener);
      },
    },
    emit: (event) => {
      for (const listener of Array.from(listeners)) {
        listener(event);
      }
    },
    listenerCount: () => listeners.size,
  };
}

describe("createScopedHeaderStore", () => {
  it("manages active scoped ID in memory, emits ready-to-merge HTTP headers, and notifies subscribers", () => {
    const store = createScopedHeaderStore({ headerName: "X-Workspace-Id" });
    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    expect(store.get()).toBeNull();
    expect(store.getHeaders()).toEqual({});

    expect(store.set("ws_alpha_01")).toBe(true);
    expect(store.get()).toBe("ws_alpha_01");
    expect(store.getHeaders()).toEqual({ "X-Workspace-Id": "ws_alpha_01" });
    expect(listener).toHaveBeenCalledWith("ws_alpha_01", null);

    // Setting identical value does not notify again
    expect(store.set("ws_alpha_01")).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    // clear() removes active ID and returns empty headers
    store.clear();
    expect(store.get()).toBeNull();
    expect(store.getHeaders()).toEqual({});
    expect(listener).toHaveBeenLastCalledWith(null, "ws_alpha_01");

    // set(null) clears cleanly
    store.set("ws_beta_02");
    expect(store.set(null)).toBe(true);
    expect(store.get()).toBeNull();

    unsub();
    store.set("ws_gamma_03");
    expect(listener).toHaveBeenCalledTimes(4);
    store.dispose();
  });

  it("enforces non-bypassable CRLF/control-character header-injection protection and validates headerName", () => {
    expect(() => createScopedHeaderStore({ headerName: "Bad Header" })).toThrow(TypeError);
    expect(() => createScopedHeaderStore({ headerName: "X-Foo\r\nX-Bar" })).toThrow(TypeError);
    expect(() => createScopedHeaderStore({ headerName: "X-Foo:bar" })).toThrow(TypeError);
    expect(() => createScopedHeaderStore({ headerName: "__proto__" })).toThrow(TypeError);
    expect(() => createScopedHeaderStore({ headerName: "" })).toThrow(TypeError);

    const store = createScopedHeaderStore({
      headerName: "X-Tenant-Id",
      maxLength: 32,
    });
    expect(store.set("tenant-prod:42")).toBe(true);

    const maliciousValues = [
      "",
      "   ",
      "tenant_1\r\nX-Admin: true",
      "tenant_1\nX-Admin: true",
      "tenant_1\rX-Admin: true",
      "tenant_1\0null",
      "tenant_1\x1fctrl",
      "tenant_1\x7fdel",
      "tenant with spaces",
      "a".repeat(33),
    ];
    for (const bad of maliciousValues) {
      expect(store.isValid(bad)).toBe(false);
      expect(store.set(bad)).toBe(false);
    }
    // State remains uncorrupted after rejected inputs
    expect(store.get()).toBe("tenant-prod:42");
    expect(store.getHeaders()).toEqual({ "X-Tenant-Id": "tenant-prod:42" });

    // Even with a permissive custom predicate or stateful /g regex, control chars, non-ASCII ByteString
    // hazards, and leading/trailing whitespace remain blocked
    const customPredStore = createScopedHeaderStore({
      validateId: () => true,
    });
    expect(customPredStore.set("ok-value")).toBe(true);
    expect(customPredStore.set("bad\r\nheader")).toBe(false);
    expect(customPredStore.set("bad\tvalue")).toBe(false);
    expect(customPredStore.set("org_\u2028line_sep")).toBe(false);
    expect(customPredStore.set("org_\u{1f680}")).toBe(false);
    expect(customPredStore.set(" leading-space")).toBe(false);
    expect(customPredStore.set("trailing-space ")).toBe(false);
    expect(customPredStore.get()).toBe("ok-value");

    // dispose() blocks subsequent mutations and subscriptions cleanly
    const postDisposeListener = vi.fn();
    customPredStore.dispose();
    expect(customPredStore.set("after-dispose")).toBe(false);
    const unsubAfterDispose = customPredStore.subscribe(postDisposeListener);
    unsubAfterDispose();
    customPredStore.clear();
    expect(customPredStore.get()).toBe("ok-value");
    expect(postDisposeListener).not.toHaveBeenCalled();

    // Throwing addEventListener during cross-tab sync setup fails safely
    const throwingTarget: ScopedHeaderEventTargetLike = {
      addEventListener: () => {
        throw new Error("storage listener denied");
      },
      removeEventListener: () => undefined,
    };
    const resilient = createScopedHeaderStore({
      storage: createMemoryStorage(),
      eventTarget: throwingTarget,
    });
    expect(resilient.set("ws_safe")).toBe(true);
    resilient.dispose();

    const globalRegexStore = createScopedHeaderStore({
      validateId: /^org_[a-z0-9]+$/g,
    });
    expect(globalRegexStore.set("org_123")).toBe(true);
    expect(globalRegexStore.set("org_456")).toBe(true);
    expect(globalRegexStore.set("ws_999")).toBe(false);
  });

  it("persists to optional storage, syncs cross-tab storage events, fails closed on tampered storage, and cleans up on dispose", () => {
    const storage = createMemoryStorage({ "org.active": "org_initial" });
    const { target, emit, listenerCount } = createMockEventTarget();
    const changes: Array<[string | null, string | null]> = [];

    const store = createScopedHeaderStore({
      headerName: "X-Org-Id",
      storage,
      storageKey: "org.active",
      eventTarget: target,
    });
    store.subscribe((next, prev) => changes.push([next, prev]));

    expect(store.get()).toBe("org_initial");
    expect(listenerCount()).toBe(1);

    // Local set persists to storage
    expect(store.set("org_next")).toBe(true);
    expect(storage.getItem("org.active")).toBe("org_next");

    // Cross-tab update syncs in-memory state without writing back to storage
    const setItemSpy = vi.spyOn(storage, "setItem");
    emit({ key: "org.active", newValue: "org_from_tab_2", storageArea: storage });
    expect(store.get()).toBe("org_from_tab_2");
    expect(store.getHeaders()).toEqual({ "X-Org-Id": "org_from_tab_2" });
    expect(setItemSpy).not.toHaveBeenCalled();

    // Unrelated key or different storageArea is ignored
    emit({ key: "other.key", newValue: "org_ignored", storageArea: storage });
    emit({ key: "org.active", newValue: "org_other_area", storageArea: createMemoryStorage() });
    expect(store.get()).toBe("org_from_tab_2");

    // Tampered cross-tab value with CR/LF fails closed to null
    emit({ key: "org.active", newValue: "org_bad\r\nX-Evil: 1", storageArea: storage });
    expect(store.get()).toBeNull();
    expect(store.getHeaders()).toEqual({});

    // storage.clear() event (key === null) clears active ID
    store.set("org_restored");
    emit({ key: null, newValue: null, storageArea: storage });
    expect(store.get()).toBeNull();

    // Tampered initial value in storage is ignored on hydration
    const tamperedStorage = createMemoryStorage({ "org.active": "evil\r\nX-Injected: 1" });
    const safeStore = createScopedHeaderStore({
      storage: tamperedStorage,
      storageKey: "org.active",
      initialValue: "org_fallback",
      syncAcrossTabs: false,
    });
    expect(safeStore.get()).toBe("org_fallback");

    // dispose() removes cross-tab listener cleanly
    store.dispose();
    expect(listenerCount()).toBe(0);
    expect(changes.length).toBeGreaterThanOrEqual(4);
  });

  it("integrates with React useSyncExternalStore", () => {
    const store = createScopedHeaderStore({ headerName: "X-Workspace-Id" });
    const { result } = renderHook(() =>
      useSyncExternalStore(store.subscribe, store.get, () => null)
    );
    expect(result.current).toBeNull();

    act(() => {
      store.set("ws_react_1");
    });
    expect(result.current).toBe("ws_react_1");

    act(() => {
      store.clear();
    });
    expect(result.current).toBeNull();
    store.dispose();
  });
});
