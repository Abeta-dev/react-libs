import * as vm from "node:vm";
import { describe, it, expect, vi } from "vitest";
import {
  createDualTransportClient,
  createServerClockOffsetTracker,
  DualTransportApiError,
  isDualTransportApiError,
  normalizeDecodedDates,
  parseRetryAfterHeader,
  type BinaryCodec,
} from "../utils";

function createTestBinaryCodec(overrides?: Partial<BinaryCodec>): BinaryCodec {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  return {
    mediaType: "application/msgpack",
    encode: (value: unknown) => encoder.encode(JSON.stringify(value)),
    decode: (bytes: Uint8Array) => JSON.parse(decoder.decode(bytes)) as unknown,
    ...overrides,
  };
}

describe("normalizeDecodedDates Map & binary buffer support", () => {
  it("normalizes Date objects, ISO strings, and timestampKeys inside Maps immutably", () => {
    const innerMap = new Map<unknown, unknown>([
      ["createdAt", new Date("2026-05-01T12:00:00.000Z")],
      ["expiresAt", 1700000000000],
      ["updatedAt", "2026-05-01T17:30:00+05:30"],
      [new Date("2026-01-01T00:00:00Z"), "keyed-by-date"],
      ["bytes", new Uint8Array([1, 2, 3])],
    ]);
    const payload = { meta: innerMap, rawBuf: new ArrayBuffer(4) };

    const normalized = normalizeDecodedDates(payload, {
      timestampKeys: ["expiresAt"],
    }) as { meta: Map<unknown, unknown>; rawBuf: ArrayBuffer };

    expect(normalized.meta).toBeInstanceOf(Map);
    expect(normalized.meta).not.toBe(innerMap);
    expect(normalized.meta.get("createdAt")).toBe("2026-05-01T12:00:00.000Z");
    expect(normalized.meta.get("expiresAt")).toBe("2023-11-14T22:13:20.000Z");
    expect(normalized.meta.get("updatedAt")).toBe("2026-05-01T12:00:00.000Z");
    expect(normalized.meta.get("2026-01-01T00:00:00.000Z")).toBe("keyed-by-date");
    expect(normalized.meta.get("bytes")).toBeInstanceOf(Uint8Array);
    expect(normalized.rawBuf).toBeInstanceOf(ArrayBuffer);
    expect(innerMap.get("createdAt")).toBeInstanceOf(Date);
  });

  it("handles cross-realm Maps, circular Maps, spoofed Map tags, and diamond DAGs", () => {
    const crossRealmMap = vm.runInNewContext(`new Map([["at", new Date("2026-06-15T08:30:00.000Z")]])`);
    expect(crossRealmMap instanceof Map).toBe(false);

    const normalizedCrossRealm = normalizeDecodedDates(crossRealmMap) as Map<unknown, unknown>;
    expect(normalizedCrossRealm).toBeInstanceOf(Map);
    expect(normalizedCrossRealm.get("at")).toBe("2026-06-15T08:30:00.000Z");

    const spoofedMap = { [Symbol.toStringTag]: "Map", entries: () => [["a", 1]] };
    const normalizedSpoofed = normalizeDecodedDates(spoofedMap) as Record<string, unknown>;
    expect(normalizedSpoofed instanceof Map).toBe(false);

    const cyclicMap = new Map<string, unknown>();
    cyclicMap.set("at", new Date("2026-06-15T08:30:00.000Z"));
    cyclicMap.set("self", cyclicMap);

    const nullCycle = normalizeDecodedDates(cyclicMap) as Map<string, unknown>;
    expect(nullCycle.get("at")).toBe("2026-06-15T08:30:00.000Z");
    expect(nullCycle.get("self")).toBeNull();

    const omittedCycle = normalizeDecodedDates(cyclicMap, { onCycle: "omit" }) as Map<string, unknown>;
    expect(omittedCycle.has("self")).toBe(false);
    expect(() => normalizeDecodedDates(cyclicMap, { onCycle: "throw" })).toThrow(TypeError);

    const shared = new Map<string, unknown>([["ts", new Date("2026-06-15T00:00:00Z")]]);
    const dag = normalizeDecodedDates({ left: shared, right: shared }) as {
      left: Map<string, unknown>;
      right: Map<string, unknown>;
    };
    expect(dag.left).toBe(dag.right);
    expect(dag.left.get("ts")).toBe("2026-06-15T00:00:00.000Z");
  });
});

