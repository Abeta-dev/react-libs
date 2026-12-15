import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import axe from "axe-core";
import { RagBadge } from "../data-display/rag-badge";
import { ExpiryAlertStrip, type ExpiryAlertItem } from "../feedback/expiry-alert-strip";

describe("RagBadge", () => {
  it("renders all 5 WCAG 2.2 AA tones, respects overrides/explicit tone, and omits role='status'", async () => {
    const { container } = render(
      <div>
        <RagBadge status="verified" />
        <RagBadge status="expiring_soon" />
        <RagBadge status="expired" />
        <RagBadge status="in_progress" label="Deploying" />
        <RagBadge status="draft" />
        <RagBadge status="canary_stage" overrides={{ canary_stage: "info" }} label="Canary" />
        <RagBadge status="expired" tone="green" showDot={false} label="Forced Green" />
      </div>
    );

    const badges = container.querySelectorAll('[data-slot="rag-badge"]');
    expect(badges).toHaveLength(7);

    expect(badges[0]).toHaveAttribute("data-tone", "green");
    expect(badges[0]).toHaveTextContent("Verified");
    expect(badges[0]).not.toHaveAttribute("role");

    expect(badges[1]).toHaveAttribute("data-tone", "amber");
    expect(badges[1]).toHaveTextContent("Expiring Soon");

    expect(badges[2]).toHaveAttribute("data-tone", "red");
    expect(badges[2]).toHaveTextContent("Expired");

    expect(badges[3]).toHaveAttribute("data-tone", "info");
    expect(badges[3]).toHaveTextContent("Deploying");

    expect(badges[4]).toHaveAttribute("data-tone", "neutral");
    expect(badges[4]).toHaveTextContent("Draft");

    expect(badges[5]).toHaveAttribute("data-tone", "info");
    expect(badges[5]).toHaveTextContent("Canary");

    expect(badges[6]).toHaveAttribute("data-tone", "green");
    expect(badges[6]?.querySelector('[data-slot="rag-badge-dot"]')).toBeNull();
    expect(badges[0]?.querySelector('[data-slot="rag-badge-dot"]')).toHaveAttribute(
      "aria-hidden",
      "true"
    );

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });

  it("forwards ref to the root span and uses WCAG 1.4.11 >=3:1 indicator tokens", () => {
    const ref = React.createRef<HTMLSpanElement>();
    render(<RagBadge ref={ref} status="expired" className="custom-pill" />);
    expect(ref.current).toBeInstanceOf(HTMLSpanElement);
    expect(ref.current?.className).toContain("custom-pill");
    expect(ref.current?.className).toContain("text-red-950");
    expect(ref.current?.querySelector('[data-slot="rag-badge-dot"]')?.className).toContain(
      "bg-red-600"
    );
  });
});

describe("ExpiryAlertStrip", () => {
  const fixedNow = new Date("2026-06-15T00:00:00Z");

  const items: ExpiryAlertItem[] = [
    {
      id: "healthy-1",
      label: "Compute Reservation",
      subtitle: "Region West",
      expiresAt: "2026-09-15T00:00:00Z",
    },
    {
      id: "expired-1",
      label: "TLS Certificate",
      subtitle: "Gateway Edge",
      expiresAt: "2026-06-12T00:00:00Z",
    },
    {
      id: "critical-1",
      label: "Signing Key",
      expiresAt: "2026-06-18T00:00:00Z",
    },
    {
      id: "pending-1",
      label: "Unscheduled Rotation",
      expiresAt: null,
    },
    {
      id: "warning-1",
      label: "Compliance Attestation",
      expiresAt: "2026-06-30T00:00:00Z",
    },
  ];

  it("sorts items soonest-first by urgency, renders accessible progressbars, and handles clicks", async () => {
    const onItemClick = vi.fn();
    const { container } = render(
      <ExpiryAlertStrip
        title="Renewal Watchlist"
        items={items}
        now={fixedNow}
        onItemClick={onItemClick}
      />
    );

    const rows = container.querySelectorAll('[data-slot="expiry-alert-item"]');
    expect(rows).toHaveLength(5);
    expect(Array.from(rows).map((el) => el.getAttribute("data-urgency"))).toEqual([
      "expired",
      "critical",
      "warning",
      "ok",
      "pending",
    ]);

    const progressBars = screen.getAllByRole("progressbar");
    expect(progressBars).toHaveLength(5);
    expect(progressBars[0]).toHaveAttribute("aria-valuenow", "0");
    expect(progressBars[0]).toHaveAttribute("aria-valuemin", "0");
    expect(progressBars[0]).toHaveAttribute("aria-valuemax", "100");
    expect(progressBars[1]).toHaveAttribute("aria-valuenow", "10");
    expect(progressBars[2]).toHaveAttribute("aria-valuenow", "50");
    expect(progressBars[3]).toHaveAttribute("aria-valuenow", "100");

    expect(screen.getByText("Expired 3d ago")).toBeInTheDocument();
    expect(screen.getByText("3d left")).toBeInTheDocument();
    expect(screen.getByText("15d left")).toBeInTheDocument();

    const firstButton = screen.getByRole("button", { name: /TLS Certificate/i });
    expect(firstButton.className).toContain("min-h-[44px]");
    fireEvent.click(firstButton);
    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(onItemClick.mock.calls[0]?.[0]?.id).toBe("expired-1");

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });

  it("supports compact mode, maxVisible truncation, custom i18n labels, and empty state", async () => {
    const { container, rerender } = render(
      <ExpiryAlertStrip
        items={items}
        now={fixedNow}
        compact
        maxVisible={2}
        labels={{
          regionLabel: "SLA tracker",
          expiredText: (d) => `Overdue ${d} days`,
          daysLeftText: (d) => `${d} days remaining`,
          moreText: (n) => `${n} additional items`,
          statusLabels: { expired: "Overdue", critical: "Urgent" },
        }}
      />
    );

    expect(screen.getByRole("region", { name: "SLA tracker" })).toHaveAttribute(
      "data-compact",
      "true"
    );
    expect(screen.getAllByRole("progressbar")).toHaveLength(2);
    expect(screen.getByText("Overdue 3 days")).toBeInTheDocument();
    expect(screen.getByText("3 days remaining")).toBeInTheDocument();
    expect(screen.getByText("3 additional items")).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);

    rerender(<ExpiryAlertStrip items={[]} now={fixedNow} emptyText="Nothing due soon." />);
    expect(screen.getByText("Nothing due soon.")).toBeInTheDocument();
    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
  });

  it("evaluates items safely on the client when now is omitted or invalid and forwards ref with live-region summary", async () => {
    const future = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const ref = React.createRef<HTMLElement>();
    const { container } = render(
      <ExpiryAlertStrip
        ref={ref}
        now="not-a-valid-date"
        items={[
          {
            id: "dyn-b",
            label: "Rolling Token B",
            expiresAt: future,
            action: (
              <button type="button" className="min-h-[44px] min-w-[44px] px-2">
                Renew
              </button>
            ),
          },
          { id: "dyn-a", label: "Expired Secret", expiresAt: "2020-01-01T00:00:00Z" },
        ]}
        onItemClick={vi.fn()}
      />
    );
    expect(ref.current).toBeInstanceOf(HTMLElement);
    expect(screen.getByText("Rolling Token B")).toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(2);
    const liveSummary = screen.getByRole("status");
    expect(liveSummary).toHaveAttribute("aria-live", "polite");
    expect(liveSummary.textContent).toContain("1 expired");

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });
});
