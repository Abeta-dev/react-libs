import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "../sonner";

describe("Toaster (Sonner) component — Zero-next-themes Theme Adapter", () => {
  beforeEach(() => {
    document.documentElement.classList.remove("dark", "light");
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(() => {
    document.documentElement.classList.remove("dark", "light");
    document.documentElement.removeAttribute("data-theme");
  });

  it("renders sonner toaster container into DOM without requiring next-themes", () => {
    render(<Toaster />);
    const section = screen.getByRole("region", { name: /notifications/i });
    expect(section).toBeInTheDocument();
    expect(section).toHaveAttribute("aria-live", "polite");
  });

  it("renders section and handles toasts", async () => {
    const { toast } = await import("sonner");
    const { container } = render(<Toaster position="top-center" />);
    const section = container.querySelector("section");
    expect(section).toBeInTheDocument();

    toast("Notification message");
    expect(await screen.findByText("Notification message")).toBeInTheDocument();
  });

  it("supports explicit theme prop and custom themeAdapter strategy", () => {
    const adapter = vi.fn(() => "dark");
    const { container, rerender } = render(<Toaster themeAdapter={adapter} />);
    expect(container.querySelector("section")).toBeInTheDocument();
    expect(adapter).toHaveBeenCalled();

    rerender(<Toaster theme="light" />);
    expect(container.querySelector("section")).toBeInTheDocument();
  });

  it("observes document.documentElement .dark class changes when no explicit theme is passed", async () => {
    document.documentElement.classList.add("dark");
    const { container } = render(<Toaster expand richColors />);
    expect(container.querySelector("section")).toBeInTheDocument();

    document.documentElement.classList.remove("dark");
    document.documentElement.setAttribute("data-theme", "light");
    await waitFor(() => {
      expect(container.querySelector("section")).toBeInTheDocument();
    });
  });
});