describe("createDualTransportClient & DualTransportApiError", () => {
  it("performs JSON roundtrips with baseUrl, query params, merged headers, credentials, and HTTP verb helpers", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(
        JSON.stringify({ id: "ord_1", createdAt: "2026-05-01T12:00:00Z" }),
        { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } }
      );
    });

    const client = createDualTransportClient({
      baseUrl: "https://api.example.com/v1/",
      fetchImpl,
      credentials: "include",
      headers: { "X-Client": "web", "x-override": "base" },
      getHeaders: async ({ method }) => ({
        Authorization: "Bearer tok-123",
        "X-Method-Seen": method,
        "X-Override": "dynamic",
      }),
    });

    const created = await client.post<{ id: string; createdAt: string }>(
      "/orders",
      { sku: "abc" },
      { query: { region: "in", tags: ["a", "b"], empty: "" }, headers: { "x-override": "request" } }
    );

    expect(created).toEqual({ id: "ord_1", createdAt: "2026-05-01T12:00:00.000Z" });
    expect(calls[0]?.url).toBe("https://api.example.com/v1/orders?region=in&tags=a&tags=b");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.body).toBe('{"sku":"abc"}');
    expect(calls[0]?.init?.headers).toEqual({
      Accept: "application/json",
      "X-Client": "web",
      Authorization: "Bearer tok-123",
      "X-Method-Seen": "POST",
      "x-override": "request",
      "Content-Type": "application/json",
    });

    await client.get("/orders/1");
    await client.put("/orders/1", { qty: 2 });
    await client.patch("/orders/1", { qty: 3 });
    await client.delete("/orders/1");
    expect(calls.map((c) => c.init?.method)).toEqual(["POST", "GET", "PUT", "PATCH", "DELETE"]);
  });

  it("negotiates injected binary codec roundtrip (binary & base64), normalizes Dates/Maps, and falls back to JSON", async () => {
    const receivedHeaders: Array<Record<string, string>> = [];
    const encodedBodies: ArrayBuffer[] = [];

    const codec: BinaryCodec = {
      mediaType: "application/msgpack",
      encode: (value) => new TextEncoder().encode(JSON.stringify(value)),
      decode: (bytes) => {
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { label: string; iso: string };
        return {
          label: parsed.label,
          at: new Date(parsed.iso),
          map: new Map([["nestedAt", new Date(parsed.iso)]]),
        };
      },
    };

    let mode: "binary" | "json" = "binary";
    const fetchImpl: typeof fetch = vi.fn(async (_input, init) => {
      receivedHeaders.push(init?.headers as Record<string, string>);
      if (init?.body instanceof ArrayBuffer) encodedBodies.push(init.body);
      if (mode === "binary") {
        const bytes = new TextEncoder().encode(JSON.stringify({ label: "packed", iso: "2026-07-01T09:00:00.000Z" }));
        return new Response(bytes, { status: 200, headers: { "Content-Type": "application/msgpack; version=1" } });
      }
      return new Response(JSON.stringify({ label: "json-fallback" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = createDualTransportClient({
      baseUrl: "https://api.example.com",
      fetchImpl,
      binaryCodec: codec,
      encodeRequestBody: true,
    });

    const binaryRes = await client.post<{ label: string; at: string; map: Map<string, string> }>("/items", {
      name: "widget",
    });
    expect(receivedHeaders[0]?.Accept).toBe("application/msgpack, application/json");
    expect(receivedHeaders[0]?.["Content-Type"]).toBe("application/msgpack");
    expect(encodedBodies).toHaveLength(1);
    expect(new TextDecoder().decode(encodedBodies[0])).toBe('{"name":"widget"}');
    expect(binaryRes.label).toBe("packed");
    expect(binaryRes.at).toBe("2026-07-01T09:00:00.000Z");
    expect(binaryRes.map).toBeInstanceOf(Map);
    expect(binaryRes.map.get("nestedAt")).toBe("2026-07-01T09:00:00.000Z");

    mode = "json";
    expect(await client.get<{ label: string }>("/items")).toEqual({ label: "json-fallback" });

    const b64Client = createDualTransportClient({
      baseUrl: "https://api.example.com",
      binaryCodec: createTestBinaryCodec({ wireEncoding: "base64" }),
      fetchImpl: async () =>
        new Response(btoa(JSON.stringify({ ok: true, when: "2026-07-01T09:00:00Z" })), {
          status: 200,
          headers: { "Content-Type": "application/msgpack" },
        }),
    });
    expect(await b64Client.get<{ ok: boolean; when: string }>("/b64")).toEqual({
      ok: true,
      when: "2026-07-01T09:00:00.000Z",
    });
  });

  it("handles 204 empty responses, unwrapData, normalizeDates: false, and raw non-JSON bodies", async () => {
    const sentBodies: unknown[] = [];
    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      sentBodies.push(init?.body);
      const url = String(input);
      if (url.endsWith("/empty")) return new Response(null, { status: 204 });
      if (url.endsWith("/envelope")) {
        return new Response(JSON.stringify({ data: { at: "2026-05-01T12:00:00Z" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("ok-text", { status: 200, headers: { "Content-Type": "text/plain" } });
    });

    const client = createDualTransportClient({
      baseUrl: "https://api.example.com",
      fetchImpl,
      normalizeDates: false,
      unwrapData: (payload) =>
        payload && typeof payload === "object" && "data" in payload
          ? (payload as { data: unknown }).data
          : payload,
    });

    expect(await client.delete("/empty")).toBeUndefined();
    expect(await client.get<{ at: string }>("/envelope")).toEqual({ at: "2026-05-01T12:00:00Z" });

    const csvRes = await client.post<string>("/import", "a,b\n1,2", {
      headers: { "Content-Type": "text/csv" },
    });
    expect(csvRes).toBe("ok-text");
    expect(sentBodies[2]).toBe("a,b\n1,2");
  });

  it("observes HTTP Date clock skew and invokes onResponse on both 2xx and error responses", async () => {
    const localNow = Date.parse("2026-06-01T10:00:00.000Z");
    const tracker = createServerClockOffsetTracker({ now: () => localNow, smoothingFactor: 1 });
    const observed: Array<{ status: number; epoch: string | null; method: string; url: string }> = [];

    let call = 0;
    const fetchImpl: typeof fetch = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            Date: "Mon, 01 Jun 2026 10:00:04 GMT",
            "X-Cache-Epoch": "epoch-7",
          },
        });
      }
      return new Response(JSON.stringify({ code: "forbidden", message: "Access denied" }), {
        status: 403,
        headers: {
          "Content-Type": "application/json",
          Date: "Mon, 01 Jun 2026 10:00:06 GMT",
          "X-Cache-Epoch": "epoch-8",
        },
      });
    });

    const client = createDualTransportClient({
      baseUrl: "https://api.example.com",
      fetchImpl,
      now: () => localNow,
      clockSkewTracker: tracker,
      onResponse: (res, meta) => {
        observed.push({
          status: res.status,
          epoch: res.headers.get("x-cache-epoch"),
          method: meta.method,
          url: meta.url,
        });
      },
    });

    await client.get("/health");
    expect(tracker.getOffsetMs()).toBe(4000);

    await expect(client.get("/admin")).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
      message: "Access denied",
    });
    expect(tracker.getOffsetMs()).toBe(6000);
    expect(observed).toEqual([
      { status: 200, epoch: "epoch-7", method: "GET", url: "https://api.example.com/health" },
      { status: 403, epoch: "epoch-8", method: "GET", url: "https://api.example.com/admin" },
    ]);
  });

  it("parses structured errors, Retry-After seconds & HTTP-date, requestId, and cross-realm DualTransportApiError", async () => {
    const nowMs = Date.parse("2026-06-01T10:00:00.000Z");

    expect(parseRetryAfterHeader("45", nowMs)).toBe(45_000);
    expect(parseRetryAfterHeader("Mon, 01 Jun 2026 10:01:30 GMT", nowMs)).toBe(90_000);
    expect(parseRetryAfterHeader("Mon, 01 Jun 2026 09:59:00 GMT", nowMs)).toBe(0);
    expect(parseRetryAfterHeader("invalid", nowMs)).toBeUndefined();
    expect(parseRetryAfterHeader(null, nowMs)).toBeUndefined();

    const client = createDualTransportClient({
      baseUrl: "https://api.example.com",
      now: () => nowMs,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith("/rate-limited")) {
          return new Response(
            JSON.stringify({
              error: { code: "quota_exceeded", message: "Too many requests", details: { limit: 100 } },
            }),
            {
              status: 429,
              statusText: "Too Many Requests",
              headers: {
                "Content-Type": "application/json",
                "Retry-After": "12",
                "X-Request-Id": "req-abc-123",
              },
            }
          );
        }
        if (url.endsWith("/bad-gateway")) {
          return new Response("<html>502 Bad Gateway</html>", {
            status: 502,
            statusText: "Bad Gateway",
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("{broken json", {
          status: 200,
          headers: { "Content-Type": "application/json", "X-Request-Id": "req-corrupt" },
        });
      },
    });

    try {
      await client.get("/rate-limited");
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(DualTransportApiError);
      expect(isDualTransportApiError(err)).toBe(true);
      const apiErr = err as DualTransportApiError;
      expect(apiErr.status).toBe(429);
      expect(apiErr.code).toBe("quota_exceeded");
      expect(apiErr.message).toBe("Too many requests");
      expect(apiErr.details).toEqual({ limit: 100 });
      expect(apiErr.retryAfterMs).toBe(12_000);
      expect(apiErr.requestId).toBe("req-abc-123");
    }

    await expect(client.get("/bad-gateway")).rejects.toMatchObject({ status: 502, code: "server_error" });
    await expect(client.get("/corrupt")).rejects.toMatchObject({
      status: 200,
      code: "decode_error",
      requestId: "req-corrupt",
    });

    const crossRealmErr = Object.assign(new Error("cross-realm"), {
      [Symbol.for("@abeta.dev/core/DualTransportApiError")]: true,
      status: 503,
      code: "unavailable",
    });
    expect(isDualTransportApiError(crossRealmErr)).toBe(true);
    expect(crossRealmErr instanceof DualTransportApiError).toBe(true);

    class CustomApiSubError extends DualTransportApiError {}
    const baseErr = new DualTransportApiError({ status: 400, code: "bad", message: "bad" });
    expect(baseErr instanceof CustomApiSubError).toBe(false);
    expect(new CustomApiSubError({ status: 400, code: "bad", message: "bad" }) instanceof CustomApiSubError).toBe(true);
  });

  it("handles timeoutMs, AbortSignal composition, network errors, Headers inputs, and URL security guards", async () => {
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason ?? Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });

    const timeoutClient = createDualTransportClient({
      baseUrl: "https://api.example.com",
      fetchImpl: hangingFetch,
      timeoutMs: 25,
    });
    await expect(timeoutClient.get("/slow")).rejects.toMatchObject({ status: 408, code: "timeout" });

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(timeoutClient.get("/pre-aborted", { signal: preAborted.signal })).rejects.toMatchObject({
      name: "AbortError",
    });

    const inFlightAc = new AbortController();
    const pending = timeoutClient.get("/cancel-me", { signal: inFlightAc.signal, timeoutMs: 5_000 });
    inFlightAc.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    const offlineClient = createDualTransportClient({
      baseUrl: "https://api.example.com",
      headers: new Headers([["X-From-Headers", "1"]]),
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    await expect(
      offlineClient.get("/offline", { headers: [["X-Tuple", "2"]] })
    ).rejects.toMatchObject({ status: 0, code: "network", message: "Failed to fetch" });

    expect(() => createDualTransportClient({ baseUrl: "javascript:alert(1)" })).toThrow(TypeError);
    await expect(offlineClient.get("//evil.example/steal")).rejects.toMatchObject({ code: "invalid_url" });
    await expect(offlineClient.get("javascript:alert(1)")).rejects.toMatchObject({ code: "invalid_url" });
    await expect(offlineClient.get("https://evil.example/steal")).rejects.toMatchObject({ code: "invalid_url" });

    // Relative baseUrl allows relative paths, preserves #fragment on query append, and REJECTS absolute URLs
    const relFetch = vi.fn(async (input: RequestInfo | URL) =>
      new Response(JSON.stringify({ url: String(input) }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const relClient = createDualTransportClient({
      baseUrl: "/api/",
      getHeaders: () => ({ Authorization: "Bearer super-secret" }),
      fetchImpl: relFetch,
    });
    expect(await relClient.get<{ url: string }>("items?a=1#top", { query: { b: "2" } })).toEqual({
      url: "/api/items?a=1&b=2#top",
    });
    await expect(relClient.get("https://evil.example/steal")).rejects.toMatchObject({ code: "invalid_url" });
    await expect(relClient.get("\\/evil.example/steal")).rejects.toMatchObject({ code: "invalid_url" });
    await expect(relClient.get("/items\r\nInjected: 1")).rejects.toMatchObject({ code: "invalid_url" });
    expect(relFetch).toHaveBeenCalledTimes(1);

    // Reject baseUrl with query/hash/control chars, invalid binaryCodec.mediaType, and CRLF headers
    expect(() => createDualTransportClient({ baseUrl: "https://api.example.com/v1?x=1" })).toThrow(TypeError);
    expect(() => createDualTransportClient({ baseUrl: "https://api.example.com/v1#frag" })).toThrow(TypeError);
    expect(() =>
      createDualTransportClient({ binaryCodec: createTestBinaryCodec({ mediaType: "application/msgpack\r\nX: 1" }) })
    ).toThrow(TypeError);
    await expect(
      relClient.get("/items", { headers: { "X-Bad": "val\r\nInjected: 1" } })
    ).rejects.toMatchObject({ code: "invalid_header" });

    // Prevent Retry-After safe-integer overflow and redact URL secrets from errors
    expect(parseRetryAfterHeader(String(Number.MAX_SAFE_INTEGER), 0)).toBeUndefined();
    const secretErrClient = createDualTransportClient({
      baseUrl: "https://api.example.com",
      fetchImpl: async () => {
        throw new TypeError(
          "fetch failed for https://user:pw@s3.example.com/obj?X-Amz-Signature=topsecret&X-Amz-Security-Token=tok123&ok=1"
        );
      },
    });
    try {
      await secretErrClient.get("/leak-test");
      expect.unreachable("should have thrown");
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain("topsecret");
      expect(msg).not.toContain("tok123");
      expect(msg).not.toContain("user:pw");
      expect(msg).toContain("ok=1");
    }
  });
});
