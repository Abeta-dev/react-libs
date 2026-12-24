import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  HttpAdapter,
  MixpanelAdapter,
  GoogleAnalyticsAdapter,
  FirebaseAnalyticsAdapter,
  ConsoleAdapter,
  isValidGtagMeasurementId,
  loadGtagScript,
  sanitizeGa4EventName,
  sanitizeGa4Params,
} from "../adapters";
import type { AnalyticsEvent } from "../types";

type GtagTestWindow = Window & {
  gtag?: (command: string, ...args: unknown[]) => void;
  dataLayer?: unknown[];
};

function gtagWin(): GtagTestWindow {
  return window as unknown as GtagTestWindow;
}

function mockEvent(overrides: Partial<AnalyticsEvent> = {}): AnalyticsEvent {
  return {
    eventId: "evt-123",
    eventName: "button_click",
    timestamp: new Date().toISOString(),
    sessionId: "sess-1",
    pageId: "pg-1",
    anonymousId: "anon-1",
    userId: "usr-9",
    component: {
      id: "cmp-1",
      name: "Submit",
      type: "button",
      interaction: "click",
      interactionCount: 1,
    },
    page: {
      url: "http://localhost/invoice",
      path: "/invoice",
      title: "Invoice",
      referrer: "",
    },
    metadata: { key: "value" },
    ...overrides,
  };
}

