import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { Toaster } from "../sonner";

describe("Toaster (Sonner) component (root re-export)", () => {
  beforeEach(() => {
    document.documentElement.classList.remove("dark", "light");
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(() => {
    document.documentElement.classList.remove("dark", "light");
    document.documentElement.removeAttribute("data-theme");
  });

  it("renders sonner toaster container without next-themes", () => {
    render(<Toaster />);
    const section = screen.getByRole("region", { name: /notifications/i });
    expect(section).toBeInTheDocument();
    expect(section).toHaveAttribute("aria-live", "polite");
  });

  it("renders with custom themeAdapter and theme props", () => {
    const adapter = vi.fn(() => "dark");
    const { container } = render(<Toaster themeAdapter={adapter} expand richColors />);
    expect(container.querySelector("section")).toBeInTheDocument();
    expect(adapter).toHaveBeenCalled();
  });
});
