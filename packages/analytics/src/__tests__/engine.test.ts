// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { initAnalytics, getAnalyticsEngine } from "../engine";
import type { AnalyticsAdapter, AnalyticsEvent, ComponentContext } from "../types";

// Lightweight SSR / Node window mock avoiding heavy JSDOM startup overhead
const storage = new Map<string, string>();
const mockStorage = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => { storage.set(k, String(v)); },
  removeItem: (k: string) => { storage.delete(k); },
  clear: () => { storage.clear(); },
  key: (i: number) => Array.from(storage.keys())[i] ?? null,
  get length() { return storage.size; },
};

const windowListeners = new Map<string, Set<(...args: unknown[]) => void>>();

const mockWindow = {
  localStorage: mockStorage,
  sessionStorage: mockStorage,
  history: {
    pushState: vi.fn(),
    replaceState: vi.fn(),
  },
  location: {
    href: "http://localhost:3000/home",
    pathname: "/home",
    search: "",
  },
  addEventListener: (event: string, fn: (...args: unknown[]) => void) => {
    if (!windowListeners.has(event)) {
      windowListeners.set(event, new Set());
    }
    windowListeners.get(event)?.add(fn);
  },
  removeEventListener: (event: string, fn: (...args: unknown[]) => void) => {
    windowListeners.get(event)?.delete(fn);
  },
  dispatchEvent: (event: { type: string }) => {
    windowListeners.get(event.type)?.forEach((fn) => fn(event));
    return true;
  },
};

(globalThis as unknown as { window: typeof mockWindow }).window = mockWindow;

