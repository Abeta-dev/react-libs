"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { Slot, useComposedRef } from "../internal/slot";
import {
  moveRovingFocus,
  useControllableState,
} from "../lib/primitive-utils";
import { cn } from "../lib/utils";

// Inject accordion animation keyframes lazily on client with reduced-motion support
const RADIX_STYLE_ID = "radix-ui-animations";

function ensureAccordionStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(RADIX_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = RADIX_STYLE_ID;
  style.textContent = `
    @keyframes accordion-down { from { height: 0 } to { height: var(--radix-accordion-content-height, auto) } }
    @keyframes accordion-up   { from { height: var(--radix-accordion-content-height, auto) } to { height: 0 } }
    [data-radix-accordion-content][data-state=open]   { animation: accordion-down 0.2s ease-out }
    [data-radix-accordion-content][data-state=closed]  { animation: accordion-up 0.2s ease-out }
    @media (prefers-reduced-motion: reduce) {
      [data-radix-accordion-content][data-state=open],
      [data-radix-accordion-content][data-state=closed] {
        animation: none;
      }
    }
  `;
  document.head.appendChild(style);
}

interface AccordionBaseProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "dir"> {
  /** Disables all items in the accordion. */
  disabled?: boolean | undefined;
  /** Reading direction (`"ltr"` or `"rtl"`). */
  dir?: "ltr" | "rtl" | undefined;
  /** Orientation of the accordion headers. Defaults to `"vertical"`. */
  orientation?: "horizontal" | "vertical" | undefined;
}

export interface AccordionSingleProps extends AccordionBaseProps {
  type: "single";
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string) => void) | undefined;
  /** When `true`, allows closing the open item by clicking its trigger again. */
  collapsible?: boolean | undefined;
}

export interface AccordionMultipleProps extends AccordionBaseProps {
  type: "multiple";
  value?: string[] | undefined;
  defaultValue?: string[] | undefined;
  onValueChange?: ((value: string[]) => void) | undefined;
}

export type AccordionProps = AccordionSingleProps | AccordionMultipleProps;

interface AccordionContextValue {
  rootId: string;
  type: "single" | "multiple";
  openValues: string[];
  collapsible: boolean;
  disabled: boolean;
  dir?: "ltr" | "rtl" | undefined;
  orientation: "horizontal" | "vertical";
  onItemToggle: (itemValue: string) => void;
  rootRef: React.RefObject<HTMLDivElement | null>;
}

const AccordionContext = React.createContext<AccordionContextValue | null>(null);

interface AccordionItemContextValue {
  value: string;
  open: boolean;
  disabled: boolean;
  triggerId: string;
  contentId: string;
}

const AccordionItemContext =
  React.createContext<AccordionItemContextValue | null>(null);

function toggleMultipleItem(prev: string[], itemValue: string): string[] {
  return prev.includes(itemValue)
    ? prev.filter((v) => v !== itemValue)
    : [...prev, itemValue];
}

