"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { TriggerButton } from "../internal/form-control-parts";
import { Slot, useComposedRef } from "../internal/slot";
import {
  ensureClientStyleTag,
  moveRovingFocus,
  toggleSelectionValue,
  useMeasuredContentStyle,
  useSingleOrMultipleState,
} from "../lib/primitive-utils";
import { cn } from "../lib/utils";

const RADIX_STYLE_ID = "radix-ui-animations";
const ACCORDION_STYLES = `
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

interface AccordionBaseProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "dir"> {
  /** Disables all items in the accordion. */
  disabled?: boolean | undefined;
  /** Reading direction (`"ltr"` or `"rtl"`). */
  dir?: "ltr" | "rtl" | undefined;
  /** Orientation of the accordion headers. Defaults to `"vertical"`. */
  orientation?: "horizontal" | "vertical" | undefined;
  /** Render the accordion root merged onto its child element. */
  asChild?: boolean | undefined;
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

const Accordion = React.forwardRef<HTMLDivElement, AccordionProps>(
  (props, ref) => {
    const {
      type,
      disabled = false,
      dir,
      orientation = "vertical",
      asChild = false,
      value: valueProp,
      defaultValue,
      onValueChange,
      children,
      ...rest
    } = props;

    React.useEffect(() => {
      ensureClientStyleTag(RADIX_STYLE_ID, ACCORDION_STYLES);
    }, []);

    const rootId = React.useId();
    const collapsible =
      type === "single" ? Boolean(props.collapsible) : true;
    const divProps = { ...rest };
    if ("collapsible" in divProps) {
      delete (divProps as { collapsible?: unknown }).collapsible;
    }

    const [openValues, setOpenValues] = useSingleOrMultipleState({
      type,
      value: valueProp,
      defaultValue,
      onValueChange,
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
          setOpenValues((prev) => toggleSelectionValue(prev, itemValue));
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

    const Comp = asChild ? Slot : "div";

    return (
      <AccordionContext.Provider value={contextValue}>
        <Comp
          ref={composedRef as React.Ref<HTMLDivElement>}
          dir={dir}
          data-orientation={orientation}
          data-disabled={disabled ? "" : undefined}
          data-accordion-root=""
          {...divProps}
        >
          {children}
        </Comp>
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
      tabIndex,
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

    const classes = cn(
      "flex flex-1 items-center justify-between py-4 text-sm font-medium text-left",
      "rounded-sm transition-colors duration-150",
      "hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
      "[&[data-state=open]>svg]:rotate-180",
      className
    );

    const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
      onClick?.(event);
      if (!event.defaultPrevented && !isDisabled && item) {
        accordion?.onItemToggle(item.value);
      }
    };

    const handleKeyDown: React.KeyboardEventHandler<HTMLButtonElement> = (
      event
    ) => {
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
    };

    return (
      <AccordionHeader className="flex">
        <TriggerButton
          ref={ref}
          asChild={asChild}
          disabled={isDisabled}
          ariaDisabled={
            isNonCollapsibleOpen || (asChild && isDisabled) ? true : undefined
          }
          id={item?.triggerId}
          aria-controls={item?.contentId}
          aria-expanded={open}
          tabIndex={tabIndex}
          data-state={open ? "open" : "closed"}
          data-orientation={orientation}
          data-disabled={isDisabled ? "" : undefined}
          data-abeta-accordion-trigger={accordion?.rootId ?? ""}
          className={classes}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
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
        </TriggerButton>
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
>(
  (
    { className, children, forceMount, asChild = false, style, ...props },
    ref
  ) => {
    const accordion = React.useContext(AccordionContext);
    const item = React.useContext(AccordionItemContext);
    const open = Boolean(item?.open);
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    const composedRef = useComposedRef(ref, contentRef);
    const measuredStyle = useMeasuredContentStyle(
      contentRef,
      open,
      "accordion",
      style
    );

    if (!open && !forceMount) {
      return null;
    }

    if (asChild) {
      return (
        <Slot
          ref={composedRef as React.Ref<HTMLElement>}
          id={item?.contentId}
          role="region"
          aria-labelledby={item?.triggerId}
          data-state={open ? "open" : "closed"}
          data-orientation={accordion?.orientation ?? "vertical"}
          data-disabled={item?.disabled ? "" : undefined}
          data-radix-accordion-content=""
          hidden={!open}
          style={measuredStyle}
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
        ref={composedRef}
        id={item?.contentId}
        role="region"
        aria-labelledby={item?.triggerId}
        data-state={open ? "open" : "closed"}
        data-orientation={accordion?.orientation ?? "vertical"}
        data-disabled={item?.disabled ? "" : undefined}
        data-radix-accordion-content=""
        hidden={!open}
        style={measuredStyle}
        className="overflow-hidden text-sm text-muted-foreground"
        {...props}
      >
        <div className={cn("pb-4 pt-0 leading-relaxed", className)}>
          {children}
        </div>
      </div>
    );
  }
);
AccordionContent.displayName = "AccordionContent";

export {
  Accordion,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionContent,
};
