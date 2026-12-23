import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSessionHint,
  type SessionHintChangeMeta,
  type SessionHintStorage,
} from "../session-hint";
import { createSessionHint as createSessionHintFromCore } from "../index";
import { createSessionHint as createSessionHintFromRoot } from "../../index";

function createMemoryStorage(): SessionHintStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe("createSessionHint", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("exports createSessionHint consistently from core and package root barrels", () => {
    expect(createSessionHintFromCore).toBe(createSessionHint);
    expect(createSessionHintFromRoot).toBe(createSessionHint);
  });

  it("persists only a non-secret boolean marker under the default storageKey and removes it on clear", () => {
    const hint = createSessionHint();
    expect(hint.isLikelySignedIn()).toBe(false);
    expect(localStorage.getItem("abeta:session-hint")).toBeNull();

    hint.markSignedIn();
    expect(hint.isLikelySignedIn()).toBe(true);
    expect(localStorage.getItem("abeta:session-hint")).toBe("1");

    hint.clear();
    expect(hint.isLikelySignedIn()).toBe(false);
    expect(localStorage.getItem("abeta:session-hint")).toBeNull();
  });

  it("reads pre-existing persisted state on creation and supports custom storage keys", () => {
    localStorage.setItem("custom:auth-hint", "1");
    const signedInHint = createSessionHint({ storageKey: "custom:auth-hint" });
    expect(signedInHint.isLikelySignedIn()).toBe(true);

    localStorage.setItem("custom:bogus-hint", "true");
    const bogusHint = createSessionHint({ storageKey: "custom:bogus-hint" });
    expect(bogusHint.isLikelySignedIn()).toBe(false);
  });

  it("notifies subscribers only on actual state transitions and isolates throwing listeners", () => {
    const storage = createMemoryStorage();
    const hint = createSessionHint({ storage, storageKey: "app:hint" });
    const receivedA: boolean[] = [];
    const receivedB: boolean[] = [];

    const unsubThrowing = hint.subscribe(() => {
      throw new Error("subscriber failure");
    });
    const unsubA = hint.subscribe((signedIn) => {
      receivedA.push(signedIn);
    });
    const unsubB = hint.subscribe((signedIn) => {
      receivedB.push(signedIn);
    });

    // Calling clear while already false does not notify
    hint.clear();
    expect(receivedA).toEqual([]);

    // First markSignedIn notifies; redundant markSignedIn does not
    hint.markSignedIn();
    hint.markSignedIn();
    expect(receivedA).toEqual([true]);
    expect(receivedB).toEqual([true]);

    unsubA();
    unsubA(); // idempotent unsubscribe
    hint.clear();
    expect(receivedA).toEqual([true]);
    expect(receivedB).toEqual([true, false]);

    unsubThrowing();
    unsubB();
  });

  it("syncs cross-tab window storage events lazily and detaches listener when all subscribers leave", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const hint = createSessionHint();
    // No window storage listener attached until first subscriber registers
    expect(addSpy).not.toHaveBeenCalledWith("storage", expect.any(Function));

    const events: boolean[] = [];
    const unsub1 = hint.subscribe((val) => events.push(val));
    const unsub2 = hint.subscribe(() => {});
    expect(addSpy).toHaveBeenCalledTimes(1);

    const dispatchStorage = (
      key: string | null,
      newValue: string | null,
      storageArea?: Storage | null
    ) => {
      const event = new StorageEvent("storage", { key, newValue });
      if (storageArea !== undefined) {
        Object.defineProperty(event, "storageArea", { configurable: true, value: storageArea });
      }
      window.dispatchEvent(event);
    };

    // Unrelated key is ignored
    dispatchStorage("other:key", "1");
    expect(events).toEqual([]);

    // Different storageArea (sessionStorage) is ignored
    dispatchStorage("abeta:session-hint", "1", sessionStorage);
    expect(events).toEqual([]);

    // Another tab signs in
    localStorage.setItem("abeta:session-hint", "1");
    dispatchStorage("abeta:session-hint", "1", localStorage);
    expect(events).toEqual([true]);
    expect(hint.isLikelySignedIn()).toBe(true);

    // Duplicate event for same value does not re-notify
    dispatchStorage("abeta:session-hint", "1", localStorage);
    expect(events).toEqual([true]);

    // Another tab clears the hint
    localStorage.removeItem("abeta:session-hint");
    dispatchStorage("abeta:session-hint", null, localStorage);
    expect(events).toEqual([true, false]);

    // Sign back in, then another tab calls localStorage.clear() (key === null)
    hint.markSignedIn();
    localStorage.clear();
    dispatchStorage(null, null);
    expect(events).toEqual([true, false, true, false]);

    // Detaches listener only when last subscriber unsubscribes
    unsub1();
    expect(removeSpy).not.toHaveBeenCalledWith("storage", expect.any(Function));
    unsub2();
    expect(removeSpy).toHaveBeenCalledWith("storage", expect.any(Function));
  });

  it("handles SSR / unavailable storage and throwing Web Storage gracefully with in-memory fallback", () => {
    // Explicit null storage (SSR / memory-only)
    const ssrHint = createSessionHint({ storage: null });
    const ssrEvents: boolean[] = [];
    const unsubSsr = ssrHint.subscribe((v) => ssrEvents.push(v));
    expect(ssrHint.isLikelySignedIn()).toBe(false);
    ssrHint.markSignedIn();
    expect(ssrHint.isLikelySignedIn()).toBe(true);
    ssrHint.clear();
    expect(ssrHint.isLikelySignedIn()).toBe(false);
    expect(ssrEvents).toEqual([true, false]);
    unsubSsr();

    // Read-only storage (getItem returns null, setItem/removeItem throw QuotaExceededError)
    const readOnlyStorage: SessionHintStorage = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("QuotaExceeded", "QuotaExceededError");
      },
      removeItem: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
    };
    const roHint = createSessionHint({ storage: readOnlyStorage });
    expect(roHint.isLikelySignedIn()).toBe(false);
    roHint.markSignedIn();
    expect(roHint.isLikelySignedIn()).toBe(true);
    roHint.clear();
    expect(roHint.isLikelySignedIn()).toBe(false);

    // Fully throwing storage (getItem, setItem, removeItem all throw)
    const fullyBrokenStorage: SessionHintStorage = {
      getItem: () => {
        throw new Error("Read denied");
      },
      setItem: () => {
        throw new Error("Write denied");
      },
      removeItem: () => {
        throw new Error("Delete denied");
      },
    };
    const brokenHint = createSessionHint({ storage: fullyBrokenStorage });
    expect(brokenHint.isLikelySignedIn()).toBe(false);
    brokenHint.markSignedIn();
    expect(brokenHint.isLikelySignedIn()).toBe(true);

    // localStorage getter throwing SecurityError (sandboxed iframe)
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("localStorage access denied");
      },
    });
    try {
      const blockedHint = createSessionHint({ storageKey: "   ", syncAcrossTabs: false });
      expect(blockedHint.isLikelySignedIn()).toBe(false);
      blockedHint.markSignedIn();
      expect(blockedHint.isLikelySignedIn()).toBe(true);
      blockedHint.clear();
      expect(blockedHint.isLikelySignedIn()).toBe(false);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, "localStorage", originalDescriptor);
      }
    }
  });

  it("syncs pre-subscribe cross-tab writes, tolerates undefined storageArea, and isolates throwing addEventListener", () => {
    const hint = createSessionHint();
    // Another tab signs in before any subscriber registers
    localStorage.setItem("abeta:session-hint", "1");
    const observed: boolean[] = [];
    const unsub = hint.subscribe((signedIn) => observed.push(signedIn));

    // Another tab clears with storageArea undefined (synthetic event) -> must still notify false!
    localStorage.removeItem("abeta:session-hint");
    const synthetic = new StorageEvent("storage", { key: "abeta:session-hint", newValue: null });
    Object.defineProperty(synthetic, "storageArea", { configurable: true, value: undefined });
    window.dispatchEvent(synthetic);
    expect(observed).toEqual([false]);
    unsub();

    // Throwing window.addEventListener does not crash subscribe()
    const addSpy = vi.spyOn(window, "addEventListener").mockImplementation(() => {
      throw new Error("listener blocked");
    });
    const resilientHint = createSessionHint();
    const unsubResilient = resilientHint.subscribe(() => undefined);
    expect(() => {
      resilientHint.markSignedIn();
      unsubResilient();
    }).not.toThrow();
    addSpy.mockRestore();
  });

  it("passes { source: 'local' | 'storage' } metadata and suppresses same-tab callbacks when { crossTabOnly: true }", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const hint = createSessionHint();
    const allEvents: Array<{ signedIn: boolean; source: SessionHintChangeMeta["source"] }> = [];
    const crossTabEvents: Array<{ signedIn: boolean; source: SessionHintChangeMeta["source"] }> = [];

    // Register crossTabOnly subscriber first to verify storage sync still attaches lazily
    const unsubCrossTab = hint.subscribe(
      (signedIn, meta) => {
        crossTabEvents.push({ signedIn, source: meta.source });
      },
      { crossTabOnly: true }
    );
    expect(addSpy).toHaveBeenCalledWith("storage", expect.any(Function));

    const unsubAll = hint.subscribe((signedIn, meta) => {
      allEvents.push({ signedIn, source: meta.source });
    });

    // Same-tab markSignedIn / clear notify default subscriber with source: "local",
    // and NEVER invoke crossTabOnly subscriber (prevents same-tab double-logout re-entrancy)
    hint.markSignedIn();
    hint.clear();
    expect(allEvents).toEqual([
      { signedIn: true, source: "local" },
      { signedIn: false, source: "local" },
    ]);
    expect(crossTabEvents).toEqual([]);

    // Cross-tab storage event notifies BOTH subscribers with source: "storage"
    localStorage.setItem("abeta:session-hint", "1");
    const loginEvent = new StorageEvent("storage", { key: "abeta:session-hint", newValue: "1" });
    Object.defineProperty(loginEvent, "storageArea", { configurable: true, value: localStorage });
    window.dispatchEvent(loginEvent);

    localStorage.removeItem("abeta:session-hint");
    const logoutEvent = new StorageEvent("storage", { key: "abeta:session-hint", newValue: null });
    Object.defineProperty(logoutEvent, "storageArea", { configurable: true, value: localStorage });
    window.dispatchEvent(logoutEvent);

    expect(crossTabEvents).toEqual([
      { signedIn: true, source: "storage" },
      { signedIn: false, source: "storage" },
    ]);
    expect(allEvents).toEqual([
      { signedIn: true, source: "local" },
      { signedIn: false, source: "local" },
      { signedIn: true, source: "storage" },
      { signedIn: false, source: "storage" },
    ]);

    unsubAll();
    expect(removeSpy).not.toHaveBeenCalledWith("storage", expect.any(Function));
    unsubCrossTab();
    expect(removeSpy).toHaveBeenCalledWith("storage", expect.any(Function));
  });

  it("still notifies crossTabOnly subscribers when isLikelySignedIn() reads storage before the cross-tab storage event fires", () => {
    const hint = createSessionHint();
    hint.markSignedIn();
    expect(hint.isLikelySignedIn()).toBe(true);

    const crossTabEvents: Array<{ signedIn: boolean; source: SessionHintChangeMeta["source"] }> = [];
    const unsub = hint.subscribe(
      (signedIn, meta) => {
        crossTabEvents.push({ signedIn, source: meta.source });
      },
      { crossTabOnly: true }
    );

    // Another tab logs out and mutates localStorage BEFORE this tab processes the storage macrotask
    localStorage.removeItem("abeta:session-hint");
    // A React render or auth guard reads isLikelySignedIn() synchronously in the meantime
    expect(hint.isLikelySignedIn()).toBe(false);

    // Now the browser dispatches the cross-tab storage event -> MUST NOT be swallowed!
    const logoutEvent = new StorageEvent("storage", { key: "abeta:session-hint", newValue: null });
    Object.defineProperty(logoutEvent, "storageArea", { configurable: true, value: localStorage });
    window.dispatchEvent(logoutEvent);

    expect(crossTabEvents).toEqual([{ signedIn: false, source: "storage" }]);

    // Duplicate storage event for the already-notified value still dedupes
    window.dispatchEvent(logoutEvent);
    expect(crossTabEvents).toEqual([{ signedIn: false, source: "storage" }]);
    unsub();
  });
});
