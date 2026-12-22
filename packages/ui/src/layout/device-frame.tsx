"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export type DeviceFrameVariant = "phone" | "tablet";
export type DeviceFrameOrientation = "portrait" | "landscape";

export interface DeviceFrameProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
  /** Preview content rendered inside the device viewport. */
  children: React.ReactNode;
  /** Device bezel form factor (`"phone"` or `"tablet"`). Default: `"phone"`. */
  variant?: DeviceFrameVariant | undefined;
  /** Frame orientation (`"portrait"` or `"landscape"`). Default: `"portrait"`. */
  orientation?: DeviceFrameOrientation | undefined;
  /** Optional visible caption rendered at the top of the screen chrome and used as default accessible label. */
  title?: string | undefined;
  /** Accessible landmark name (`aria-label`). Falls back to `title` or `"Phone preview"` / `"Tablet preview"`. */
  ariaLabel?: string | undefined;
  /** Show minimalist decorative device status bar chrome (clock, notch/speaker, indicator). Default: `true`. */
  showStatusBar?: boolean | undefined;
  /** Deterministic label displayed in the decorative status bar clock slot (default: `"9:41"`). */
  statusBarTime?: string | undefined;
  /** Optional trailing slot rendered in the decorative status bar. */
  statusBarTrailing?: React.ReactNode | undefined;
  /** Additional classes applied to the inner viewport container. */
  viewportClassName?: string | undefined;
  /** Whether the inner viewport scrolls vertically (`overflow-y-auto`). Default: `true`. */
  scrollable?: boolean | undefined;
}

function getFrameDimensionClasses(
  variant: DeviceFrameVariant,
  orientation: DeviceFrameOrientation
): { outer: string; screen: string; viewport: string } {
  if (variant === "tablet") {
    return {
      outer:
        orientation === "landscape"
          ? "w-full max-w-2xl rounded-3xl p-2.5"
          : "w-full max-w-lg rounded-3xl p-2.5",
      screen: "rounded-2xl",
      viewport: orientation === "landscape" ? "h-80" : "h-96",
    };
  }

  return {
    outer:
      orientation === "landscape"
        ? "w-full max-w-xl rounded-3xl p-2"
        : "w-full max-w-xs rounded-3xl p-2",
    screen: "rounded-2xl",
    viewport: orientation === "landscape" ? "h-72" : "h-96",
  };
}

function StatusBarChrome({
  variant,
  time,
  trailing,
}: {
  variant: DeviceFrameVariant;
  time: string;
  trailing?: React.ReactNode | undefined;
}) {
  return (
    <div
      data-slot="device-frame-status-bar"
      aria-hidden="true"
      className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-card px-4 py-1.5 text-xs font-semibold text-foreground select-none"
    >
      <span className="tabular-nums">{time}</span>
      {variant === "phone" ? (
        <span className="h-3.5 w-16 rounded-full bg-foreground/15" />
      ) : (
        <span className="h-2 w-2 rounded-full bg-foreground/20" />
      )}
      {trailing ?? (
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-0.5 rounded-full bg-foreground/60" />
          <span className="h-2.5 w-0.5 rounded-full bg-foreground/60" />
          <span className="h-3 w-0.5 rounded-full bg-foreground/70" />
          <span className="ml-1 inline-flex h-2.5 w-4 items-center rounded-sm border border-foreground/50 p-0.5">
            <span className="h-full w-3/4 rounded-sm bg-foreground/70" />
          </span>
        </span>
      )}
    </div>
  );
}

/**
 * Accessible responsive mobile and tablet preview bezel with optional status bar chrome,
 * scrollable inner viewport, and semantic design tokens.
 */
export const DeviceFrame = React.forwardRef<HTMLElement, DeviceFrameProps>(
  function DeviceFrame(
    {
      children,
      variant = "phone",
      orientation = "portrait",
      title,
      ariaLabel,
      showStatusBar = true,
      statusBarTime = "9:41",
      statusBarTrailing,
      viewportClassName,
      scrollable = true,
      className,
      "aria-label": ariaLabelProp,
      "aria-labelledby": ariaLabelledByProp,
      ...props
    },
    ref
  ) {
    const defaultLabel = variant === "tablet" ? "Tablet preview" : "Phone preview";
    const resolvedLabel = ariaLabelledByProp
      ? undefined
      : (ariaLabel ?? ariaLabelProp ?? title ?? defaultLabel);
    const dims = getFrameDimensionClasses(variant, orientation);

    return (
      <section
        ref={ref}
        aria-label={resolvedLabel}
        aria-labelledby={ariaLabelledByProp}
        data-slot="device-frame"
        data-variant={variant}
        data-orientation={orientation}
        className={cn(
          "relative mx-auto min-w-0 shrink-0 border-2 border-border bg-muted shadow-lg ring-1 ring-border/60",
          dims.outer,
          className
        )}
        {...props}
      >
        <div
          data-slot="device-frame-screen"
          className={cn(
            "flex min-w-0 w-full flex-col overflow-hidden border border-border bg-background text-foreground",
            dims.screen
          )}
        >
          {showStatusBar ? (
            <StatusBarChrome
              variant={variant}
              time={statusBarTime}
              trailing={statusBarTrailing}
            />
          ) : null}

          {title ? (
            <div
              data-slot="device-frame-header"
              className="shrink-0 truncate border-b border-border bg-card/80 px-3.5 py-2 text-xs font-medium text-muted-foreground"
            >
              {title}
            </div>
          ) : null}

          <div
            data-slot="device-frame-viewport"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Required for WCAG 2.1.1 scrollable region keyboard access
            tabIndex={scrollable ? 0 : undefined}
            className={cn(
              "min-h-0 flex-1 bg-background text-foreground",
              scrollable
                ? "overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                : "overflow-hidden",
              dims.viewport,
              viewportClassName
            )}
          >
            {children}
          </div>

          {showStatusBar && variant === "phone" ? (
            <div
              aria-hidden="true"
              className="flex shrink-0 items-center justify-center bg-background py-1.5"
            >
              <span className="h-1 w-24 rounded-full bg-foreground/20" />
            </div>
          ) : null}
        </div>
      </section>
    );
  }
);
DeviceFrame.displayName = "DeviceFrame";