const Accordion = React.forwardRef<HTMLDivElement, AccordionProps>(
  (props, ref) => {
    const {
      type,
      disabled = false,
      dir,
      orientation = "vertical",
      value: valueProp,
      defaultValue,
      onValueChange,
      children,
      ...rest
    } = props;

    React.useEffect(() => {
      ensureAccordionStyles();
    }, []);

    const rootId = React.useId();
    const collapsible =
      type === "single" ? Boolean(props.collapsible) : true;
    const divProps = { ...rest };
    if ("collapsible" in divProps) {
      delete (divProps as { collapsible?: unknown }).collapsible;
    }

    const normalizedProp = React.useMemo<string[] | undefined>(() => {
      if (valueProp === undefined) return undefined;
      if (type === "single") {
        return typeof valueProp === "string" && valueProp !== ""
          ? [valueProp]
          : [];
      }
      return Array.isArray(valueProp) ? valueProp : [];
    }, [type, valueProp]);

    const normalizedDefault = React.useMemo<string[]>(() => {
      if (type === "single") {
        return typeof defaultValue === "string" && defaultValue !== ""
          ? [defaultValue]
          : [];
      }
      return Array.isArray(defaultValue) ? defaultValue : [];
    }, [type, defaultValue]);

    const handleArrayChange = React.useCallback(
      (next: string[]) => {
        if (!onValueChange) return;
        if (type === "single") {
          (onValueChange as (val: string) => void)(next.at(0) ?? "");
        } else {
          (onValueChange as (val: string[]) => void)(next);
        }
      },
      [type, onValueChange]
    );

    const [openValues, setOpenValues] = useControllableState<string[]>({
      prop: normalizedProp,
      defaultProp: normalizedDefault,
      onChange: handleArrayChange,
    });

    const rootRef = React.useRef<HTMLDivElement | null>(null);
    const composedRef = useComposedRef(ref, rootRef);

    const onItemToggle = React.useCallback(
      (itemValue: string) => {
        if (type === "single") {
          setOpenValues((prev) => {
            if (prev.includes(itemValue)) {
              return collapsible ? [] : prev;
            }
            return [itemValue];
          });
        } else {
          setOpenValues((prev) => toggleMultipleItem(prev, itemValue));
        }
      },
      [type, collapsible, setOpenValues]
    );

    const contextValue = React.useMemo<AccordionContextValue>(
      () => ({
        rootId,
        type,
        openValues,
        collapsible,
        disabled,
        dir,
        orientation,
        onItemToggle,
        rootRef,
      }),
      [
        rootId,
        type,
        openValues,
        collapsible,
        disabled,
        dir,
        orientation,
        onItemToggle,
      ]
    );

    return (
      <AccordionContext.Provider value={contextValue}>
        <div
          ref={composedRef}
          dir={dir}
          data-orientation={orientation}
          data-accordion-root=""
          {...divProps}
        >
          {children}
        </div>
      </AccordionContext.Provider>
    );
  }
);
Accordion.displayName = "Accordion";

export interface AccordionItemProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Unique identifier for this accordion item. */
  value: string;
  /** Disables interaction with this specific item. */
  disabled?: boolean | undefined;
  /** Render the item merged onto its child element. */
  asChild?: boolean | undefined;
}

const AccordionItem = React.forwardRef<HTMLDivElement, AccordionItemProps>(
  ({ className, value, disabled = false, asChild = false, ...props }, ref) => {
    const accordion = React.useContext(AccordionContext);
    const open = Boolean(accordion?.openValues.includes(value));
    const isDisabled = Boolean(accordion?.disabled || disabled);
    const baseId = React.useId();

    const itemContext = React.useMemo<AccordionItemContextValue>(
      () => ({
        value,
        open,
        disabled: isDisabled,
        triggerId: `${baseId}-trigger`,
        contentId: `${baseId}-content`,
      }),
      [value, open, isDisabled, baseId]
    );

    const Comp = asChild ? Slot : "div";

    return (
      <AccordionItemContext.Provider value={itemContext}>
        <Comp
          ref={ref}
          data-state={open ? "open" : "closed"}
          data-orientation={accordion?.orientation ?? "vertical"}
          data-disabled={isDisabled ? "" : undefined}
          // Soft border using opacity-muted value; remove on last child via parent context
          className={cn("border-b border-border/70 last:border-b-0", className)}
          {...props}
        />
      </AccordionItemContext.Provider>
    );
  }
);
AccordionItem.displayName = "AccordionItem";

export interface AccordionHeaderProps
  extends React.HTMLAttributes<HTMLHeadingElement> {
  /** Render the heading props onto a custom heading element (e.g. `<h2>`, `<h4>`). */
  asChild?: boolean | undefined;
}

const AccordionHeader = React.forwardRef<
  HTMLHeadingElement,
  AccordionHeaderProps
>(({ className, children, asChild = false, ...props }, ref) => {
  const accordion = React.useContext(AccordionContext);
  const item = React.useContext(AccordionItemContext);
  const Comp = asChild ? Slot : "h3";

  return (
    <Comp
      ref={ref}
      data-orientation={accordion?.orientation ?? "vertical"}
      data-state={item?.open ? "open" : "closed"}
      data-disabled={item?.disabled ? "" : undefined}
      className={className}
      {...props}
    >
      {children}
    </Comp>
  );
});
AccordionHeader.displayName = "AccordionHeader";

export interface AccordionTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Render the trigger merged onto its child element. */
  asChild?: boolean | undefined;
}

const AccordionTrigger = React.forwardRef<
  HTMLButtonElement,
  AccordionTriggerProps
