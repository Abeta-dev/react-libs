"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import {
  moveRovingFocus,
  useControllableState,
} from "../lib/primitive-utils";
import { useComposedRefs } from "../lib/slot";
import { cn } from "../lib/utils";

// Inject accordion animation keyframes
const RADIX_STYLE_ID = "radix-ui-animations";
if (typeof document !== "undefined" && !document.getElementById(RADIX_STYLE_ID)) {
  const style = document.createElement("style");
  style.id = RADIX_STYLE_ID;
  style.textContent = `
    @keyframes accordion-down { from { height: 0 } to { height: var(--radix-accordion-content-height, auto) } }
    @keyframes accordion-up   { from { height: var(--radix-accordion-content-height, auto) } to { height: 0 } }
    [data-radix-accordion-content][data-state=open]   { animation: accordion-down 0.2s ease-out }
    [data-radix-accordion-content][data-state=closed]  { animation: accordion-up 0.2s ease-out }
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
    const composedRef = useComposedRefs(ref, rootRef);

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
}

const AccordionItem = React.forwardRef<HTMLDivElement, AccordionItemProps>(
  ({ className, value, disabled = false, ...props }, ref) => {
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

    return (
      <AccordionItemContext.Provider value={itemContext}>
        <div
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

export type AccordionHeaderProps = React.HTMLAttributes<HTMLHeadingElement>;

const AccordionHeader = React.forwardRef<
  HTMLHeadingElement,
  AccordionHeaderProps
>(({ className, children, ...props }, ref) => {
  const accordion = React.useContext(AccordionContext);
  const item = React.useContext(AccordionItemContext);

  return (
    <h3
      ref={ref}
      data-orientation={accordion?.orientation ?? "vertical"}
      data-state={item?.open ? "open" : "closed"}
      data-disabled={item?.disabled ? "" : undefined}
      className={className}
      {...props}
    >
      {children}
    </h3>
  );
});
AccordionHeader.displayName = "AccordionHeader";

export type AccordionTriggerProps =
  React.ButtonHTMLAttributes<HTMLButtonElement>;

const AccordionTrigger = React.forwardRef<
  HTMLButtonElement,
  AccordionTriggerProps
>(({ className, children, onClick, onKeyDown, disabled, ...props }, ref) => {
  const accordion = React.useContext(AccordionContext);
  const item = React.useContext(AccordionItemContext);
  const open = Boolean(item?.open);
  const isDisabled = Boolean(item?.disabled || disabled);
  const isNonCollapsibleOpen =
    open && accordion?.type === "single" && !accordion.collapsible;
  const orientation = accordion?.orientation ?? "vertical";

  return (
    <AccordionHeader className="flex">
      <button
        ref={ref}
        type="button"
        id={item?.triggerId}
        aria-controls={item?.contentId}
        aria-expanded={open}
        aria-disabled={isNonCollapsibleOpen || undefined}
        data-state={open ? "open" : "closed"}
        data-orientation={orientation}
        data-disabled={isDisabled ? "" : undefined}
        data-abeta-accordion-trigger=""
        disabled={isDisabled}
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
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented && !isDisabled && item) {
            accordion?.onItemToggle(item.value);
          }
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented || !accordion) return;
          const target = moveRovingFocus(
            accordion.rootRef.current,
            event.currentTarget,
            event.key,
            {
              selector: "[data-abeta-accordion-trigger]",
              orientation: accordion.orientation,
              dir: accordion.dir,
              loop: true,
            }
          );
          if (target) {
            event.preventDefault();
          }
        }}
        {...props}
      >
        {children}
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200" />
      </button>
    </AccordionHeader>
  );
});
AccordionTrigger.displayName = "AccordionTrigger";

export interface AccordionContentProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Keep the content mounted in the DOM when closed. */
  forceMount?: true | undefined;
}

const AccordionContent = React.forwardRef<
  HTMLDivElement,
  AccordionContentProps
>(({ className, children, forceMount, ...props }, ref) => {
  const accordion = React.useContext(AccordionContext);
  const item = React.useContext(AccordionItemContext);
  const open = Boolean(item?.open);

  if (!open && !forceMount) {
    return null;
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
