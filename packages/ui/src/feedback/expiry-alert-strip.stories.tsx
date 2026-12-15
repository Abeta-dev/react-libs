import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";
import { ExpiryAlertStrip, type ExpiryAlertItem } from "./expiry-alert-strip";

const DEMO_NOW = new Date("2026-06-15T12:00:00Z");

const SAMPLE_ITEMS: ExpiryAlertItem[] = [
  {
    id: "cert-edge",
    label: "TLS Certificate — api.example.com",
    subtitle: "Edge Gateway • Auto-renewal disabled",
    expiresAt: "2026-06-12T12:00:00Z",
  },
  {
    id: "key-signing",
    label: "JWT Signing Key Rotation",
    subtitle: "Auth Service • 90-day policy",
    startedAt: "2026-03-21T12:00:00Z",
    expiresAt: "2026-06-19T12:00:00Z",
  },
  {
    id: "audit-soc2",
    label: "SOC 2 Type II Attestation",
    subtitle: "Security Compliance • Annual renewal",
    startedAt: "2025-07-03T12:00:00Z",
    expiresAt: "2026-07-03T12:00:00Z",
  },
  {
    id: "quota-region",
    label: "Primary Cloud Compute Reservation",
    subtitle: "Infrastructure • 1-year term",
    startedAt: "2025-10-01T12:00:00Z",
    expiresAt: "2026-10-01T12:00:00Z",
  },
  {
    id: "secret-webhook",
    label: "Webhook HMAC Secret",
    subtitle: "Awaiting schedule",
    expiresAt: null,
  },
];

const meta = {
  title: "Core UI Primitives/Feedback & States/ExpiryAlertStrip",
  component: ExpiryAlertStrip,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Accessible expiry, certificate, and SLA progress tracker strip powered by " +
          "`evaluateExpiryItem` and `RagBadge`. Accepts a deterministic `now` clock for SSR " +
          "hydration safety and full `labels` overrides for i18n.",
      },
    },
  },
} satisfies Meta<typeof ExpiryAlertStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    title: "Upcoming Renewals & SLAs",
    items: SAMPLE_ITEMS,
    now: DEMO_NOW,
    onItemClick: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const bars = canvas.getAllByRole("progressbar");
    await expect(bars).toHaveLength(5);
    await expect(canvas.getByText("Expired 3d ago")).toBeInTheDocument();
    await expect(canvas.getByText("4d left")).toBeInTheDocument();
    const firstBtn = canvas.getByRole("button", { name: /TLS Certificate/i });
    await userEvent.click(firstBtn);
    await expect(args.onItemClick).toHaveBeenCalledTimes(1);
  },
};

export const CompactWithLimit: Story = {
  args: {
    title: "Critical Watchlist",
    items: SAMPLE_ITEMS,
    now: DEMO_NOW,
    compact: true,
    maxVisible: 3,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole("progressbar")).toHaveLength(3);
    await expect(canvas.getByText("+2 more")).toBeInTheDocument();
  },
};

export const EmptyState: Story = {
  args: {
    title: "Upcoming Renewals",
    items: [],
    now: DEMO_NOW,
    emptyText: "No expiring certificates or SLAs in the next 30 days.",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText("No expiring certificates or SLAs in the next 30 days.")
    ).toBeInTheDocument();
  },
};