>(
  (
    {
      className,
      children,
      asChild = false,
      onClick,
      onKeyDown,
      disabled,
      ...props
    },
    ref
  ) => {
    const accordion = React.useContext(AccordionContext);
    const item = React.useContext(AccordionItemContext);
    const open = Boolean(item?.open);
    const isDisabled = Boolean(item?.disabled || disabled);
    const isNonCollapsibleOpen =
      open && accordion?.type === "single" && !accordion.collapsible;
    const orientation = accordion?.orientation ?? "vertical";
    const Comp = asChild ? Slot : "button";

    return (
      <AccordionHeader className="flex">
        <Comp
          ref={ref}
          type={asChild ? undefined : "button"}
          id={item?.triggerId}
          aria-controls={item?.contentId}
          aria-expanded={open}
          aria-disabled={
            isNonCollapsibleOpen || (asChild && isDisabled) ? true : undefined
          }
          data-state={open ? "open" : "closed"}
          data-orientation={orientation}
          data-disabled={isDisabled ? "" : undefined}
          data-abeta-accordion-trigger={accordion?.rootId ?? ""}
          disabled={asChild ? undefined : isDisabled}
          className={cn(
            // Layout
            "flex flex-1 items-center justify-between py-4 text-sm font-medium text-left",
            // Hover: background highlight instead of underline (more convention-friendly)
            "rounded-sm transition-colors duration-150",
            "hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            // Chevron rotates 180° when open
            "[&[data-state=open]>svg]:rotate-180",
            className
          )}
          onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
            onClick?.(event);
            if (!event.defaultPrevented && !isDisabled && item) {
              accordion?.onItemToggle(item.value);
            }
          }}
          onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => {
            onKeyDown?.(event);
            if (event.defaultPrevented || !accordion) return;
            const target = moveRovingFocus(
              accordion.rootRef.current,
              event.currentTarget,
              event.key,
              {
                selector: "[data-abeta-accordion-trigger]",
                scope: {
                  attr: "data-abeta-accordion-trigger",
                  value: accordion.rootId,
                },
                orientation: accordion.orientation,
                dir: accordion.dir,
                loop: true,
                // Open non-collapsible headers carry aria-disabled="true" per WAI-ARIA APG
                // yet must remain reachable via ArrowUp/ArrowDown/Home/End navigation.
                skipAriaDisabled: false,
              }
            );
            if (target) {
              event.preventDefault();
            }
          }}
          {...props}
        >
          {asChild ? (
            children
          ) : (
            <>
              {children}
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200"
              />
            </>
          )}
        </Comp>
      </AccordionHeader>
    );
  }
);
AccordionTrigger.displayName = "AccordionTrigger";

export interface AccordionContentProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Keep the content mounted in the DOM when closed. */
  forceMount?: true | undefined;
  /** Render the content merged onto its child element. */
  asChild?: boolean | undefined;
}

const AccordionContent = React.forwardRef<
  HTMLDivElement,
  AccordionContentProps
>(({ className, children, forceMount, asChild = false, ...props }, ref) => {
  const accordion = React.useContext(AccordionContext);
  const item = React.useContext(AccordionItemContext);
  const open = Boolean(item?.open);

  if (!open && !forceMount) {
    return null;
  }

  if (asChild) {
    return (
      <Slot
        ref={ref}
        id={item?.contentId}
        role="region"
        aria-labelledby={item?.triggerId}
        data-state={open ? "open" : "closed"}
        data-orientation={accordion?.orientation ?? "vertical"}
        data-disabled={item?.disabled ? "" : undefined}
        data-radix-accordion-content=""
        hidden={!open}
        className={cn(
          "overflow-hidden text-sm text-muted-foreground",
          className
        )}
        {...props}
      >
        {children}
      </Slot>
    );
  }

  return (
    <div
      ref={ref}
      id={item?.contentId}
      role="region"
      aria-labelledby={item?.triggerId}
      data-state={open ? "open" : "closed"}
      data-orientation={accordion?.orientation ?? "vertical"}
      data-disabled={item?.disabled ? "" : undefined}
      data-radix-accordion-content=""
      hidden={!open}
      className="overflow-hidden text-sm text-muted-foreground"
      {...props}
    >
      <div className={cn("pb-4 pt-0 leading-relaxed", className)}>
        {children}
      </div>
    </div>
  );
});
AccordionContent.displayName = "AccordionContent";

export {
  Accordion,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionContent,
};
