"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { TriggerButton } from "../internal/form-control-parts";
import { Slot, useComposedRef } from "../internal/slot";
import {
  ensureClientStyleTag,
  useControllableState,
  useMeasuredContentStyle,
} from "../lib/primitive-utils";
import { cn } from "../lib/utils";

const COLLAPSIBLE_STYLE_ID = "collapsible-animations";
const COLLAPSIBLE_STYLES = `
  @keyframes collapsible-down {
    from { height: 0; opacity: 0 }
    to   { height: var(--radix-collapsible-content-height, auto); opacity: 1 }
  }
  @keyframes collapsible-up {
    from { height: var(--radix-collapsible-content-height, auto); opacity: 1 }
    to   { height: 0; opacity: 0 }
  }
  [data-radix-collapsible-content][data-state=open] {
    animation: collapsible-down 0.2s ease-out;
  }
  [data-radix-collapsible-content][data-state=closed] {
    animation: collapsible-up 0.2s ease-out;
  }
  @media (prefers-reduced-motion: reduce) {
    [data-radix-collapsible-content][data-state=open],
    [data-radix-collapsible-content][data-state=closed] {
      animation: none;
    }
  }
`;

interface CollapsibleContextValue {
  contentId: string;
  disabled: boolean;
  open: boolean;
  onOpenToggle: () => void;
}

const CollapsibleContext = React.createContext<CollapsibleContextValue | null>(
  null
);

export interface CollapsibleProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Controlled open state. */
  open?: boolean | undefined;
  /** Default open state when uncontrolled. */
  defaultOpen?: boolean | undefined;
  /** Event handler called when the open state changes. */
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** When `true`, prevents the user from interacting with the collapsible. */
  disabled?: boolean | undefined;
  /** Render the root merged onto its child element. */
  asChild?: boolean | undefined;
}

const Collapsible = React.forwardRef<HTMLDivElement, CollapsibleProps>(
  (
    {
      open: openProp,
      defaultOpen = false,
      onOpenChange,
      disabled = false,
      asChild = false,
      ...props
    },
    ref
  ) => {
    React.useEffect(() => {
      ensureClientStyleTag(COLLAPSIBLE_STYLE_ID, COLLAPSIBLE_STYLES);
    }, []);

    const [open, setOpen] = useControllableState<boolean>({
      prop: openProp,
      defaultProp: defaultOpen,
      onChange: onOpenChange,
    });
    const contentId = React.useId();

    const onOpenToggle = React.useCallback(() => {
      setOpen((prev) => !prev);
    }, [setOpen]);

    const contextValue = React.useMemo<CollapsibleContextValue>(
      () => ({
        contentId,
        disabled,
        open,
        onOpenToggle,
      }),
      [contentId, disabled, open, onOpenToggle]
    );

    const Comp = asChild ? Slot : "div";

    return (
      <CollapsibleContext.Provider value={contextValue}>
        <Comp
          ref={ref}
          data-state={open ? "open" : "closed"}
          data-disabled={disabled ? "" : undefined}
          {...props}
        />
      </CollapsibleContext.Provider>
    );
  }
);
Collapsible.displayName = "Collapsible";

export interface CollapsibleTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Render the trigger merged onto its child element. */
  asChild?: boolean | undefined;
}

const CollapsibleTrigger = React.forwardRef<
  HTMLButtonElement,
  CollapsibleTriggerProps
>(
  (
    {
      asChild = false,
      disabled,
      type = "button",
      onClick,
      onKeyDown,
      tabIndex,
      children,
      ...props
    },
    ref
  ) => {
    const context = React.useContext(CollapsibleContext);
    const isDisabled = Boolean(context?.disabled || disabled);
    const open = Boolean(context?.open);

    const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
      onClick?.(event);
      if (!event.defaultPrevented && !isDisabled) {
        context?.onOpenToggle();
      }
    };

    return (
      <TriggerButton
        ref={ref}
        asChild={asChild}
        type={type}
        disabled={isDisabled}
        aria-controls={context?.contentId}
        aria-expanded={open}
        data-state={open ? "open" : "closed"}
        data-disabled={isDisabled ? "" : undefined}
        tabIndex={tabIndex}
        onClick={handleClick}
        onKeyDown={onKeyDown}
        {...props}
      >
        {children}
      </TriggerButton>
    );
  }
);
CollapsibleTrigger.displayName = "CollapsibleTrigger";

export interface CollapsibleContentProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Keep the content mounted in the DOM when closed. */
  forceMount?: true | undefined;
  /** Render the content merged onto its child element. */
  asChild?: boolean | undefined;
}

const CollapsibleContent = React.forwardRef<
  HTMLDivElement,
  CollapsibleContentProps
>(({ forceMount, asChild = false, style, children, ...props }, ref) => {
  const context = React.useContext(CollapsibleContext);
  const open = Boolean(context?.open);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const composedRef = useComposedRef(ref, contentRef);
  const measuredStyle = useMeasuredContentStyle(
    contentRef,
    open,
    "collapsible",
    style
  );

  if (!open && !forceMount) {
    return null;
  }

  const Comp = asChild ? Slot : "div";

  return (
    <Comp
      ref={composedRef as React.Ref<HTMLDivElement>}
      id={context?.contentId}
      data-state={open ? "open" : "closed"}
      data-disabled={context?.disabled ? "" : undefined}
      data-radix-collapsible-content=""
      hidden={!open}
      style={measuredStyle}
      {...props}
    >
      {children}
    </Comp>
  );
});
CollapsibleContent.displayName = "CollapsibleContent";

// ── Styled card collapsible ───────────────────────────────────────────────────

/**
 * CollapsibleCard — A bordered, rounded card that reveals content on click.
 * Used for expandable sections like "Advanced filters", "Technical details", etc.
 */
function CollapsibleCard({ className, ...props }: CollapsibleProps) {
  return (
    <Collapsible
      className={cn(
        "rounded-lg border border-border/70 bg-card overflow-hidden",
        className
      )}
      {...props}
    />
  );
}

/**
 * CollapsibleCardTrigger — Styled trigger row with hover highlight and an
 * auto-rotating chevron. Always expands downward.
 */
function CollapsibleCardTrigger({
  className,
  asChild = false,
  children,
  ...props
}: CollapsibleTriggerProps) {
  const chevron = (
    <ChevronDown
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200"
    />
  );

  let renderedChildren: React.ReactNode;
  if (asChild) {
    renderedChildren = React.isValidElement<{ children?: React.ReactNode }>(
      children
    )
      ? React.cloneElement(
          children,
          undefined,
          <>
            {children.props.children}
            {chevron}
          </>
        )
      : children;
  } else {
    renderedChildren = (
      <>
        {children}
        {chevron}
      </>
    );
  }

  return (
    <CollapsibleTrigger
      asChild={asChild}
      className={cn(
        "flex w-full items-center justify-between px-4 py-3",
        "text-sm font-medium text-left",
        "hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        "transition-colors duration-150",
        // Chevron rotates when open
        "[&[data-state=open]>svg]:rotate-180",
        className
      )}
      {...props}
    >
      {renderedChildren}
    </CollapsibleTrigger>
  );
}

/**
 * CollapsibleCardContent — Animated content area with a top divider.
 */
function CollapsibleCardContent({
  className,
  ...props
}: CollapsibleContentProps) {
  return (
    <CollapsibleContent
      className={cn(
        "overflow-hidden border-t border-border/60 text-sm text-muted-foreground",
        className
      )}
      {...props}
    />
  );
}

export {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
  CollapsibleCard,
  CollapsibleCardTrigger,
  CollapsibleCardContent,
};