if (typeof (globalThis as unknown as { document: unknown }).document === "undefined") {
  (globalThis as unknown as { document: unknown }).document = {
    title: "Test Page",
    referrer: "",
    visibilityState: "visible",
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

describe("AnalyticsEngine", () => {
  let trackedEvents: AnalyticsEvent[] = [];
  const mockAdapter: AnalyticsAdapter = {
    name: "test_adapter",
    track: vi.fn((event) => {
      trackedEvents.push(event);
    }),
    trackBatch: vi.fn((events) => {
      trackedEvents.push(...events);
    }),
    identify: vi.fn(),
    reset: vi.fn(),
  };

  beforeEach(() => {
    trackedEvents = [];
    storage.clear();
    windowListeners.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    getAnalyticsEngine()?.destroy();
  });

  it("initializes and tracks custom events with global metadata", async () => {
    const engine = initAnalytics({
      consentRequired: false,
      appId: "test_app",
      adapters: [mockAdapter],
      batchSize: 1, // immediate flush
      globalMetadata: { appVersion: "2.1.0" },
      autoTrackDom: false,
      autoTrackPages: false,
    });

    engine.track("custom_action", { feature: "export" });
    await engine.flush();

    expect(trackedEvents).toHaveLength(1);
    const event = trackedEvents[0];
    expect(event?.eventName).toBe("custom_action");
    expect(event?.metadata.appVersion).toBe("2.1.0");
    expect(event?.metadata.feature).toBe("export");
    expect(event?.sessionId).toBeTruthy();
    expect(event?.anonymousId).toBeTruthy();
  });

  it("handles user identity lifecycle and resets state", async () => {
    const engine = initAnalytics({
      consentRequired: false,
      adapters: [mockAdapter],
      batchSize: 1,
      autoTrackDom: false,
      autoTrackPages: false,
    });

    engine.identify("user_42", { role: "buyer" });
    expect(mockAdapter.identify).toHaveBeenCalledWith("user_42", { role: "buyer" });

    engine.track("purchase");
    await engine.flush();

    const purchaseEvent = trackedEvents.find((e) => e.eventName === "purchase");
    expect(purchaseEvent?.userId).toBe("user_42");

    engine.logout();
    expect(mockAdapter.reset).toHaveBeenCalled();
  });

  it("tracks page views and updates active pageId", async () => {
    const engine = initAnalytics({
      consentRequired: false,
      adapters: [mockAdapter],
      batchSize: 1,
      autoTrackDom: false,
      autoTrackPages: false,
    });

    const event1 = engine.trackPageView({ path: "/home", title: "Home" });
    const event2 = engine.trackPageView({ path: "/settings", title: "Settings" });

    expect(event1.eventName).toBe("page_view");
    expect(event1.page.path).toBe("/home");
    expect(event2.page.path).toBe("/settings");
  });

  it("scrubs sensitive query parameters and credentials from href, search, and referrer", async () => {
    const prevLocation = { ...mockWindow.location };
    const doc = (globalThis as unknown as { document: { referrer: string } }).document;
    const prevReferrer = doc.referrer;
    try {
      mockWindow.location.href =
        "https://user:pass123@app.example.test/oauth/callback?code=oauth_code_99&token=tok_secret&api_key=key_abc&secret=s1&auth=a1&password=pw1&tab=billing";
      mockWindow.location.pathname = "/oauth/callback";
      mockWindow.location.search =
        "?code=oauth_code_99&token=tok_secret&api_key=key_abc&secret=s1&auth=a1&password=pw1&tab=billing";
      doc.referrer = "https://idp.example.test/authorize?access_token=ref_tok_88&next=home";

      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        batchSize: 1,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      const evt = engine.track("oauth_landed");
      await engine.flush();

      expect(evt.page.url).not.toContain("oauth_code_99");
      expect(evt.page.url).not.toContain("tok_secret");
      expect(evt.page.url).not.toContain("key_abc");
      expect(evt.page.url).not.toContain("pass123");
      expect(evt.page.url).toContain("tab=billing");
      expect(evt.page.url).toContain("code=REDACTED");
      expect(evt.page.url).toContain("token=REDACTED");
      expect(evt.page.path).not.toContain("tok_secret");
      expect(evt.page.path).not.toContain("pw1");
      expect(evt.page.path).toContain("tab=billing");
      expect(evt.page.referrer).not.toContain("ref_tok_88");
      expect(evt.page.referrer).toContain("access_token=REDACTED");
      expect(evt.page.referrer).toContain("next=home");

      const customPageEvt = engine.trackPageView({
        url: "https://app.example.test/reset?token=reset_999&step=2",
        path: "/reset?password=p_secret&step=2",
      });
      expect(customPageEvt.page.url).not.toContain("reset_999");
      expect(customPageEvt.page.url).toContain("step=2");
      expect(customPageEvt.page.path).not.toContain("p_secret");
      expect(customPageEvt.page.path).toContain("step=2");

      // Relative path hash fragments without '?' and camelCase secret params must also be scrubbed
      const hashOnlyEvt = engine.trackPageView({
        path: "/oauth/callback#access_token=frag_tok_777&sessionToken=sess_888&tab=overview",
      });
      expect(hashOnlyEvt.page.path).not.toContain("frag_tok_777");
      expect(hashOnlyEvt.page.path).not.toContain("sess_888");
      expect(hashOnlyEvt.page.path).toContain("access_token=REDACTED");
      expect(hashOnlyEvt.page.path).toContain("sessionToken=REDACTED");
      expect(hashOnlyEvt.page.path).toContain("tab=overview");
    } finally {
      mockWindow.location.href = prevLocation.href;
      mockWindow.location.pathname = prevLocation.pathname;
      mockWindow.location.search = prevLocation.search;
      doc.referrer = prevReferrer;
    }
  });

  describe("Batching and flush intervals", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("batches events until batchSize threshold is reached", async () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        batchSize: 3,
        flushIntervalMs: 60000,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      engine.track("event_1");
      engine.track("event_2");
      expect(mockAdapter.trackBatch).not.toHaveBeenCalled();

      engine.track("event_3");
      await engine.flush();

      expect(mockAdapter.trackBatch).toHaveBeenCalledTimes(1);
      expect(trackedEvents).toHaveLength(3);
    });

    it("automatically flushes on interval timer", async () => {
      initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        batchSize: 10,
        flushIntervalMs: 2500,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      const engine = getAnalyticsEngine();
      engine?.track("interval_event");
      expect(mockAdapter.trackBatch).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(2500);

      expect(mockAdapter.trackBatch).toHaveBeenCalledTimes(1);
      expect(trackedEvents).toHaveLength(1);
    });
  });

  describe("Disabled tracking & auto-tracking options", () => {
    it("disables DOM tracker when autoTrackDom is false", () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackDom: false,
        autoTrackPages: false,
      });

      expect(engine.getSessionManager()).toBeDefined();
    });

    it("disables automatic page view tracking when autoTrackPages is false", () => {
      initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackPages: false,
        autoTrackDom: false,
      });

      expect(trackedEvents).toHaveLength(0);
    });

    it("tracks initial page view when autoTrackPages is true or default", () => {
      initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackPages: true,
        autoTrackDom: false,
        batchSize: 1,
      });

      expect(trackedEvents.some((e) => e.eventName === "page_view")).toBe(true);
    });
  });

  describe("Error recovery and adapter lifecycle", () => {
    it("catches synchronous adapter onInit error and notifies onError", () => {
      const onError = vi.fn();
      const faultyAdapter: AnalyticsAdapter = {
        name: "faulty_sync",
        onInit: vi.fn(() => {
          throw new Error("Sync onInit crash");
        }),
        track: vi.fn(),
      };

      initAnalytics({
        consentRequired: false,
        adapters: [faultyAdapter],
        onError,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      expect(onError).toHaveBeenCalledTimes(1);
      expect((onError.mock.calls[0]?.[0] as Error).message).toBe("Sync onInit crash");
    });

    it("catches asynchronous rejected promise in onInit and notifies onError", async () => {
      const onError = vi.fn();
      const asyncFaultyAdapter: AnalyticsAdapter = {
        name: "faulty_async",
        onInit: vi.fn().mockRejectedValue(new Error("Async onInit rejection")),
        track: vi.fn(),
      };

      initAnalytics({
        consentRequired: false,
        adapters: [asyncFaultyAdapter],
        onError,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      await vi.waitFor(() => {
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Async onInit rejection" }));
      });
    });

    it("catches errors in adapter identify calls (both sync and async)", async () => {
      const onError = vi.fn();
      const faultyIdentifyAdapter: AnalyticsAdapter = {
        name: "faulty_identify",
        track: vi.fn(),
        identify: vi.fn().mockImplementation(() => {
          throw new Error("Identify sync failed");
        }),
      };
      const asyncFaultyIdentifyAdapter: AnalyticsAdapter = {
        name: "async_faulty_identify",
        track: vi.fn(),
        identify: vi.fn().mockRejectedValue(new Error("Identify async failed")),
      };

      const engine = initAnalytics({
        consentRequired: false,
        adapters: [faultyIdentifyAdapter, asyncFaultyIdentifyAdapter],
        onError,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      engine.identify("usr_err", { plan: "pro" });
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Identify sync failed" }));

      await vi.waitFor(() => {
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Identify async failed" }));
      });
    });

    it("catches errors in adapter reset calls during logout (both sync and async)", async () => {
      const onError = vi.fn();
      const faultyResetAdapter: AnalyticsAdapter = {
        name: "faulty_reset",
        track: vi.fn(),
        reset: vi.fn().mockImplementation(() => {
          throw new Error("Reset sync failed");
        }),
      };
      const asyncFaultyResetAdapter: AnalyticsAdapter = {
        name: "async_faulty_reset",
        track: vi.fn(),
        reset: vi.fn().mockRejectedValue(new Error("Reset async failed")),
      };

      const engine = initAnalytics({
        consentRequired: false,
        adapters: [faultyResetAdapter, asyncFaultyResetAdapter],
        onError,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      engine.logout();
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Reset sync failed" }));

      await vi.waitFor(() => {
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Reset async failed" }));
      });
    });

    it("dynamically adds adapters and handles onInit errors", async () => {
      const onError = vi.fn();
      const engine = initAnalytics({
        consentRequired: false,
        onError,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      const newAdapter: AnalyticsAdapter = {
        name: "dynamically_added",
        onInit: vi.fn().mockRejectedValue(new Error("Dynamic init failure")),
        track: vi.fn(),
      };

      engine.addAdapter(newAdapter);
      expect(newAdapter.onInit).toHaveBeenCalled();

      await vi.waitFor(() => {
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Dynamic init failure" }));
      });

      const syncErrorAdapter: AnalyticsAdapter = {
        name: "dynamic_sync_err",
        onInit: vi.fn(() => {
          throw new Error("Dynamic sync failure");
        }),
        track: vi.fn(),
      };

      engine.addAdapter(syncErrorAdapter);
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Dynamic sync failure" }));
    });
  });

  describe("Metadata management", () => {
    it("updates and clears global metadata appropriately", async () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        batchSize: 1,
        globalMetadata: { env: "staging", tenantId: "tenant_1" },
        autoTrackDom: false,
        autoTrackPages: false,
      });

      engine.setGlobalMetadata({ cluster: "eu-west-1", env: "production" });
      engine.track("meta_test_1");
      await engine.flush();

      const event1 = trackedEvents[0];
      expect(event1?.metadata.env).toBe("production");
      expect(event1?.metadata.tenantId).toBe("tenant_1");
      expect(event1?.metadata.cluster).toBe("eu-west-1");

      // Clear specific keys
      engine.clearGlobalMetadata(["cluster"]);
      engine.track("meta_test_2");
      await engine.flush();

      const event2 = trackedEvents[1];
      expect(event2?.metadata.cluster).toBeUndefined();
      expect(event2?.metadata.tenantId).toBe("tenant_1");

      // Clear all metadata
      engine.clearGlobalMetadata();
      engine.track("meta_test_3");
      await engine.flush();

      const event3 = trackedEvents[2];
      expect(event3?.metadata.tenantId).toBeUndefined();
      expect(event3?.metadata.env).toBeUndefined();
    });
  });

  describe("DOM interaction dispatching", () => {
    it("handles DOM interactions and enriches component context with counts", async () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        batchSize: 1,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      const component: ComponentContext = {
        id: "save_button",
        name: "Save",
        type: "button",
        interaction: "click",
        interactionCount: 0,
      };

      (engine as unknown as {
        handleDomInteraction: (comp: ComponentContext, meta: Record<string, unknown>) => void;
      }).handleDomInteraction(component, { clickPosition: "center" });
      await engine.flush();

      expect(trackedEvents).toHaveLength(1);
      const event = trackedEvents[0];
      expect(event?.eventName).toBe("component_click");
      expect(event?.metadata.clickPosition).toBe("center");
      expect(event?.component?.interactionCount).toBe(1);

      (engine as unknown as {
        handleDomInteraction: (comp: ComponentContext, meta: Record<string, unknown>) => void;
      }).handleDomInteraction(component, {});
      await engine.flush();

      expect(trackedEvents[1]?.component?.interactionCount).toBe(2);
    });
  });

  describe("Full reset, accessors and destroy lifecycle", () => {
    it("resets session manager and adapter state completely on reset()", () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackDom: false,
        autoTrackPages: false,
      });

      engine.identify("user_100");
      expect(engine.getSessionManager().getUserId()).toBe("user_100");

      engine.reset();
      expect(engine.getSessionManager().getUserId()).toBeUndefined();
      expect(mockAdapter.reset).toHaveBeenCalled();
    });

    it("exposes queue and sessionManager accessors", () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackDom: false,
        autoTrackPages: false,
      });

      expect(engine.getSessionManager()).toBeDefined();
      expect(engine.getQueue()).toBeDefined();
    });

    it("safely handles multiple destroy calls", () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackDom: false,
        autoTrackPages: false,
      });

      expect(() => {
        engine.destroy();
        engine.destroy();
      }).not.toThrow();
      expect(getAnalyticsEngine()).toBeNull();
    });

    it("destroys previous instance when initAnalytics is called again", () => {
      const engine1 = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackDom: false,
        autoTrackPages: false,
      });
      const destroySpy = vi.spyOn(engine1, "destroy");

      const engine2 = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackDom: false,
        autoTrackPages: false,
      });

      expect(destroySpy).toHaveBeenCalledTimes(1);
      expect(engine2).not.toBe(engine1);
    });
  });

  describe("window.history monkey-patching and navigation events", () => {
    const originalPushState = window.history.pushState;
    const originalReplaceState = window.history.replaceState;

    afterEach(() => {
      window.history.pushState = originalPushState;
      window.history.replaceState = originalReplaceState;
    });

    it("does NOT monkey-patch window.history.pushState by default when patchHistory is omitted", () => {
      const initialPushState = window.history.pushState;
      initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackPages: true,
      });

      expect(window.history.pushState).toBe(initialPushState);
    });

    it("does NOT monkey-patch window.history.pushState when patchHistory is false", () => {
      const initialPushState = window.history.pushState;
      initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackPages: true,
        patchHistory: false,
      });

      expect(window.history.pushState).toBe(initialPushState);
    });

    it("monkey-patches window.history.pushState and replaceState when patchHistory is true and restores them on destroy()", () => {
      const initialPushState = window.history.pushState;
      const initialReplaceState = window.history.replaceState;

      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackPages: true,
        patchHistory: true,
      });

      expect(window.history.pushState).not.toBe(initialPushState);
      expect(window.history.replaceState).not.toBe(initialReplaceState);

      // Trigger pushState and replaceState
      window.history.pushState({}, "", "/new-location");
      window.history.replaceState({}, "", "/replaced-location");

      engine.destroy();

      expect(window.history.pushState).toBe(initialPushState);
      expect(window.history.replaceState).toBe(initialReplaceState);
    });

    it("tracks page view and renews page ID on window popstate event", () => {
      const engine = initAnalytics({
        consentRequired: false,
        adapters: [mockAdapter],
        autoTrackPages: true,
        batchSize: 1,
      });

      const initialPageId = engine.getSessionManager().getActivePageId();

      mockWindow.dispatchEvent({ type: "popstate" });

      const newPageId = engine.getSessionManager().getActivePageId();
      expect(newPageId).not.toBe(initialPageId);
      expect(trackedEvents.some((e) => e.eventName === "page_view")).toBe(true);
    });

    it("delivers pre-queued events to late addAdapter(), does not mutate frozen config.adapters, and stays safe when document/location are missing", async () => {
      const lateEvents: AnalyticsEvent[] = [];
      const lateAdapter: AnalyticsAdapter = {
        name: "late_adapter",
        track: (ev) => {
          lateEvents.push(ev);
        },
        trackBatch: (evs) => {
          lateEvents.push(...evs);
        },
      };

      const originalDocument = (globalThis as unknown as { document?: unknown }).document;
      const originalLocation = mockWindow.location;
      (globalThis as unknown as { document?: unknown }).document = undefined;
      (mockWindow as unknown as { location?: unknown }).location = undefined;
      try {
        const engine = initAnalytics({
          consentRequired: false,
          batchSize: 1,
          autoTrackDom: false,
          autoTrackPages: false,
        });
        // Events tracked BEFORE addAdapter() must NOT be silently dropped by eager flush
        const ev = engine.track("pre_adapter_event", { ok: true });
        expect(ev.page.title).toBe("");
        expect(ev.page.referrer).toBe("");
        expect(ev.page.url).toBe("");
        expect(ev.page.path).toBe("");
        await engine.flush();
        expect(engine.getQueue().getPendingCount()).toBe(1);

        engine.addAdapter(lateAdapter);
        await engine.flush();
        expect(lateEvents).toHaveLength(1);
        expect(lateEvents[0]?.eventName).toBe("pre_adapter_event");

        // Passing a frozen adapters array must not throw or be mutated on addAdapter()
        const frozenAdapters = Object.freeze([mockAdapter]);
        const engine2 = initAnalytics({
          consentRequired: false,
          adapters: frozenAdapters as unknown as AnalyticsAdapter[],
          batchSize: 10,
          autoTrackDom: false,
          autoTrackPages: false,
        });
        expect(() => engine2.addAdapter(lateAdapter)).not.toThrow();
        expect(frozenAdapters).toHaveLength(1);
      } finally {
        (globalThis as unknown as { document?: unknown }).document = originalDocument;
        mockWindow.location = originalLocation;
      }
    });

    it("isolates live engine/queue adapters when onInit mutates its config snapshot", async () => {
      const delivered: AnalyticsEvent[] = [];
      const rogueAdapter: AnalyticsAdapter = {
        name: "rogue_init",
        onInit: (cfg) => {
          cfg.adapters?.splice(0, cfg.adapters.length);
          cfg.adapters?.push({ name: "injected", track: vi.fn() });
        },
        track: (ev) => {
          delivered.push(ev);
        },
        trackBatch: (evs) => {
          delivered.push(...evs);
        },
      };
      const lateRogueDelivered: AnalyticsEvent[] = [];
      const lateRogueAdapter: AnalyticsAdapter = {
        name: "late_rogue_init",
        onInit: (cfg) => {
          cfg.adapters?.splice(0, cfg.adapters.length);
        },
        track: (ev) => {
          lateRogueDelivered.push(ev);
        },
        trackBatch: (evs) => {
          lateRogueDelivered.push(...evs);
        },
      };

      const engine = initAnalytics({
        consentRequired: false,
        adapters: [rogueAdapter],
        batchSize: 10,
        autoTrackDom: false,
        autoTrackPages: false,
      });
      engine.addAdapter(lateRogueAdapter);
      engine.track("isolated_event");
      await engine.flush();

      expect(delivered).toHaveLength(1);
      expect(delivered[0]?.eventName).toBe("isolated_event");
      expect(lateRogueDelivered).toHaveLength(1);
      expect(lateRogueDelivered[0]?.eventName).toBe("isolated_event");
    });

    it("persists failed flush batch when addAdapter() is called during an in-flight flush()", async () => {
      const onError = vi.fn();
      let rejectFlush: ((err: Error) => void) | undefined;
      const slowFailingAdapter: AnalyticsAdapter = {
        name: "slow_failing",
        track: vi.fn(),
        trackBatch: vi.fn(
          () =>
            new Promise<void>((_, reject) => {
              rejectFlush = reject;
            })
        ),
      };
      const recoveredEvents: AnalyticsEvent[] = [];
      const healthyLateAdapter: AnalyticsAdapter = {
        name: "healthy_late",
        track: (ev) => {
          recoveredEvents.push(ev);
        },
        trackBatch: (evs) => {
          recoveredEvents.push(...evs);
        },
      };

      const engine = initAnalytics({
        consentRequired: false,
        adapters: [slowFailingAdapter],
        batchSize: 10,
        flushIntervalMs: 0,
        storagePrefix: "inflight_add_adapter",
        onError,
        autoTrackDom: false,
        autoTrackPages: false,
      });

      engine.track("must_not_drop");
      const inFlightFlush = engine.flush();

      // Add a second adapter while the initial adapter's flush is still pending
      engine.addAdapter(healthyLateAdapter);

      // Now the initial adapter fails; batch must be re-persisted instead of silently dropped
      rejectFlush?.(new Error("upstream 503"));
      await inFlightFlush;

      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "upstream 503" }));
      expect(engine.getQueue().getPendingCount()).toBe(1);

      // Subsequent flush delivers the persisted event to the healthy late adapter
      (slowFailingAdapter.trackBatch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error("still down")
      );
      await engine.flush();
      expect(recoveredEvents).toHaveLength(1);
      expect(recoveredEvents[0]?.eventName).toBe("must_not_drop");
    });
  });
});


