import { describe, it, expect, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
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

  it("renders live SVG and invokes onDownloadReady via injected qrEngine", async () => {
    const onDownloadReady = vi.fn();
    const fakeEngine: UpiQrEngine = {
      toString: vi.fn(async () => '<svg data-testid="mock-qr"><rect /></svg>'),
      toDataURL: vi.fn(async () => "data:image/png;base64,QUJD"),
    };

    const { getByRole } = render(
      <UpiQrCard
        upiId="vendor@icici"
        payeeName="Abeta Vendor"
        amount={1500}
        qrEngine={fakeEngine}
        onDownloadReady={onDownloadReady}
      />
    );

    await waitFor(() => {
      expect(getByRole("img", { name: "UPI QR Code for Abeta Vendor" })).toBeTruthy();
    });
    expect(onDownloadReady).toHaveBeenCalledWith("data:image/png;base64,QUJD");
  });

  it("renders graceful accessible fallback when qrEngine fails without crashing", async () => {
    const failingEngine: UpiQrEngine = {
      toString: vi.fn(async () => {
        throw new Error("qrcode unavailable");
      }),
      toDataURL: vi.fn(async () => {
        throw new Error("qrcode unavailable");
      }),
    };

    const { getByRole, getByText } = render(
      <UpiQrCard
        upiId="fallback@upi"
        payeeName="Fallback Merchant"
        qrEngine={failingEngine}
      />
    );

    await waitFor(() => {
      expect(getByRole("status").textContent).toContain("QR preview unavailable");
    });
    expect(getByText("fallback@upi")).toBeTruthy();
  });

  it("exports static-qrcode-bound UpiQrCard from dedicated @abeta.dev/india/upi-qr leaf", async () => {
    const { getByRole } = render(
      <LeafUpiQrCard upiId="leaf@okhdfcbank" payeeName="Leaf Merchant" showStandee={false} />
    );
    await waitFor(() => {
      expect(getByRole("img", { name: "UPI QR Code for Leaf Merchant" })).toBeTruthy();
    });
  });
});
