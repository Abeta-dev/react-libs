import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, renderHook, act, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { useReverseScrollAnchor } from "../hooks/use-reverse-scroll-anchor";
import { useReverseScrollAnchor as uiUseReverseScrollAnchor } from "@abeta.dev/ui/hooks";

function setScrollMetrics(
  el: HTMLElement,
  metrics: { scrollHeight: number; clientHeight: number; scrollTop: number }
): void {
  Object.defineProperty(el, "scrollHeight", { value: metrics.scrollHeight, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: metrics.clientHeight, configurable: true });
  el.scrollTop = metrics.scrollTop;
}

describe("useReverseScrollAnchor (@abeta.dev/core/hooks)", () => {
  it("is re-exported transparently from @abeta.dev/ui/hooks", () => {
    expect(uiUseReverseScrollAnchor).toBe(useReverseScrollAnchor);
  });

  it("preserves scroll position imperatively via captureBeforePrepend() and restoreAfterPrepend()", () => {
    const container = document.createElement("div");
    setScrollMetrics(container, { scrollHeight: 1000, clientHeight: 500, scrollTop: 40 });
    const externalRef = { current: container };

    const { result } = renderHook(() => useReverseScrollAnchor({ containerRef: externalRef }));

    let snap: { scrollHeight: number; scrollTop: number } | null = null;
    act(() => {
      snap = result.current.captureBeforePrepend();
    });
    expect(snap).toEqual({ scrollHeight: 1000, scrollTop: 40 });

    // Older page prepended -> scrollHeight grows by +750px
    setScrollMetrics(container, { scrollHeight: 1750, clientHeight: 500, scrollTop: 40 });

    let delta = 0;
    act(() => {
      delta = result.current.restoreAfterPrepend();
    });
    expect(delta).toBe(750);
    expect(container.scrollTop).toBe(790);

    // Second call is a no-op because snapshot was cleared
    act(() => {
      delta = result.current.restoreAfterPrepend();
    });
    expect(delta).toBe(0);
    expect(container.scrollTop).toBe(790);
  });

  it("restores scrollTop automatically inside useLayoutEffect when prependKey changes without consuming snapshot during intermediate renders", () => {
    const container = document.createElement("div");
    setScrollMetrics(container, { scrollHeight: 800, clientHeight: 400, scrollTop: 25 });
    const externalRef = { current: container };

    const { result, rerender } = renderHook(
      ({ oldestId, loadingOlder }) => {
        const anchor = useReverseScrollAnchor({
          containerRef: externalRef,
          prependKey: oldestId,
        });
        return { ...anchor, loadingOlder };
      },
      { initialProps: { oldestId: "msg-31", loadingOlder: false } }
    );

    act(() => {
      result.current.captureBeforePrepend();
    });

    // Intermediate spinner state change (oldestId unchanged) must NOT consume snapshot
    rerender({ oldestId: "msg-31", loadingOlder: true });
    expect(container.scrollTop).toBe(25);

    // Prepend commits: DOM grows by +600px and prependKey changes to "msg-1"
    setScrollMetrics(container, { scrollHeight: 1400, clientHeight: 400, scrollTop: 25 });
    rerender({ oldestId: "msg-1", loadingOlder: false });
    expect(container.scrollTop).toBe(625);
  });

  it("restores scrollTop automatically inside useLayoutEffect when prependKey is omitted and scrollHeight changes", () => {
    const container = document.createElement("div");
    setScrollMetrics(container, { scrollHeight: 600, clientHeight: 400, scrollTop: 15 });
    const externalRef = { current: container };

    const { result, rerender } = renderHook(
      ({ count }) => {
        const anchor = useReverseScrollAnchor({ containerRef: externalRef });
        return { anchor, count };
      },
      { initialProps: { count: 10 } }
    );

    act(() => {
      result.current.anchor.captureBeforePrepend();
    });

    setScrollMetrics(container, { scrollHeight: 1100, clientHeight: 400, scrollTop: 15 });
    rerender({ count: 20 });
    expect(container.scrollTop).toBe(515);

    // clearPrependSnapshot cancels pending adjustment
    act(() => {
      result.current.anchor.captureBeforePrepend();
      result.current.anchor.clearPrependSnapshot();
    });
    setScrollMetrics(container, { scrollHeight: 1500, clientHeight: 400, scrollTop: 515 });
    rerender({ count: 30 });
    expect(container.scrollTop).toBe(515);
  });

  it("tracks isNearBottom on scroll, notifies onNearBottomChange, and supports scrollToBottom() auto and smooth", () => {
    const onNearBottomChange = vi.fn();

    function FeedHarness() {
      const { scrollRef, isNearBottom, scrollToBottom } = useReverseScrollAnchor<HTMLDivElement>({
        nearBottomThreshold: 100,
        onNearBottomChange,
      });
      return (
        <div>
          <div data-testid="scroller" ref={scrollRef} />
          <span data-testid="near-bottom">{String(isNearBottom)}</span>
          <button type="button" onClick={() => scrollToBottom("auto")}>
            Jump
          </button>
          <button type="button" onClick={() => scrollToBottom("smooth")}>
            Smooth
          </button>
        </div>
      );
    }

    const { getByTestId, getByText } = render(<FeedHarness />);
    const scroller = getByTestId("scroller") as HTMLDivElement;

    // Start scrolled up (distance from bottom = 1000 - 200 - 400 = 400 > 100)
    setScrollMetrics(scroller, { scrollHeight: 1000, clientHeight: 400, scrollTop: 200 });
    fireEvent.scroll(scroller);
    expect(getByTestId("near-bottom").textContent).toBe("false");
    expect(onNearBottomChange).toHaveBeenCalledWith(false);

    // Scroll close to bottom (distance = 1000 - 520 - 400 = 80 <= 100)
    scroller.scrollTop = 520;
    fireEvent.scroll(scroller);
    expect(getByTestId("near-bottom").textContent).toBe("true");
    expect(onNearBottomChange).toHaveBeenCalledWith(true);

    // Scroll away, then call scrollToBottom("auto")
    scroller.scrollTop = 50;
    fireEvent.scroll(scroller);
    expect(getByTestId("near-bottom").textContent).toBe("false");

    fireEvent.click(getByText("Jump"));
    expect(scroller.scrollTop).toBe(600);
    expect(getByTestId("near-bottom").textContent).toBe("true");

    // Smooth scroll delegates to Element.scrollTo when implemented
    const scrollToSpy = vi.fn();
    scroller.scrollTo = scrollToSpy;
    fireEvent.click(getByText("Smooth"));
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 600, behavior: "smooth" });
  });

  it("renders deterministically under SSR without accessing window or DOM APIs", () => {
    function SsrFeed() {
      const { containerRef, isNearBottom } = useReverseScrollAnchor<HTMLDivElement>({
        initialNearBottom: false,
      });
      return (
        <div ref={containerRef} data-near-bottom={String(isNearBottom)}>
          Timeline
        </div>
      );
    }
    const html = renderToString(<SsrFeed />);
    expect(html).toContain('data-near-bottom="false"');
  });
});