describe("Analytics Adapters", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    delete (window as unknown as { mixpanel?: unknown }).mixpanel;
    delete (window as unknown as { gtag?: unknown }).gtag;
    delete (window as unknown as { dataLayer?: unknown }).dataLayer;
    document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]').forEach((el) => el.remove());
  });

  describe("HttpAdapter", () => {
    it("delivers batch via fetch with configured headers and endpoint", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      global.fetch = fetchMock;

      const adapter = new HttpAdapter({
        endpoint: "https://telemetry.example.com/events",
        headers: { "X-API-KEY": "secret-key" },
      });

      await adapter.track(mockEvent());

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://telemetry.example.com/events");
      expect(init.method).toBe("POST");
      expect((init.headers as Record<string, string>)["X-API-KEY"]).toBe("secret-key");
      expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
      const body = JSON.parse(init.body as string);
      expect(body.events).toHaveLength(1);
      expect(body.events[0]?.eventId).toBe("evt-123");
    });

    it("returns immediately without calling fetch if events array is empty", async () => {
      const fetchMock = vi.fn();
      global.fetch = fetchMock;

      const adapter = new HttpAdapter({
        endpoint: "https://telemetry.example.com/events",
      });

      await adapter.trackBatch([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("resolves dynamic headers from async getHeaders and forwards credentials", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      global.fetch = fetchMock;

      const adapter = new HttpAdapter({
        endpoint: "https://api.example.com/analytics",
        getHeaders: async () => ({
          Authorization: "Bearer token_xyz",
        }),
        credentials: "include",
      });

      await adapter.track(mockEvent());

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token_xyz");
      expect(init.credentials).toBe("include");
    });

    it("throws an error when HTTP delivery response is not ok", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        statusText: "Service Unavailable",
      });
      global.fetch = fetchMock;

      const adapter = new HttpAdapter({
        endpoint: "https://telemetry.example.com/events",
      });

      await expect(adapter.track(mockEvent())).rejects.toThrow(
        "HttpAdapter delivery failed: HTTP 503 Service Unavailable"
      );
    });

    it("enables keepalive for batches <= 60 KiB and omits keepalive for batches > 60 KiB", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      global.fetch = fetchMock;

      const adapter = new HttpAdapter({
        endpoint: "https://telemetry.example.com/events",
      });

      await adapter.track(mockEvent());
      const [, smallInit] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(smallInit.keepalive).toBe(true);

      const largeEvent = mockEvent({
        metadata: { payload: "x".repeat(65 * 1024) },
      });
      await adapter.trackBatch([largeEvent]);
      const [, largeInit] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect(largeInit.keepalive).toBeUndefined();

      // Circular metadata and BigInt values serialize safely without throwing
      const circularMeta: Record<string, unknown> = { amountPaise: 5000n };
      circularMeta.self = circularMeta;
      await expect(adapter.track(mockEvent({ metadata: circularMeta }))).resolves.not.toThrow();
      const [, circInit] = fetchMock.mock.calls[2] as [string, RequestInit];
      const circParsed = JSON.parse(circInit.body as string) as {
        events: Array<{ metadata: { amountPaise: string; self: string } }>;
      };
      expect(circParsed.events[0]?.metadata.amountPaise).toBe("5000");
      expect(circParsed.events[0]?.metadata.self).toBe("[Circular]");
    });
  });

  describe("MixpanelAdapter", () => {
    it("delegates to window.mixpanel", () => {
      const track = vi.fn();
      const identify = vi.fn();
      const set = vi.fn();
      const reset = vi.fn();

      window.mixpanel = {
        track,
        identify,
        people: { set },
        reset,
      };

      const adapter = new MixpanelAdapter();
      adapter.track(mockEvent());

      expect(track).toHaveBeenCalledTimes(1);
      expect(track).toHaveBeenCalledWith("button_click", expect.objectContaining({
        distinct_id: "usr-9",
        session_id: "sess-1",
        component_name: "Submit",
      }));

      adapter.identify("usr-9", { plan: "enterprise" });
      expect(identify).toHaveBeenCalledWith("usr-9");
      expect(set).toHaveBeenCalledWith({ plan: "enterprise" });

      adapter.reset();
      expect(reset).toHaveBeenCalledTimes(1);
    });

    it("supports custom client passed to constructor", () => {
      const customClient = {
        track: vi.fn(),
        identify: vi.fn(),
        people: { set: vi.fn() },
        reset: vi.fn(),
      };

      const adapter = new MixpanelAdapter({ client: customClient });
      adapter.track(mockEvent());
      expect(customClient.track).toHaveBeenCalledTimes(1);

      adapter.identify("user_c", { role: "tester" });
      expect(customClient.identify).toHaveBeenCalledWith("user_c");
      expect(customClient.people.set).toHaveBeenCalledWith({ role: "tester" });

      adapter.reset();
      expect(customClient.reset).toHaveBeenCalledTimes(1);
    });

    it("falls back to anonymousId when userId is undefined", () => {
      const customClient = {
        track: vi.fn(),
        identify: vi.fn(),
        reset: vi.fn(),
      };

      const adapter = new MixpanelAdapter({ client: customClient });
      adapter.track(mockEvent({ userId: undefined, anonymousId: "anon_999" }));

      expect(customClient.track).toHaveBeenCalledWith(
        "button_click",
        expect.objectContaining({
          distinct_id: "anon_999",
        })
      );
    });

    it("handles missing client gracefully without throwing errors", () => {
      const adapter = new MixpanelAdapter();
      expect(() => adapter.track(mockEvent())).not.toThrow();
      expect(() => adapter.trackBatch([mockEvent()])).not.toThrow();
      expect(() => adapter.identify("user_test")).not.toThrow();
      expect(() => adapter.reset()).not.toThrow();
    });

    it("safely handles identify when client has no people object and reset when reset is not provided", () => {
      const customClient = {
        track: vi.fn(),
        identify: vi.fn(),
      };

      const adapter = new MixpanelAdapter({ client: customClient as unknown as import("../adapters").MixpanelClient });
      adapter.identify("user_bare", { tier: "free" });
      expect(customClient.identify).toHaveBeenCalledWith("user_bare");

      expect(() => adapter.reset()).not.toThrow();
    });

    it("delivers batches by tracking each event individually", () => {
      const customClient = {
        track: vi.fn(),
        identify: vi.fn(),
        reset: vi.fn(),
      };

      const adapter = new MixpanelAdapter({ client: customClient });
      adapter.trackBatch([mockEvent({ eventId: "e1" }), mockEvent({ eventId: "e2" })]);

      expect(customClient.track).toHaveBeenCalledTimes(2);
    });
  });

  describe("GoogleAnalyticsAdapter", () => {
    it("delegates to window.gtag for event tracking", () => {
      const gtag = vi.fn();
      gtagWin().gtag = gtag;

      const adapter = new GoogleAnalyticsAdapter({ measurementId: "G-XYZ123" });
      adapter.track(mockEvent());

      expect(gtag).toHaveBeenCalledTimes(1);
      expect(gtag).toHaveBeenCalledWith(
        "event",
        "button_click",
        expect.objectContaining({
          send_to: "G-XYZ123",
          event_label: "Submit",
        })
      );

      adapter.identify("usr-9", { role: "admin" });
      expect(gtag).toHaveBeenCalledWith("set", { user_id: "usr-9" });
      expect(gtag).toHaveBeenCalledWith("set", "user_properties", { role: "admin" });

      adapter.reset();
      expect(gtag).toHaveBeenCalledWith("set", { user_id: null });
      expect(gtag).toHaveBeenCalledWith("set", "user_properties", { role: null });
    });

    it("formats page_view payload correctly", () => {
      const gtag = vi.fn();
      gtagWin().gtag = gtag;

      const adapter = new GoogleAnalyticsAdapter({ measurementId: "G-PAGEVIEW" });
      adapter.track(
        mockEvent({
          eventName: "page_view",
          page: {
            url: "https://portal.example.com/billing",
            path: "/billing",
            title: "Billing Details",
            referrer: "https://portal.example.com/",
          },
        })
      );

      expect(gtag).toHaveBeenCalledWith("event", "page_view", {
        page_location: "https://portal.example.com/billing",
        page_path: "/billing",
        page_title: "Billing Details",
        page_id: "pg-1",
        session_id: "sess-1",
        send_to: "G-PAGEVIEW",
        key: "value",
      });
    });

    it("falls back to component.id when component name is missing and handles undefined component", () => {
      const gtag = vi.fn();
      gtagWin().gtag = gtag;

      const adapter = new GoogleAnalyticsAdapter();
      adapter.track(
        mockEvent({
          component: {
            id: "btn_save",
            name: undefined as unknown as string,
            type: "button",
            interaction: "click",
            interactionCount: 1,
          },
        })
      );

      expect(gtag).toHaveBeenCalledWith(
        "event",
        "button_click",
        expect.objectContaining({
          event_label: "btn_save",
          event_category: "button",
        })
      );

      // Undefined component
      adapter.track(mockEvent({ component: undefined }));
      expect(gtag).toHaveBeenCalledWith(
        "event",
        "button_click",
        expect.objectContaining({
          event_category: "ui_interaction",
          event_label: undefined,
        })
      );
    });

    it("falls back to window.dataLayer pushing native Arguments objects (gtag.js spec) when window.gtag is undefined", () => {
      const dataLayer: unknown[] = [];
      gtagWin().dataLayer = dataLayer;

      const adapter = new GoogleAnalyticsAdapter({ measurementId: "G-DATA-LAYER" });
      adapter.track(mockEvent());

      expect(dataLayer).toHaveLength(1);
      expect(Array.isArray(dataLayer[0])).toBe(false);
      expect(Object.prototype.toString.call(dataLayer[0])).toBe("[object Arguments]");
      const firstArgs = Array.from(dataLayer[0] as IArguments);
      expect(firstArgs[0]).toBe("event");
      expect(firstArgs[1]).toBe("button_click");

      adapter.identify("usr_dl", { tier: "pro" });
      expect(Object.prototype.toString.call(dataLayer[1])).toBe("[object Arguments]");
      expect(Array.from(dataLayer[1] as IArguments)).toEqual(["set", { user_id: "usr_dl" }]);
      expect(Object.prototype.toString.call(dataLayer[2])).toBe("[object Arguments]");
      expect(Array.from(dataLayer[2] as IArguments)).toEqual([
        "set",
        "user_properties",
        { tier: "pro" },
      ]);

      adapter.reset();
      expect(Array.from(dataLayer[3] as IArguments)).toEqual(["set", { user_id: null }]);
      expect(Array.from(dataLayer[4] as IArguments)).toEqual([
        "set",
        "user_properties",
        { tier: null },
      ]);

      // Subsequent reset does not re-emit cleared user_properties
      adapter.reset();
      expect(dataLayer).toHaveLength(6);
      expect(Array.from(dataLayer[5] as IArguments)).toEqual(["set", { user_id: null }]);
    });

    it("supports Consent Mode v2 updates and optional consentMode/includeAdConsent flags", () => {
      const gtag = vi.fn();
      gtagWin().gtag = gtag;

      const adapter = new GoogleAnalyticsAdapter({ measurementId: "G-CONSENT1" });
      adapter.setConsent(true);
      expect(gtag).toHaveBeenCalledWith("consent", "update", {
        analytics_storage: "granted",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });

      adapter.setConsent(false);
      expect(gtag).toHaveBeenCalledWith("consent", "update", {
        analytics_storage: "denied",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });

      // includeAdConsent toggles ad signals together with analytics_storage
      const adAdapter = new GoogleAnalyticsAdapter({
        measurementId: "G-CONSENT2",
        includeAdConsent: true,
      });
      adAdapter.setConsent(true);
      expect(gtag).toHaveBeenLastCalledWith("consent", "update", {
        analytics_storage: "granted",
        ad_storage: "granted",
        ad_user_data: "granted",
        ad_personalization: "granted",
      });

      // consentMode: false suppresses Consent Mode v2 updates
      gtag.mockClear();
      const disabledAdapter = new GoogleAnalyticsAdapter({ consentMode: false });
      disabledAdapter.setConsent(true);
      disabledAdapter.setConsent(false);
      expect(gtag).not.toHaveBeenCalled();
    });

    it("strips forbidden prototype keys in identify(userId, traits)", () => {
      const gtag = vi.fn();
      gtagWin().gtag = gtag;

      const adapter = new GoogleAnalyticsAdapter();
      const hostileTraits = JSON.parse(
        '{"__proto__":"evil","constructor":"evil","plan":"growth"}'
      ) as Record<string, unknown>;
      adapter.identify("usr_safe", hostileTraits);

      expect(gtag).toHaveBeenCalledWith("set", { user_id: "usr_safe" });
      expect(gtag).toHaveBeenCalledWith("set", "user_properties", { plan: "growth" });
    });

    it("validates Google measurement IDs and loads/deduplicates gtag.js with consent gate", async () => {
      expect(isValidGtagMeasurementId("G-ABC123XYZ")).toBe(true);
      expect(isValidGtagMeasurementId("GT-9988AA")).toBe(true);
      expect(isValidGtagMeasurementId("AW-123456789")).toBe(true);
      expect(isValidGtagMeasurementId("UA-12345-1")).toBe(false);
      expect(isValidGtagMeasurementId("G-abc123")).toBe(false);
      expect(isValidGtagMeasurementId("G-ABC&evil=1")).toBe(false);
      expect(isValidGtagMeasurementId("")).toBe(false);

      await expect(loadGtagScript("bad-id")).rejects.toThrow(RangeError);
      await expect(loadGtagScript("G-ABC<script>")).rejects.toThrow(RangeError);

      // Consent denied -> zero script tags and zero dataLayer mutation
      expect(await loadGtagScript("G-DENIED1", { consentGranted: false })).toBe(false);
      expect(document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]')).toHaveLength(0);
      expect(gtagWin().dataLayer).toBeUndefined();

      // Consent granted -> injects single script, sets nonce, pushes native Arguments entries
      const firstLoad = loadGtagScript("G-LOAD123", {
        consentGranted: true,
        nonce: "csp-nonce-42",
        config: { debug_mode: true },
      });
      const concurrentLoad = loadGtagScript("G-LOAD123", { consentGranted: true });

      const scripts = document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]');
      expect(scripts).toHaveLength(1);
      const scriptEl = scripts[0] as HTMLScriptElement;
      expect(scriptEl.src).toBe("https://www.googletagmanager.com/gtag/js?id=G-LOAD123");
      expect(scriptEl.async).toBe(true);
      expect(scriptEl.nonce).toBe("csp-nonce-42");

      // DataLayer received consent default, js, and config as genuine Arguments objects
      expect(Array.isArray(gtagWin().dataLayer)).toBe(true);
      expect(gtagWin().dataLayer).toHaveLength(3);
      for (const entry of gtagWin().dataLayer ?? []) {
        expect(Object.prototype.toString.call(entry)).toBe("[object Arguments]");
      }
      expect(Array.from(gtagWin().dataLayer?.[0] as IArguments)[0]).toBe("consent");
      expect(Array.from(gtagWin().dataLayer?.[1] as IArguments)[0]).toBe("js");
      expect(Array.from(gtagWin().dataLayer?.[2] as IArguments)).toEqual([
        "config",
        "G-LOAD123",
        { send_page_view: false, debug_mode: true },
      ]);

      scriptEl.dispatchEvent(new Event("load"));
      expect(await firstLoad).toBe(true);
      expect(await concurrentLoad).toBe(true);

      // Subsequent call reuses existing script without appending another
      expect(await loadGtagScript("G-LOAD123")).toBe(true);
      expect(document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]')).toHaveLength(1);

      // Failed script load resolves false and cleans up element so retry is possible
      const failPromise = loadGtagScript("AW-99999");
      const awScript = document.querySelector(
        'script[src="https://www.googletagmanager.com/gtag/js?id=AW-99999"]'
      ) as HTMLScriptElement;
      expect(awScript).not.toBeNull();
      awScript.dispatchEvent(new Event("error"));
      expect(await failPromise).toBe(false);
      expect(
        document.querySelector('script[src="https://www.googletagmanager.com/gtag/js?id=AW-99999"]')
      ).toBeNull();
    });

    it("gracefully does nothing when neither gtag nor dataLayer is available", () => {
      const adapter = new GoogleAnalyticsAdapter();
      expect(() => adapter.track(mockEvent())).not.toThrow();
      expect(() => adapter.identify("user_x")).not.toThrow();
      expect(() => adapter.reset()).not.toThrow();
    });

    it("tracks multiple events through trackBatch", () => {
      const gtag = vi.fn();
      gtagWin().gtag = gtag;

      const adapter = new GoogleAnalyticsAdapter();
      adapter.trackBatch([mockEvent(), mockEvent()]);
      expect(gtag).toHaveBeenCalledTimes(2);
    });

    it("resets user identity by setting user_id to null", () => {
      const gtag = vi.fn();
      gtagWin().gtag = gtag;

      const adapter = new GoogleAnalyticsAdapter();
      adapter.reset();
      expect(gtag).toHaveBeenCalledWith("set", { user_id: null });
    });
  });

  describe("FirebaseAnalyticsAdapter", () => {
    it("sanitizes GA4 event names and params safely", () => {
      expect(sanitizeGa4EventName("button_click")).toBe("button_click");
      expect(sanitizeGa4EventName("Checkout-Submitted! #1")).toBe("Checkout_Submitted_1");
      expect(sanitizeGa4EventName("123_launch")).toBe("e_123_launch");
      expect(sanitizeGa4EventName("firebase_custom")).toBe("custom_firebase_custom");
      expect(sanitizeGa4EventName("ga_session")).toBe("custom_ga_session");
      expect(sanitizeGa4EventName("___")).toBe("custom_event");
      expect(sanitizeGa4EventName("a".repeat(60))).toHaveLength(40);

      const circular: Record<string, unknown> = { ok: true };
      circular.self = circular;
      const hostile = JSON.parse('{"__proto__":"bad","constructor":"bad","valid":"yes"}') as Record<
        string,
        unknown
      >;
      const sanitized = sanitizeGa4Params({
        ...hostile,
        "1count": 5,
        nanVal: Number.NaN,
        undefVal: undefined,
        nullVal: null,
        big: 9007199254740993n,
        circ: circular,
        longText: "x".repeat(150),
        page_location: "https://example.com/" + "a".repeat(200),
      });
      expect(sanitized.valid).toBe("yes");
      expect(sanitized.p_1count).toBe(5);
      expect(sanitized.big).toBe("9007199254740993");
      expect(typeof sanitized.circ).toBe("string");
      expect((sanitized.longText as string).length).toBe(100);
      expect((sanitized.page_location as string).length).toBe(220);
      expect("nanVal" in sanitized).toBe(false);
      expect("undefVal" in sanitized).toBe(false);
      expect("nullVal" in sanitized).toBe(false);
      expect(Object.hasOwn(sanitized, "__proto__")).toBe(false);
    });

    it("maps page_view, track, trackBatch, identify, reset, and setConsent via injected firebase/analytics SDK", () => {
      const analyticsInstance = { app: "storefront-web" };
      const logEvent = vi.fn();
      const setUserId = vi.fn();
      const setUserProperties = vi.fn();
      const setAnalyticsCollectionEnabled = vi.fn();

      const adapter = new FirebaseAnalyticsAdapter({
        analytics: analyticsInstance,
        analyticsSdk: {
          logEvent,
          setUserId,
          setUserProperties,
          setAnalyticsCollectionEnabled,
        },
      });

      adapter.track(
        mockEvent({
          eventName: "page_view",
          page: {
            url: "https://shop.example.com/deals",
            path: "/deals",
            title: "Deals",
            referrer: "",
          },
        })
      );
      expect(logEvent).toHaveBeenCalledWith(
        analyticsInstance,
        "page_view",
        expect.objectContaining({
          page_location: "https://shop.example.com/deals",
          page_path: "/deals",
          page_title: "Deals",
          page_id: "pg-1",
          session_id: "sess-1",
        })
      );

      adapter.track(mockEvent({ eventName: "Deal-Card Clicked!" }));
      expect(logEvent).toHaveBeenLastCalledWith(
        analyticsInstance,
        "Deal_Card_Clicked",
        expect.objectContaining({
          event_category: "button",
          event_label: "Submit",
          component_id: "cmp-1",
          key: "value",
        })
      );

      adapter.trackBatch([mockEvent({ eventId: "b1" }), mockEvent({ eventId: "b2" })]);
      expect(logEvent).toHaveBeenCalledTimes(4);

      adapter.identify("usr_42", {
        plan: "enterprise",
        "123_tier": 3,
        long_prop_name_exceeding_24_chars: "v".repeat(50),
      });
      expect(setUserId).toHaveBeenCalledWith(analyticsInstance, "usr_42");
      expect(setUserProperties).toHaveBeenCalledWith(analyticsInstance, {
        plan: "enterprise",
        p_123_tier: "3",
        long_prop_name_exceeding: "v".repeat(36),
      });

      adapter.reset();
      expect(setUserId).toHaveBeenLastCalledWith(analyticsInstance, null);
      expect(setUserProperties).toHaveBeenLastCalledWith(analyticsInstance, {
        plan: null,
        p_123_tier: null,
        long_prop_name_exceeding: null,
      });

      adapter.setConsent(true);
      expect(setAnalyticsCollectionEnabled).toHaveBeenCalledWith(analyticsInstance, true);
      adapter.setConsent(false);
      expect(setAnalyticsCollectionEnabled).toHaveBeenLastCalledWith(analyticsInstance, false);
    });

    it("handles minimal FirebaseAnalyticsLike SDK with only logEvent gracefully", () => {
      const logEvent = vi.fn();
      const adapter = new FirebaseAnalyticsAdapter({
        analytics: {},
        analyticsSdk: { logEvent },
      });

      expect(() => adapter.identify("u1", { role: "member" })).not.toThrow();
      expect(() => adapter.reset()).not.toThrow();
      expect(() => adapter.setConsent(true)).not.toThrow();
      adapter.track(mockEvent());
      expect(logEvent).toHaveBeenCalledTimes(1);
    });
  });

  describe("ConsoleAdapter", () => {
    it("prints track event with default prefix and log level info", () => {
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const adapter = new ConsoleAdapter();
      adapter.track(mockEvent());

      expect(infoSpy).toHaveBeenCalledWith(
        "[Analytics] button_click",
        {
          component: "Submit",
          page: "/invoice",
          user: "usr-9",
          metadata: { key: "value" },
        },
        expect.any(Object)
      );
      infoSpy.mockRestore();
    });

    it("respects custom prefix and debug log level", () => {
      const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
      const adapter = new ConsoleAdapter({ prefix: "[VendorPortal]", logLevel: "debug" });
      adapter.track(mockEvent());

      expect(debugSpy).toHaveBeenCalledWith(
        "[VendorPortal] button_click",
        expect.any(Object),
        expect.any(Object)
      );
      debugSpy.mockRestore();
    });

    it("prints trackBatch, identify, and reset messages", () => {
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const adapter = new ConsoleAdapter({ prefix: "[TestLogger]" });

      const events = [mockEvent(), mockEvent()];
      adapter.trackBatch(events);
      expect(infoSpy).toHaveBeenCalledWith("[TestLogger] Flushed Batch (2 events):", events);

      adapter.identify("usr_99", { organization: "Abeta" });
      expect(infoSpy).toHaveBeenCalledWith("[TestLogger] Identify User: usr_99", { organization: "Abeta" });

      adapter.reset();
      expect(infoSpy).toHaveBeenCalledWith("[TestLogger] Reset Identity");

      infoSpy.mockRestore();
    });
  });
});