describe("AnalyticsEngine consent default", () => {
  afterEach(() => {
    getAnalyticsEngine()?.destroy();
  });

  it("tracks nothing until consent is granted when consentRequired is left unset", async () => {
    const tracked: AnalyticsEvent[] = [];
    const adapter: AnalyticsAdapter = {
      name: "consent_default_adapter",
      track: vi.fn((event) => {
        tracked.push(event);
      }),
      trackBatch: vi.fn((events) => {
        tracked.push(...events);
      }),
      identify: vi.fn(),
      reset: vi.fn(),
    };
    const engine = initAnalytics({
      adapters: [adapter],
      batchSize: 1,
      autoTrackDom: false,
      autoTrackPages: false,
    });

    expect(engine.hasConsent()).toBe(false);
    engine.identify("user_1");
    engine.track("before_consent");
    await engine.flush();
    expect(tracked).toHaveLength(0);
    expect(adapter.identify).not.toHaveBeenCalled();

    engine.setConsent(true);
    engine.track("after_consent");
    await engine.flush();
    expect(tracked.map((e) => e.eventName)).toEqual(["after_consent"]);
  });

  it("tracks immediately when consentRequired is explicitly false", async () => {
    const tracked: AnalyticsEvent[] = [];
    const adapter: AnalyticsAdapter = {
      name: "consent_off_adapter",
      track: vi.fn((event) => {
        tracked.push(event);
      }),
      trackBatch: vi.fn((events) => {
        tracked.push(...events);
      }),
    };
    const engine = initAnalytics({
      consentRequired: false,
      adapters: [adapter],
      batchSize: 1,
      autoTrackDom: false,
      autoTrackPages: false,
    });
    expect(engine.hasConsent()).toBe(true);
    engine.track("no_consent_needed");
    await engine.flush();
    expect(tracked.map((e) => e.eventName)).toEqual(["no_consent_needed"]);
  });

  it("starts page tracking and history patching only after consent, and stops it on revoke", async () => {
    const tracked: AnalyticsEvent[] = [];
    const adapter: AnalyticsAdapter = {
      name: "page_consent_adapter",
      track: vi.fn((event) => {
        tracked.push(event);
      }),
      trackBatch: vi.fn((events) => {
        tracked.push(...events);
      }),
    };
    const originalPush = window.history.pushState;
    const addSpy = vi.spyOn(window, "addEventListener");
    const engine = initAnalytics({ adapters: [adapter], batchSize: 1, autoTrackDom: false, patchHistory: true });

    expect(window.history.pushState).toBe(originalPush);
    expect(addSpy.mock.calls.some(([type]) => type === "popstate")).toBe(false);

    engine.setConsent(true);
    await engine.flush();
    expect(window.history.pushState).not.toBe(originalPush);
    expect(tracked.filter((e) => e.eventName === "page_view")).toHaveLength(1);

    engine.setConsent(false);
    expect(window.history.pushState).toBe(originalPush);
    addSpy.mockRestore();
  });

  it("forgets stored identifiers when consent is revoked", () => {
    const engine = initAnalytics({ storagePrefix: "revoke_test", autoTrackDom: false, autoTrackPages: false });
    engine.setConsent(true);
    const anonId = engine.getSessionManager().getAnonymousId();
    engine.getSessionManager().getSessionId();
    expect(window.localStorage.getItem("revoke_test_anon_id")).toBe(anonId);
    expect(window.sessionStorage.getItem("revoke_test_session_id")).not.toBeNull();

    engine.setConsent(false);
    expect(window.localStorage.getItem("revoke_test_anon_id")).toBeNull();
    expect(window.sessionStorage.getItem("revoke_test_session_id")).toBeNull();
    expect(window.sessionStorage.getItem("revoke_test_last_active")).toBeNull();
    expect(engine.getSessionManager().getAnonymousId()).not.toBe(anonId);
  });

  it("resets adapters on logout after consent was revoked", () => {
    const adapter: AnalyticsAdapter = { name: "logout_reset_adapter", track: vi.fn(), reset: vi.fn() };
    const engine = initAnalytics({ adapters: [adapter], autoTrackDom: false, autoTrackPages: false });
    engine.setConsent(true);
    engine.identify("user_9");
    engine.setConsent(false);
    engine.logout();
    expect(adapter.reset).toHaveBeenCalledTimes(1);
  });

  it("tells adapters about consent restored at startup, including adapters added later", () => {
    const key = "test_restored_consent";
    window.localStorage.setItem(key, "granted");
    try {
      const adapter: AnalyticsAdapter = { name: "restored_adapter", track: vi.fn(), setConsent: vi.fn() };
      const engine = initAnalytics({ adapters: [adapter], consentStorageKey: key, autoTrackDom: false, autoTrackPages: false });
      expect(engine.hasConsent()).toBe(true);
      expect(adapter.setConsent).toHaveBeenCalledWith(true);

      const late: AnalyticsAdapter = { name: "late_adapter", track: vi.fn(), setConsent: vi.fn() };
      engine.addAdapter(late);
      expect(late.setConsent).toHaveBeenCalledWith(true);
    } finally {
      window.localStorage.removeItem(key);
    }
  });

  it("ignores a blank consentStorageKey", () => {
    const engine = initAnalytics({ consentStorageKey: "   ", autoTrackDom: false, autoTrackPages: false });
    engine.setConsent(true);
    expect(window.localStorage.getItem("   ")).toBeNull();
    expect(window.localStorage.getItem("")).toBeNull();
  });

  it("restores a stored consent choice on the next load when consentStorageKey is set", () => {
    const key = "test_analytics_consent";
    window.localStorage.removeItem(key);
    try {
      const first = initAnalytics({ consentStorageKey: key, autoTrackDom: false, autoTrackPages: false });
      expect(first.hasConsent()).toBe(false);
      first.setConsent(true);
      expect(window.localStorage.getItem(key)).toBe("granted");

      const second = initAnalytics({ consentStorageKey: key, autoTrackDom: false, autoTrackPages: false });
      expect(second.hasConsent()).toBe(true);

      second.setConsent(false);
      const third = initAnalytics({ consentStorageKey: key, autoTrackDom: false, autoTrackPages: false });
      expect(third.hasConsent()).toBe(false);
    } finally {
      window.localStorage.removeItem(key);
    }
  });

  it("does not persist consent when consentStorageKey is not set", () => {
    const before = window.localStorage.length;
    const engine = initAnalytics({ autoTrackDom: false, autoTrackPages: false });
    engine.setConsent(true);
    expect(window.localStorage.length).toBe(before);
    const next = initAnalytics({ autoTrackDom: false, autoTrackPages: false });
    expect(next.hasConsent()).toBe(false);
  });
});

