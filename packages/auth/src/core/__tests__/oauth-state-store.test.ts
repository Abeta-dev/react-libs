import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createOAuthStateStore,
  type OAuthStateStorage,
} from "../oauth-state-store";
import { createOAuthStateStore as createOAuthStateStoreFromCore } from "../index";
import { createOAuthStateStore as createOAuthStateStoreFromRoot } from "../../index";

function createMemoryStorage(): OAuthStateStorage & { data: Map<string, string> } {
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

describe("createOAuthStateStore", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it("exports createOAuthStateStore consistently from core and package root barrels", () => {
    expect(createOAuthStateStoreFromCore).toBe(createOAuthStateStore);
    expect(createOAuthStateStoreFromRoot).toBe(createOAuthStateStore);
  });

  it("saves, consumes once with typed payload, and immediately rejects replay", () => {
    const now = 1_700_000_000_000;
    const store = createOAuthStateStore<{ provider: string; returnTo: string }>({
      now: () => now,
    });

    store.save("csrf-token-alpha", { provider: "google", returnTo: "/settings" });

    const first = store.consume("csrf-token-alpha");
    expect(first).toEqual({
      valid: true,
      payload: { provider: "google", returnTo: "/settings" },
    });

    const replay = store.consume("csrf-token-alpha");
    expect(replay).toEqual({ valid: false, reason: "missing" });
  });

  it("supports saving state without payload and persists across fresh store instances via sessionStorage", () => {
    const now = 1_700_000_000_000;
    const writer = createOAuthStateStore<{ mode: string }>({ now: () => now });
    writer.save("redirect-state-1", { mode: "connect" });
    writer.save("redirect-state-bare");

    // Simulate full-page OAuth callback redirect instantiating a new store reading sessionStorage
    const reader = createOAuthStateStore<{ mode: string }>({ now: () => now + 5_000 });
    expect(reader.consume("redirect-state-1")).toEqual({
      valid: true,
      payload: { mode: "connect" },
    });
    expect(reader.consume("redirect-state-bare")).toEqual({
      valid: true,
      payload: undefined,
    });
    expect(sessionStorage.getItem("abeta:oauth-state")).toBeNull();
  });

  it("expires records at the default 10-minute TTL and per-call TTL boundary and deletes expired records", () => {
    let now = 1_700_000_000_000;
    const store = createOAuthStateStore<{ step: string }>({ now: () => now });

    store.save("default-ttl-state", { step: "login" });
    store.save("short-ttl-state", { step: "link" }, 30_000);

    // Just before 30s boundary -> valid
    now += 29_999;
    expect(store.consume("short-ttl-state")).toEqual({
      valid: true,
      payload: { step: "link" },
    });

    // Save another short-TTL state and hit exact boundary -> expired + deleted
    store.save("exact-boundary-state", { step: "boundary" }, 1_000);
    now += 1_000;
    expect(store.consume("exact-boundary-state")).toEqual({
      valid: false,
      reason: "expired",
    });
    expect(store.consume("exact-boundary-state")).toEqual({
      valid: false,
      reason: "missing",
    });

    // Advance past default 10-minute TTL (600_000 ms) from initial save
    now = 1_700_000_000_000 + 600_000;
    expect(store.consume("default-ttl-state")).toEqual({
      valid: false,
      reason: "expired",
    });
    expect(store.consume("default-ttl-state")).toEqual({
      valid: false,
      reason: "missing",
    });
  });

  it("prunes expired entries on save and caps retained active entries to maxEntries", () => {
    let now = 1_700_000_000_000;
    const storage = createMemoryStorage();
    const store = createOAuthStateStore<{ index: number }>({
      storage,
      storageKey: "custom:oauth",
      maxEntries: 3,
      defaultTtlMs: 60_000,
      now: () => now,
    });

    store.save("expired-a", { index: 0 }, 5_000);
    store.save("active-1", { index: 1 });
    store.save("active-2", { index: 2 });

    now += 10_000;
    // Saving active-3 prunes expired-a first, so active-1 & active-2 are preserved
    store.save("active-3", { index: 3 });
    expect(store.consume("expired-a")).toEqual({ valid: false, reason: "missing" });

    // Re-insert active-4 and active-5 to overflow maxEntries (3) -> oldest active-1 evicted
    store.save("active-4", { index: 4 });
    expect(store.consume("active-1")).toEqual({ valid: false, reason: "missing" });
    expect(store.consume("active-2")).toEqual({ valid: true, payload: { index: 2 } });
    expect(store.consume("active-3")).toEqual({ valid: true, payload: { index: 3 } });
    expect(store.consume("active-4")).toEqual({ valid: true, payload: { index: 4 } });
  });

  it("overwrites duplicate state keys cleanly and clears both storage and memory", () => {
    const storage = createMemoryStorage();
    const store = createOAuthStateStore<{ attempt: number }>({ storage, now: () => 1_000 });

    store.save("dup-state", { attempt: 1 });
    store.save("dup-state", { attempt: 2 });
    expect(store.consume("dup-state")).toEqual({ valid: true, payload: { attempt: 2 } });

    store.save("clear-me", { attempt: 3 });
    store.clear();
    expect(storage.data.size).toBe(0);
    expect(store.consume("clear-me")).toEqual({ valid: false, reason: "missing" });
  });

  it("handles malformed JSON, invalid envelopes, and corrupted entry metadata safely", () => {
    const storage = createMemoryStorage();
    const store = createOAuthStateStore({ storage, storageKey: "test:oauth", now: () => 5_000 });

    storage.setItem("test:oauth", "{broken-json");
    expect(store.consume("any-state")).toEqual({ valid: false, reason: "malformed" });
    expect(storage.getItem("test:oauth")).toBeNull();
    expect(store.consume("any-state")).toEqual({ valid: false, reason: "missing" });

    storage.setItem("test:oauth", JSON.stringify(["not-an-object"]));
    expect(store.consume("any-state")).toEqual({ valid: false, reason: "malformed" });

    storage.setItem("test:oauth", JSON.stringify({ v: 99, entries: [] }));
    expect(store.consume("test:oauth")).not.toBeNull();
    expect(store.consume("any-state")).toEqual({ valid: false, reason: "missing" });

    // Corrupted individual entry alongside a valid entry
    storage.setItem(
      "test:oauth",
      JSON.stringify({
        v: 1,
        entries: [
          "skip-primitive",
          { state: "bad-exp", expiresAt: "invalid" },
          { state: "good-entry", createdAt: 1_000, expiresAt: 20_000, payload: { ok: true } },
        ],
      })
    );
    expect(store.consume("bad-exp")).toEqual({ valid: false, reason: "malformed" });
    expect(store.consume("good-entry")).toEqual({ valid: true, payload: { ok: true } });
  });

  it("falls back seamlessly to in-memory storage when storage is null or throws SecurityError / QuotaExceededError", () => {
    let now = 10_000;
    const memoryOnlyStore = createOAuthStateStore<{ origin: string }>({
      storage: null,
      now: () => now,
    });
    memoryOnlyStore.save("mem-state", { origin: "ssr" }, 5_000);
    expect(memoryOnlyStore.consume("mem-state")).toEqual({
      valid: true,
      payload: { origin: "ssr" },
    });
    expect(memoryOnlyStore.consume("mem-state")).toEqual({ valid: false, reason: "missing" });

    // Storage throws on every method (simulates Safari Private / sandboxed iframe)
    const throwingStorage: OAuthStateStorage = {
      getItem: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("QuotaExceeded", "QuotaExceededError");
      },
      removeItem: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
    };
    const fallbackStore = createOAuthStateStore<{ flow: string }>({
      storage: throwingStorage,
      now: () => now,
    });
    fallbackStore.save("safari-state", { flow: "oauth" }, 2_000);
    expect(fallbackStore.consume("safari-state")).toEqual({
      valid: true,
      payload: { flow: "oauth" },
    });
    expect(fallbackStore.consume("safari-state")).toEqual({ valid: false, reason: "missing" });

    // Read-only storage (getItem returns null, setItem throws)
    const readOnlyStorage: OAuthStateStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    const roStore = createOAuthStateStore<{ flow: string }>({
      storage: readOnlyStorage,
      now: () => now,
    });
    roStore.save("ro-state", { flow: "pkce" }, 1_000);
    now += 1_500;
    expect(roStore.consume("ro-state")).toEqual({ valid: false, reason: "expired" });
    expect(roStore.consume("ro-state")).toEqual({ valid: false, reason: "missing" });
  });

  it("blocks replay even when storage refuses to delete on consume", () => {
    const envelope = JSON.stringify({
      v: 1,
      entries: [{ state: "stuck-state", createdAt: 100, expiresAt: 10_000, payload: { ok: true } }],
    });
    const stuckStorage: OAuthStateStorage = {
      getItem: () => envelope,
      setItem: () => {
        throw new Error("Write blocked");
      },
      removeItem: () => {
        throw new Error("Delete blocked");
      },
    };

    const store = createOAuthStateStore<{ ok: boolean }>({ storage: stuckStorage, now: () => 500 });
    expect(store.consume("stuck-state")).toEqual({ valid: true, payload: { ok: true } });
    expect(store.consume("stuck-state")).toEqual({ valid: false, reason: "missing" });

    // clear() on stuck storage MUST NOT re-enable replay of previously consumed or cleared states
    store.clear();
    expect(store.consume("stuck-state")).toEqual({ valid: false, reason: "missing" });
  });

  it("issues CSPRNG states via crypto.getRandomValues, enforces memory precedence on QuotaExceeded overwrite, and rejects non-positive per-call TTL", () => {
    const now = 10_000;
    const store = createOAuthStateStore<{ step: number }>({
      defaultTtlMs: 30_000,
      now: () => now,
    });

    const issuedA = store.issue({ step: 1 });
    const issuedB = store.issue({ step: 2 });
    expect(issuedA).toMatch(/^[0-9a-f]{64}$/);
    expect(issuedB).toMatch(/^[0-9a-f]{64}$/);
    expect(issuedA).not.toBe(issuedB);
    expect(store.consume(issuedA)).toEqual({ valid: true, payload: { step: 1 } });
    expect(store.consume(issuedA)).toEqual({ valid: false, reason: "missing" });

    // Non-positive ttlMs falls back to defaultTtlMs instead of writing already-expired garbage
    store.save("non-positive-ttl", { step: 3 }, 0);
    store.save("negative-ttl", { step: 4 }, -5_000);
    expect(store.consume("non-positive-ttl")).toEqual({ valid: true, payload: { step: 3 } });
    expect(store.consume("negative-ttl")).toEqual({ valid: true, payload: { step: 4 } });

    // When overwriting an existing state and storage.setItem throws QuotaExceededError,
    // consume() must return the newer in-memory record and never replay the stale stored copy.
    let blockWrites = false;
    const backing = new Map<string, string>();
    const flakyStorage: OAuthStateStorage = {
      getItem: (key) => backing.get(key) ?? null,
      setItem: (key, value) => {
        if (blockWrites) throw new DOMException("QuotaExceeded", "QuotaExceededError");
        backing.set(key, value);
      },
      removeItem: (key) => {
        if (blockWrites) throw new DOMException("Blocked", "SecurityError");
        backing.delete(key);
      },
    };
    const flakyStore = createOAuthStateStore<{ ver: number }>({
      storage: flakyStorage,
      now: () => now,
    });
    flakyStore.save("shared-nonce", { ver: 1 });
    blockWrites = true;
    flakyStore.save("shared-nonce", { ver: 2 });
    expect(flakyStore.consume("shared-nonce")).toEqual({ valid: true, payload: { ver: 2 } });
    // Even though stale v1 remained in read-only storage, replay is blocked fail-closed
    expect(flakyStore.consume("shared-nonce")).toEqual({ valid: false, reason: "missing" });
  });

  it("handles missing sessionStorage getter throwing, invalid inputs, prototype keys, and bad clocks safely", () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("Sandboxed iframe blocked sessionStorage");
      },
    });
    try {
      const store = createOAuthStateStore({
        storageKey: "   ",
        defaultTtlMs: Number.NaN,
        maxEntries: 0,
        now: () => {
          throw new Error("clock broken");
        },
      });
      expect(() => store.save("")).toThrow(RangeError);
      expect(() => store.save("   ")).toThrow(RangeError);
      expect(store.consume("")).toEqual({ valid: false, reason: "missing" });

      store.save("__proto__", { safe: true });
      store.save("constructor", { safe: false });
      expect(store.consume("__proto__")).toEqual({ valid: true, payload: { safe: true } });
      expect(store.consume("constructor")).toEqual({ valid: true, payload: { safe: false } });
      expect(store.consume("toString")).toEqual({ valid: false, reason: "missing" });
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, "sessionStorage", originalDescriptor);
      }
    }
  });
});
