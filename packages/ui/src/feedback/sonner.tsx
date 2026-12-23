"use client";

import * as React from "react";
import { Toaster as Sonner } from "sonner";
import { cn } from "../lib/utils";

export type SonnerTheme = "light" | "dark" | "system";

export interface ToasterProps extends Omit<React.ComponentProps<typeof Sonner>, "theme"> {
  /**
   * Explicit theme override (`"light" | "dark" | "system"`).
   * When omitted, `Toaster` observes `<html class="dark">` and `data-theme`
   * attributes post-mount without requiring `next-themes`.
   */
  theme?: SonnerTheme | undefined;
  /**
   * Optional theme strategy adapter for host theme providers (e.g. `next-themes`
   * or custom app theme contexts) without statically bundling `next-themes`.
   */
  themeAdapter?: (() => string | undefined) | undefined;
}

function normalizeTheme(value: string | undefined): SonnerTheme {
  if (value === "dark" || value === "light" || value === "system") {
    return value;
  }
  return "system";
}

function readDomTheme(): SonnerTheme {
  if (typeof document === "undefined") {
    return "system";
  }
  const root = document.documentElement;
  const dataTheme = root.getAttribute("data-theme")?.toLowerCase();
  if (dataTheme === "dark" || dataTheme === "light") {
    return dataTheme;
  }
  if (root.classList.contains("dark")) {
    return "dark";
  }
  if (root.classList.contains("light")) {
    return "light";
  }
  return "system";
}

function resolveToasterTheme(
  theme: SonnerTheme | undefined,
  themeAdapter: (() => string | undefined) | undefined,
  domTheme: SonnerTheme
): SonnerTheme {
  if (theme !== undefined) {
    return normalizeTheme(theme);
  }
  if (themeAdapter !== undefined) {
    return normalizeTheme(themeAdapter());
  }
  return domTheme;
}

const DEFAULT_TOAST_CLASS_NAMES = {
  toast:
    "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
  description: "group-[.toast]:text-muted-foreground",
  actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
  cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
} as const;

const Toaster = ({ theme, themeAdapter, className, toastOptions, ...props }: ToasterProps) => {
  // Deterministic SSR/hydration-safe default; DOM theme syncs post-mount.
  const [domTheme, setDomTheme] = React.useState<SonnerTheme>("system");

  React.useEffect(() => {
    if (theme !== undefined || themeAdapter !== undefined) {
      return;
    }
    if (typeof document === "undefined") {
      return;
    }

    const syncTheme = () => {
      setDomTheme(readDomTheme());
    };
    syncTheme();

    if (typeof MutationObserver === "undefined") {
      return;
    }
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => observer.disconnect();
  }, [theme, themeAdapter]);

  const resolvedTheme = resolveToasterTheme(theme, themeAdapter, domTheme);
  const mergedToastOptions: ToasterProps["toastOptions"] = {
    ...toastOptions,
    classNames: {
      ...toastOptions?.classNames,
      toast: cn(DEFAULT_TOAST_CLASS_NAMES.toast, toastOptions?.classNames?.toast),
      description: cn(DEFAULT_TOAST_CLASS_NAMES.description, toastOptions?.classNames?.description),
      actionButton: cn(DEFAULT_TOAST_CLASS_NAMES.actionButton, toastOptions?.classNames?.actionButton),
      cancelButton: cn(DEFAULT_TOAST_CLASS_NAMES.cancelButton, toastOptions?.classNames?.cancelButton),
    },
  };

  return (
    <Sonner
      theme={resolvedTheme}
      className={cn("toaster group", className)}
      toastOptions={mergedToastOptions}
      {...props}
    />
  );
};

export {
  Toaster,
  Toaster as SonnerToaster,
  Toaster as Sonner,
  type ToasterProps as SonnerToasterProps,
};