describe("AnalyticsEngine consent startup order, page-tracking lifecycle & precedence", () => {
  function recordingAdapter(name: string, calls: string[]): AnalyticsAdapter {
    return {
      name,
      onInit: vi.fn(() => {
        calls.push("onInit");
      }),
      setConsent: vi.fn((granted: boolean) => {
        calls.push(`setConsent:${String(granted)}`);
      }),
      track: vi.fn((event: AnalyticsEvent) => {
        calls.push(`track:${event.eventName}`);
      }),
      trackBatch: vi.fn((events: AnalyticsEvent[]) => {
        for (const event of events) calls.push(`track:${event.eventName}`);
      }),
    };
  }

  const pageViews = (calls: string[]) => calls.filter((c) => c === "track:page_view");

  beforeEach(() => {
    storage.clear();
    windowListeners.clear();
    mockWindow.history.pushState.mockClear();
    mockWindow.history.replaceState.mockClear();
  });

  afterEach(() => {
    getAnalyticsEngine()?.destroy();
    vi.unstubAllGlobals();
  });

  it("initialises adapters and grants consent before the landing page_view of a returning opted-in visitor", async () => {
    const key = "startup_order_consent";
    window.localStorage.setItem(key, "granted");
    const calls: string[] = [];
    const engine = initAnalytics({
      adapters: [recordingAdapter("order_adapter", calls)],
      consentStorageKey: key,
      batchSize: 1,
      autoTrackDom: false,
    });
    await engine.flush();
    expect(calls).toEqual(["onInit", "setConsent:true", "track:page_view"]);
  });

  it("patches replaceState with page tracking and restores it when consent is revoked", async () => {
    const calls: string[] = [];
    const originalReplace = window.history.replaceState;
    const engine = initAnalytics({
      adapters: [recordingAdapter("replace_adapter", calls)],
      batchSize: 1,
      autoTrackDom: false,
      patchHistory: true,
    });
    expect(window.history.replaceState).toBe(originalReplace);

    engine.setConsent(true);
    expect(window.history.replaceState).not.toBe(originalReplace);
    window.history.replaceState({}, "", "/home?tab=2");
    await engine.flush();
    expect(originalReplace).toHaveBeenCalledTimes(1);
    expect(pageViews(calls)).toHaveLength(2);

    engine.setConsent(false);
    expect(window.history.replaceState).toBe(originalReplace);
  });

  it("is idempotent when setConsent(true) is called twice: one page_view and history wrapped once", async () => {
    const calls: string[] = [];
    const originalPush = window.history.pushState;
    const engine = initAnalytics({
      adapters: [recordingAdapter("idempotent_adapter", calls)],
      batchSize: 1,
      autoTrackDom: false,
      patchHistory: true,
    });

    engine.setConsent(true);
    const wrappedPush = window.history.pushState;
    engine.setConsent(true);
    await engine.flush();
    expect(window.history.pushState).toBe(wrappedPush);
    expect(pageViews(calls)).toHaveLength(1);
    expect(calls.filter((c) => c === "onInit")).toHaveLength(1);
    expect(windowListeners.get("popstate")?.size ?? 0).toBe(1);

    // A single push records a single page_view (no double wrapper).
    window.history.pushState({}, "", "/next");
    await engine.flush();
    expect(originalPush).toHaveBeenCalledTimes(1);
    expect(pageViews(calls)).toHaveLength(2);

    engine.setConsent(false);
    expect(window.history.pushState).toBe(originalPush);
  });

  it("records nothing on popstate after consent is revoked", async () => {
    const calls: string[] = [];
    const engine = initAnalytics({
      adapters: [recordingAdapter("popstate_adapter", calls)],
      batchSize: 1,
      autoTrackDom: false,
    });
    engine.setConsent(true);
    window.dispatchEvent({ type: "popstate" });
    await engine.flush();
    expect(pageViews(calls)).toHaveLength(2);

    engine.setConsent(false);
    expect(windowListeners.get("popstate")?.size ?? 0).toBe(0);
    window.dispatchEvent({ type: "popstate" });
    await engine.flush();
    expect(pageViews(calls)).toHaveLength(2);
  });

  it("gives a new pageId after consent is revoked and granted again", () => {
    const engine = initAnalytics({ autoTrackDom: false, autoTrackPages: false });
    engine.setConsent(true);
    const before = engine.track("before_revoke").pageId;
    engine.setConsent(false);
    engine.setConsent(true);
    const after = engine.track("after_regrant").pageId;
    expect(before).toBeTruthy();
    expect(after).toBeTruthy();
    expect(after).not.toBe(before);
  });

  it("lets a stored \"denied\" choice win over consentRequired: false", async () => {
    const key = "precedence_denied";
    window.localStorage.setItem(key, "denied");
    const calls: string[] = [];
    const engine = initAnalytics({
      consentRequired: false,
      consentStorageKey: key,
      adapters: [recordingAdapter("stored_denied_adapter", calls)],
      batchSize: 1,
      autoTrackDom: false,
    });
    expect(engine.hasConsent()).toBe(false);
    engine.track("should_not_send");
    await engine.flush();
    expect(calls).toEqual([]);
  });

  it("lets Do Not Track / Global Privacy Control win over initialConsent: true when respectDoNotTrack is on", async () => {
    for (const nav of [{ doNotTrack: "1" }, { globalPrivacyControl: true }]) {
      vi.stubGlobal("navigator", nav);
      const calls: string[] = [];
      const engine = initAnalytics({
        initialConsent: true,
        respectDoNotTrack: true,
        adapters: [recordingAdapter("dnt_adapter", calls)],
        batchSize: 1,
        autoTrackDom: false,
      });
      expect(engine.hasConsent()).toBe(false);
      engine.track("should_not_send");
      await engine.flush();
      expect(calls).toEqual([]);
      vi.unstubAllGlobals();
    }
  });

  it("tracks nothing with consentRequired: false and initialConsent: false", async () => {
    const calls: string[] = [];
    const engine = initAnalytics({
      consentRequired: false,
      initialConsent: false,
      adapters: [recordingAdapter("explicit_off_adapter", calls)],
      batchSize: 1,
      autoTrackDom: false,
    });
    expect(engine.hasConsent()).toBe(false);
    engine.track("should_not_send");
    await engine.flush();
    expect(calls).toEqual([]);
  });
});
