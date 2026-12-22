import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { extractFirstSafeUrl as coreExtractFirstSafeUrl } from "../index";
import {
  extractFirstSafeUrl,
  useLinkPreviewExtractor,
} from "../hooks/use-link-preview-extractor";
import {
  extractFirstSafeUrl as uiExtractFirstSafeUrl,
  useLinkPreviewExtractor as uiUseLinkPreviewExtractor,
} from "@abeta.dev/ui/hooks";

interface DemoPreview {
  title: string;
  url: string;
}

describe("extractFirstSafeUrl & useLinkPreviewExtractor (@abeta.dev/core)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("re-exports cleanly across @abeta.dev/core, @abeta.dev/core/hooks, and @abeta.dev/ui/hooks", () => {
    expect(coreExtractFirstSafeUrl).toBe(extractFirstSafeUrl);
    expect(uiExtractFirstSafeUrl).toBe(extractFirstSafeUrl);
    expect(uiUseLinkPreviewExtractor).toBe(useLinkPreviewExtractor);
  });

  describe("extractFirstSafeUrl", () => {
    it("extracts bare HTTP(S) URLs, strips trailing punctuation, and preserves balanced parentheses", () => {
      expect(extractFirstSafeUrl("")).toBeNull();
      expect(extractFirstSafeUrl(null)).toBeNull();
      expect(extractFirstSafeUrl(undefined)).toBeNull();
      expect(extractFirstSafeUrl("No links here at all.")).toBeNull();
      expect(extractFirstSafeUrl("Check https://abeta.dev/docs.")).toBe("https://abeta.dev/docs");
      expect(extractFirstSafeUrl("Visit HTTP://EXAMPLE.COM/Path, please!")).toBe("http://example.com/Path");
      expect(
        extractFirstSafeUrl("(see https://en.wikipedia.org/wiki/Type_(biology))")
      ).toBe("https://en.wikipedia.org/wiki/Type_(biology)");
      expect(extractFirstSafeUrl("Read [Guide](https://abeta.dev/guide?a=1&b=2).")).toBe(
        "https://abeta.dev/guide?a=1&b=2"
      );
    });

    it("rejects dangerous schemes, non-boundary prefixes, and credentialed URLs while advancing to safe URLs", () => {
      expect(extractFirstSafeUrl("javascript:alert(1) data:text/html,hi file:///etc/passwd")).toBeNull();
      expect(extractFirstSafeUrl("foohttps://example.com/not-a-boundary")).toBeNull();
      expect(
        extractFirstSafeUrl("bad https://user:secret@example.com/private good https://abeta.dev/ok")
      ).toBe("https://abeta.dev/ok");
      expect(extractFirstSafeUrl("[xss](javascript:alert(1)) and https://safe.example.com/path")).toBe(
        "https://safe.example.com/path"
      );

      // O(N) linear time on 32K trailing closing parens
      const started = performance.now();
      expect(extractFirstSafeUrl(`https://abeta.dev/docs${")".repeat(32_000)}`)).toBe(
        "https://abeta.dev/docs"
      );
      expect(performance.now() - started).toBeLessThan(150);
    });
  });

  it("debounces fetchPreview (default 350ms) and caches resolved previews in bounded LRU memory", async () => {
    const fetchPreview = vi.fn(async (url: string): Promise<DemoPreview> => ({
      title: `Preview for ${url}`,
      url,
    }));

    const { result, rerender } = renderHook(
      ({ text }) =>
        useLinkPreviewExtractor<DemoPreview>({
          text,
          fetchPreview,
          maxCacheEntries: 2,
        }),
      { initialProps: { text: "Check https://a.example.com/1" } }
    );

    expect(result.current.url).toBe("https://a.example.com/1");
    expect(result.current.isLoading).toBe(true);
    expect(fetchPreview).not.toHaveBeenCalled();

    // Still before 350ms debounce
    await act(async () => {
      vi.advanceTimersByTime(349);
      await Promise.resolve();
    });
    expect(fetchPreview).not.toHaveBeenCalled();

    // Hits 350ms -> fires fetchPreview
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.preview).toEqual({
      title: "Preview for https://a.example.com/1",
      url: "https://a.example.com/1",
    });

    // Switch to B and C to fill cache (maxCacheEntries: 2 evicts A)
    rerender({ text: "Check https://b.example.com/2" });
    await act(async () => {
      vi.advanceTimersByTime(350);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(2);

    rerender({ text: "Check https://c.example.com/3" });
    await act(async () => {
      vi.advanceTimersByTime(350);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(3);

    // Return to B (cached -> immediate hit, zero extra fetch)
    rerender({ text: "Back to https://b.example.com/2" });
    expect(fetchPreview).toHaveBeenCalledTimes(3);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.preview?.url).toBe("https://b.example.com/2");

    // Return to A (evicted -> re-fetches after debounce)
    rerender({ text: "Back to https://a.example.com/1" });
    await act(async () => {
      vi.advanceTimersByTime(350);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(4);

    // clearCache forces subsequent refetch
    act(() => {
      result.current.clearCache();
    });
    rerender({ text: "Again https://b.example.com/2" });
    await act(async () => {
      vi.advanceTimersByTime(350);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(5);
  });

  it("keeps a dismissed URL dismissed while surrounding text changes and re-enables when the URL changes", async () => {
    const fetchPreview = vi.fn(async (url: string): Promise<DemoPreview> => ({
      title: `Card ${url}`,
      url,
    }));

    const { result, rerender } = renderHook(
      ({ text }) =>
        useLinkPreviewExtractor<DemoPreview>({
          text,
          fetchPreview,
          debounceMs: 100,
        }),
      { initialProps: { text: "See https://first.example.com/post" } }
    );

    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
    });
    expect(result.current.preview?.url).toBe("https://first.example.com/post");

    // Dismiss active URL
    act(() => {
      result.current.dismiss();
    });
    expect(result.current.isDismissed).toBe(true);
    expect(result.current.preview).toBeNull();

    // Edit text while keeping same URL -> MUST stay dismissed and not refetch
    rerender({ text: "See https://first.example.com/post with extra commentary" });
    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });
    expect(result.current.isDismissed).toBe(true);
    expect(result.current.preview).toBeNull();
    expect(fetchPreview).toHaveBeenCalledTimes(1);

    // Change to a different URL -> clears dismissal without double-fetching
    rerender({ text: "See https://second.example.com/post" });
    expect(result.current.isDismissed).toBe(false);
    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(2);
    expect(result.current.preview?.url).toBe("https://second.example.com/post");

    // Dismiss again, then reset() -> re-shows from cache
    act(() => {
      result.current.dismiss();
    });
    expect(result.current.isDismissed).toBe(true);
    act(() => {
      result.current.reset();
    });
    expect(result.current.isDismissed).toBe(false);
    expect(result.current.preview?.url).toBe("https://second.example.com/post");
  });

  it("aborts in-flight requests cleanly on text change, dismiss, and unmount", async () => {
    const signals: AbortSignal[] = [];
    const fetchPreview = vi.fn(
      (_url: string, signal: AbortSignal) =>
        new Promise<DemoPreview | null>(() => {
          signals.push(signal);
        })
    );

    const { result, rerender, unmount } = renderHook(
      ({ text }) =>
        useLinkPreviewExtractor<DemoPreview>({
          text,
          fetchPreview,
          debounceMs: 0,
        }),
      { initialProps: { text: "https://one.example.com" } }
    );

    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    // Changing URL aborts request #1 and starts request #2
    rerender({ text: "https://two.example.com" });
    expect(signals[0]?.aborted).toBe(true);
    expect(signals).toHaveLength(2);
    expect(signals[1]?.aborted).toBe(false);

    // Dismiss aborts request #2
    act(() => {
      result.current.dismiss();
    });
    expect(signals[1]?.aborted).toBe(true);

    // Start request #3 and unmount -> aborts request #3
    rerender({ text: "https://three.example.com" });
    expect(signals).toHaveLength(3);
    expect(signals[2]?.aborted).toBe(false);
    unmount();
    expect(signals[2]?.aborted).toBe(true);
  });

  it("handles fetch errors, optional cacheErrors, scopeKey resets, enabled: false, and SSR rendering", async () => {
    const onError = vi.fn();
    let shouldFail = true;
    const fetchPreview = vi.fn(async (url: string): Promise<DemoPreview | null> => {
      if (shouldFail) throw new Error("network timeout");
      return { title: "Recovered", url };
    });

    const { result, rerender } = renderHook(
      ({ text, enabled, scopeKey, cacheErrors }) =>
        useLinkPreviewExtractor<DemoPreview>({
          text,
          fetchPreview,
          enabled,
          scopeKey,
          cacheErrors,
          debounceMs: 50,
          onError,
        }),
      {
        initialProps: {
          text: "https://flaky.example.com/item",
          enabled: true,
          scopeKey: "draft-1",
          cacheErrors: false,
        },
      }
    );

    await act(async () => {
      vi.advanceTimersByTime(50);
      await Promise.resolve();
    });
    expect(result.current.error?.message).toBe("network timeout");
    expect(result.current.preview).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);

    // Because cacheErrors is false, changing scopeKey retries and succeeds
    shouldFail = false;
    rerender({
      text: "https://flaky.example.com/item",
      enabled: true,
      scopeKey: "draft-2",
      cacheErrors: false,
    });
    await act(async () => {
      vi.advanceTimersByTime(50);
      await Promise.resolve();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.preview?.title).toBe("Recovered");

    // enabled: false hides url and preview immediately
    rerender({
      text: "https://flaky.example.com/item",
      enabled: false,
      scopeKey: "draft-2",
      cacheErrors: false,
    });
    expect(result.current.url).toBeNull();
    expect(result.current.preview).toBeNull();

    // cacheErrors: true negatively caches errors
    shouldFail = true;
    rerender({
      text: "https://always-404.example.com/item",
      enabled: true,
      scopeKey: "draft-3",
      cacheErrors: true,
    });
    await act(async () => {
      vi.advanceTimersByTime(50);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(3);

    rerender({
      text: "https://always-404.example.com/item",
      enabled: true,
      scopeKey: "draft-4",
      cacheErrors: true,
    });
    await act(async () => {
      vi.advanceTimersByTime(50);
      await Promise.resolve();
    });
    expect(fetchPreview).toHaveBeenCalledTimes(3);

    function SsrHarness() {
      const lp = useLinkPreviewExtractor<DemoPreview>({
        text: "Look at https://abeta.dev/docs",
        fetchPreview: async () => null,
      });
      return <div data-url={lp.url ?? ""}>{String(lp.isLoading)}</div>;
    }
    const html = renderToString(<SsrHarness />);
    expect(html).toContain('data-url="https://abeta.dev/docs"');
  });

  it("clamps debounceMs to 32-bit max and aborts/retries cleanly on reset()", async () => {
    let attempt = 0;
    const fetchPreview = vi.fn((url: string) => {
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error("boom"));
      return Promise.resolve({ title: "Retried", url });
    });

    const { result } = renderHook(() =>
      useLinkPreviewExtractor<DemoPreview>({
        text: "https://retry.example.com/p",
        fetchPreview,
        debounceMs: 0,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.error?.message).toBe("boom");

    await act(async () => {
      result.current.reset();
      await Promise.resolve();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.preview?.title).toBe("Retried");

    // In-flight request is aborted when reset() is called mid-flight
    let inFlightSignal: AbortSignal | undefined;
    const hangingFetch = vi.fn(
      (_url: string, signal: AbortSignal) =>
        new Promise<DemoPreview | null>(() => {
          inFlightSignal = signal;
        })
    );
    const { result: r2 } = renderHook(() =>
      useLinkPreviewExtractor<DemoPreview>({
        text: "https://hang.example.com/p",
        fetchPreview: hangingFetch,
        debounceMs: 0,
      })
    );
    expect(inFlightSignal?.aborted).toBe(false);
    const firstSignal = inFlightSignal;
    act(() => {
      r2.current.reset();
    });
    expect(firstSignal?.aborted).toBe(true);

    // 32-bit overflow clamp: debounceMs > 2^31 - 1 must NOT fire in 1ms
    const slowFetch = vi.fn(async () => null);
    renderHook(() =>
      useLinkPreviewExtractor<DemoPreview>({
        text: "https://clamp.example.com/p",
        fetchPreview: slowFetch,
        debounceMs: 3_000_000_000,
      })
    );
    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });
    expect(slowFetch).not.toHaveBeenCalled();
  });
});
