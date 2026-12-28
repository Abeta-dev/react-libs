import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { UpiQrCard, type UpiQrEngine } from "../react/index";
import { UpiQrCard as LeafUpiQrCard } from "../upi-qr/index";

describe("UpiQrCard Component (SSR, Injectable Engine & Leaf Export)", () => {
  it("renders empty state placeholder when UPI ID is invalid or empty", () => {
    const html = renderToString(<UpiQrCard upiId="" />);
    expect(html).toContain("Enter a valid UPI VPA");
  });

  it("renders standee with merchant title and UPI VPA", () => {
    const html = renderToString(
      <UpiQrCard
        upiId="academy@okhdfcbank"
        payeeName="Bright Future Academy"
        amount={3500}
      />
    );

    expect(html).toContain("Bright Future Academy");
    expect(html).toContain("₹3,500");
    expect(html).toContain("academy@okhdfcbank");
    expect(html).toContain("NPCI UPI");
    expect(html).toContain("Download Counter Standee");
  });

  it("renders in compact mode without standee frame", () => {
    const html = renderToString(
      <UpiQrCard
        upiId="store@paytm"
        payeeName="Campus Store"
        showStandee={false}
      />
    );

    expect(html).not.toContain("Download Counter Standee");
    expect(html).not.toContain("Merchant VPA");
  });

  it("renders validated PNG <img> without dangerouslySetInnerHTML XSS and invokes onDownloadReady", async () => {
    const onDownloadReady = vi.fn();
    const fakeEngine: UpiQrEngine = {
      toString: vi.fn(async () => '<svg onload="alert(1)"><script>window.__xss=1</script></svg>'),
      toDataURL: vi.fn(async () => "data:image/png;base64,QUJD"),
    };

    const { container, getByRole } = render(
      <UpiQrCard
        upiId="vendor@icici"
        payeeName="Abeta Vendor"
        amount={1500}
        qrEngine={fakeEngine}
        onDownloadReady={onDownloadReady}
      />
    );

    await waitFor(() => {
      const img = getByRole("img", { name: "UPI QR Code for Abeta Vendor" }) as HTMLImageElement;
      expect(img.tagName).toBe("IMG");
      expect(img.src).toBe("data:image/png;base64,QUJD");
    });
    expect(fakeEngine.toString).not.toHaveBeenCalled();
    expect(container.querySelector("script")).toBeNull();
    expect(onDownloadReady).toHaveBeenCalledWith("data:image/png;base64,QUJD");
  });

  it("rejects non-PNG data URLs, renders clean i18n user-facing fallback, and guards rejected clipboard writes", async () => {
    const onDownloadReady = vi.fn();
    const evilEngine: UpiQrEngine = {
      toDataURL: vi.fn(async () => "javascript:alert(1)"),
    };

    const { getByRole, getByText, queryByText } = render(
      <UpiQrCard
        upiId="fallback@upi"
        payeeName="Fallback Merchant"
        qrEngine={evilEngine}
        onDownloadReady={onDownloadReady}
        labels={{
          unavailableTitle: "QR code unavailable",
          unavailableMessage: "Use the UPI ID below to complete payment.",
        }}
      />
    );

    await waitFor(() => {
      expect(getByRole("status").textContent).toContain("QR code unavailable");
      expect(getByRole("status").textContent).toContain("Use the UPI ID below to complete payment.");
    });
    expect(queryByText(/Install optional peer/i)).toBeNull();
    expect(queryByText(/@abeta\.dev\/india\/upi-qr/i)).toBeNull();
    expect(onDownloadReady).not.toHaveBeenCalled();
    expect(getByRole("button", { name: /Download Counter Standee/i })).toBeDisabled();
    expect(getByText("fallback@upi")).toBeTruthy();

    // Clipboard write rejection must NOT falsely toggle copied state or cause unhandled rejection
    const origClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    try {
      const copyBtn = getByRole("button", { name: "Copy UPI VPA" });
      fireEvent.click(copyBtn);
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith("fallback@upi");
      });
      expect(getByRole("button", { name: "Copy UPI VPA" })).toBeTruthy();
    } finally {
      if (origClipboard) Object.defineProperty(navigator, "clipboard", origClipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("renders default clean user-facing fallback (no developer install instructions) when qrEngine throws", async () => {
    const failingEngine: UpiQrEngine = {
      toDataURL: vi.fn(async () => {
        throw new Error("qrcode unavailable");
      }),
    };

    const { getByRole, queryByText } = render(
      <UpiQrCard
        upiId="merchant@upi"
        payeeName="Fallback Store"
        qrEngine={failingEngine}
      />
    );

    await waitFor(() => {
      expect(getByRole("status").textContent).toContain("QR preview unavailable");
      expect(getByRole("status").textContent).toContain("Pay directly using the UPI ID shown below.");
    });
    expect(queryByText(/Install optional peer/i)).toBeNull();
  });

  it("exports static-qrcode-bound UpiQrCard from dedicated @abeta.dev/india/upi-qr leaf", async () => {
    const { getByRole } = render(
      <LeafUpiQrCard upiId="leaf@okhdfcbank" payeeName="Leaf Merchant" showStandee={false} />
    );
    await waitFor(() => {
      const img = getByRole("img", { name: "UPI QR Code for Leaf Merchant" }) as HTMLImageElement;
      expect(img.tagName).toBe("IMG");
      expect(img.src.startsWith("data:image/png;base64,")).toBe(true);
    });
  });

  it("keeps QR generation stable when inline onDownloadReady changes and guards non-finite amount", async () => {
    const toDataURL = vi.fn(async () => "data:image/png;base64,QUJD");
    const engine: UpiQrEngine = { toDataURL };
    const calls: string[] = [];

    const { rerender, getByRole, queryByText } = render(
      <UpiQrCard
        upiId="stable@okicici"
        payeeName="Stable Store"
        amount={Number.POSITIVE_INFINITY}
        qrEngine={engine}
        onDownloadReady={(u) => calls.push(`v1:${u}`)}
      />
    );

    await waitFor(() => {
      expect(getByRole("img", { name: "UPI QR Code for Stable Store" })).toBeTruthy();
    });
    expect(toDataURL).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["v1:data:image/png;base64,QUJD"]);
    expect(queryByText(/∞/)).toBeNull();

    // Passing a brand-new inline onDownloadReady callback must NOT re-trigger QR generation
    rerender(
      <UpiQrCard
        upiId="stable@okicici"
        payeeName="Stable Store"
        amount={Number.POSITIVE_INFINITY}
        qrEngine={engine}
        onDownloadReady={(u) => calls.push(`v2:${u}`)}
      />
    );
    await Promise.resolve();
    expect(toDataURL).toHaveBeenCalledTimes(1);
  });

  it("renders an accessible invalid-amount alert without hanging in Generating QR or emitting an open-amount QR when amount < 0.01", async () => {
    for (const badAmount of [0, -5, 0.005]) {
      const toDataURL = vi.fn(async () => "data:image/png;base64,QUJD");
      const { getByRole, queryByText, unmount } = render(
        <UpiQrCard
          upiId="merchant@okaxis"
          payeeName="Apex Store"
          amount={badAmount}
          qrEngine={{ toDataURL }}
        />
      );

      expect(getByRole("alert").textContent).toContain("at least ₹0.01");
      expect(queryByText("Generating QR...")).toBeNull();
      expect(queryByText("Scan & Pay with Any UPI App")).toBeNull();
      await Promise.resolve();
      expect(toDataURL).not.toHaveBeenCalled();
      unmount();
    }
  });
});
