import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import axe from "axe-core";
import { LinkPreviewCard } from "../link-preview-card";

describe("LinkPreviewCard", () => {
  it("renders rich preview card with safe URLs, dismiss touch target, and 0 axe violations", async () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <LinkPreviewCard
        url="https://www.example.com/articles/accessible-ui"
        title="Accessible UI Architecture"
        description="Semantic tokens and keyboard-first interactions."
        siteName="Example Blog"
        imageUrl="https://cdn.example.com/og-cover.png"
        faviconUrl="https://cdn.example.com/favicon.ico"
        onDismiss={onDismiss}
        dismissLabel="Remove preview"
      />
    );

    const anchor = screen.getByRole("link", { name: /Accessible UI Architecture/i });
    expect(anchor).toHaveAttribute("href", "https://www.example.com/articles/accessible-ui");
    expect(anchor).toHaveAttribute("target", "_blank");
    expect(anchor).toHaveAttribute("rel", "noopener noreferrer");

    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute("src", "https://cdn.example.com/og-cover.png");
    expect(images[0]).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(images[1]).toHaveAttribute("src", "https://cdn.example.com/favicon.ico");

    const dismissBtn = screen.getByRole("button", { name: "Remove preview" });
    expect(dismissBtn.className).toContain("min-h-11");
    expect(dismissBtn.className).toContain("min-w-11");
    expect(anchor.contains(dismissBtn)).toBe(false);
    fireEvent.click(dismissBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("falls back gracefully on image and favicon load errors and recovers on new imageUrl", () => {
    const { container, rerender } = render(
      <LinkPreviewCard
        url="https://docs.example.com/spec"
        title="API Spec"
        imageUrl="https://cdn.example.com/broken.png"
        faviconUrl="https://cdn.example.com/broken.ico"
      />
    );

    const imgsBefore = container.querySelectorAll("img");
    expect(imgsBefore).toHaveLength(2);

    fireEvent.error(imgsBefore[0]!);
    fireEvent.error(imgsBefore[1]!);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    // Fallback Globe SVG renders in place of failed favicon
    expect(container.querySelectorAll("svg").length).toBeGreaterThanOrEqual(2);

    rerender(
      <LinkPreviewCard
        url="https://docs.example.com/spec"
        title="API Spec"
        imageUrl="https://cdn.example.com/valid.png"
        faviconUrl="https://cdn.example.com/broken.ico"
      />
    );
    const imgsAfter = container.querySelectorAll("img");
    expect(imgsAfter).toHaveLength(1);
    expect(imgsAfter[0]).toHaveAttribute("src", "https://cdn.example.com/valid.png");
  });

  it("fails closed on unsafe main URL and strips unsafe imageUrl/faviconUrl", () => {
    const { container: blocked } = render(
      <LinkPreviewCard url="javascript:alert(1)" title="Malicious" />
    );
    expect(blocked.firstChild).toBeNull();

    const { container: sanitized } = render(
      <LinkPreviewCard
        url="https://example.com/safe"
        imageUrl="javascript:alert(1)"
        faviconUrl="data:image/svg+xml,<svg/>"
      />
    );
    expect(sanitized.querySelectorAll("img")).toHaveLength(0);
    expect(screen.getByRole("link")).toHaveAttribute("href", "https://example.com/safe");
    expect(sanitized.textContent).toContain("example.com");
  });

  it("renders compact layout with dismiss button and passes axe-core", async () => {
    const { container } = render(
      <LinkPreviewCard
        url="https://example.com/docs"
        title="Compact Guide"
        description="Short summary text"
        imageUrl="https://cdn.example.com/thumb.png"
        compact
        onDismiss={() => {}}
      />
    );

    const card = container.querySelector('[data-slot="link-preview-card"]');
    expect(card).toHaveAttribute("data-compact", "true");
    expect(screen.getByRole("button", { name: "Dismiss link preview" })).toBeInTheDocument();

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("enforces https-only image/favicon sanitization by default via safeImageUrl and preserves noopener noreferrer on _blank", () => {
    const { container, rerender } = render(
      <LinkPreviewCard
        url="https://example.com/article"
        title="Article"
        imageUrl="http://cdn.example.com/insecure.png"
        faviconUrl="https://cdn.example.com/\\bad.ico"
        rel="external"
      />
    );

    // Cleartext http:// image and backslash favicon blocked by default safeImageUrl({ httpsOnly: true })
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(screen.getByRole("link")).toHaveAttribute("rel", "external noopener noreferrer");

    // Explicit opt-in allowHttpImages permits http:// image while still rejecting backslashes
    rerender(
      <LinkPreviewCard
        url="https://example.com/article"
        title="Article"
        imageUrl="http://cdn.example.com/allowed.png"
        faviconUrl="https://cdn.example.com/\\bad.ico"
        allowHttpImages
      />
    );
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toHaveAttribute("src", "http://cdn.example.com/allowed.png");
  });
});
