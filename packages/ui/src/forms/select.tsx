"use client";

import * as React from "react";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";

import { cn } from "../lib/utils";
import {
  type AsChildRenderProps,
  extractPositionerProps,
  mergeCssVarStyle,
  resolveBaseUiStateRender,
  resolveOpenDivRender,
  resolveOpenTriggerRender,
  wrapBoolChange,
  wrapValueChange,
} from "../internal/base-ui-compat";
import { wrapDirection } from "../internal/base-ui-direction";

const SelectGroupContext = React.createContext(false);

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join("");
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

function collectSelectItemLabels(
  children: React.ReactNode,
  acc: Map<string, React.ReactNode>
): void {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement<{ value?: unknown; children?: React.ReactNode; label?: string }>(child)) {
      return;
    }
    const typeName =
      typeof child.type === "function" || typeof child.type === "object"
        ? (child.type as { displayName?: string }).displayName
        : undefined;
    if (typeName === "SelectItem" && typeof child.props.value === "string") {
      const labelText = child.props.label ?? extractNodeText(child.props.children).trim();
      acc.set(child.props.value, labelText || child.props.children);
      return;
    }
    if (child.props.children !== undefined) {
      collectSelectItemLabels(child.props.children, acc);
    }
  });
}

export interface SelectProps {
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string, eventDetails?: SelectPrimitive.Root.ChangeEventDetails) => void) | undefined;
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: SelectPrimitive.Root.OpenChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  readOnly?: boolean | undefined;
  name?: string | undefined;
  autoComplete?: string | undefined;
  dir?: "ltr" | "rtl" | undefined;
  modal?: boolean | undefined;
  items?: SelectPrimitive.Root.Props<string>["items"];
  children?: React.ReactNode;
}

const Select = ({
  value,
  defaultValue,
  onValueChange,
  onOpenChange,
  items,
  dir,
  children,
  ...props
}: SelectProps) => {
  const derivedItems = React.useMemo(() => {
    if (items !== undefined) return items;
    const labelMap = new Map<string, React.ReactNode>();
    collectSelectItemLabels(children, labelMap);
    if (labelMap.size === 0) return undefined;
    return Array.from(labelMap, ([itemValue, label]) => ({
      value: itemValue,
      label,
    }));
  }, [children, items]);

  const wrappedOnValueChange = React.useMemo(() => wrapValueChange(onValueChange), [onValueChange]);
  const handleValueChange = React.useCallback(
    (nextValue: string | null, details: SelectPrimitive.Root.ChangeEventDetails) => {
      if (nextValue !== null && wrappedOnValueChange) {
        wrappedOnValueChange(nextValue, details);
      }
    },
    [wrappedOnValueChange]
  );
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);

  const rootNode = (
    <SelectPrimitive.Root<string>
      {...props}
      {...(value !== undefined ? { value } : {})}
      {...(defaultValue !== undefined ? { defaultValue } : {})}
      {...(derivedItems !== undefined ? { items: derivedItems } : {})}
      {...(onValueChange !== undefined ? { onValueChange: handleValueChange } : {})}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    >
      {children}
    </SelectPrimitive.Root>
  );

  return wrapDirection(dir, rootNode);
};
Select.displayName = "Select";

const SelectGroup = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Group>
>(({ children, ...props }, ref) => (
  <SelectGroupContext.Provider value={true}>
    <SelectPrimitive.Group ref={ref} {...props}>
      {children}
    </SelectPrimitive.Group>
  </SelectGroupContext.Provider>
));
SelectGroup.displayName = "SelectGroup";

const SelectValue = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Value>
>((props, ref) => <SelectPrimitive.Value ref={ref} {...props} />);
SelectValue.displayName = "SelectValue";

export interface SelectTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, SelectPrimitive.Trigger.State> {}

const SelectTrigger = React.forwardRef<HTMLButtonElement, SelectTriggerProps>(
  ({ className, children, asChild, render, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveOpenTriggerRender({ asChild, render, children, nativeButton, onClick });
    return (
      <SelectPrimitive.Trigger
        ref={ref}
        render={resolved.render as SelectPrimitive.Trigger.Props["render"]}
        onClick={resolved.onClick as SelectPrimitive.Trigger.Props["onClick"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(
          "group flex h-9 w-full items-center justify-between whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm ring-offset-background",
          "transition-colors duration-150",
          "data-[placeholder]:text-muted-foreground",
          "focus:outline-none focus:ring-1 focus:ring-ring",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "[&>span]:truncate [&>span]:pr-2 [&>span]:min-w-0 flex-grow text-left gap-2",
          className
        )}
        {...props}
      >
        {asChild ? (
          resolved.children
        ) : (
          <>
            {resolved.children}
            <SelectPrimitive.Icon className="shrink-0">
              <ChevronDown
                className="h-4 w-4 shrink-0 opacity-50 transition-transform duration-200 group-data-[state=open]:rotate-180"
                aria-hidden="true"
              />
            </SelectPrimitive.Icon>
          </>
        )}
      </SelectPrimitive.Trigger>
    );
  }
);
SelectTrigger.displayName = "SelectTrigger";

const SelectScrollUpButton = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpArrow>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpArrow
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    <ChevronUp className="h-4 w-4" aria-hidden="true" />
  </SelectPrimitive.ScrollUpArrow>
));
SelectScrollUpButton.displayName = "SelectScrollUpButton";

const SelectScrollDownButton = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownArrow>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownArrow
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    <ChevronDown className="h-4 w-4" aria-hidden="true" />
  </SelectPrimitive.ScrollDownArrow>
));
SelectScrollDownButton.displayName = "SelectScrollDownButton";

export interface SelectContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, SelectPrimitive.Popup.State> {
  position?: "item-aligned" | "popper" | undefined;
  side?: SelectPrimitive.Positioner.Props["side"];
  align?: SelectPrimitive.Positioner.Props["align"];
  sideOffset?: SelectPrimitive.Positioner.Props["sideOffset"];
  alignOffset?: SelectPrimitive.Positioner.Props["alignOffset"];
  collisionPadding?: SelectPrimitive.Positioner.Props["collisionPadding"];
  collisionBoundary?: SelectPrimitive.Positioner.Props["collisionBoundary"];
  collisionAvoidance?: SelectPrimitive.Positioner.Props["collisionAvoidance"];
  /** Radix-compatible flag disabling collision flipping/shifting when `false`. */
  avoidCollisions?: boolean | undefined;
  keepMounted?: boolean | undefined;
  forceMount?: boolean | undefined;
}

const SelectContent = React.forwardRef<HTMLDivElement, SelectContentProps>(
  (
    {
      className,
      style,
      children,
      position = "popper",
      keepMounted,
      forceMount,
      asChild,
      render,
      ...rawProps
    },
    ref
  ) => {
    const resolvedKeepMounted = keepMounted ?? forceMount;
    const { positionerProps, restProps } = extractPositionerProps(rawProps, { sideOffset: 4 });
    const isAsChildShell =
      Boolean(asChild) &&
      render === undefined &&
      React.isValidElement<{ children?: React.ReactNode }>(children) &&
      children.type !== React.Fragment;
    const shellRender = isAsChildShell
      ? React.cloneElement(children as React.ReactElement<{ children?: React.ReactNode }>, {
          children: undefined,
        })
      : render;
    const listChildren = isAsChildShell
      ? (children as React.ReactElement<{ children?: React.ReactNode }>).props.children
      : children;
    const resolved = resolveOpenDivRender({
      asChild: false,
      render: shellRender,
      children: listChildren,
      defaultProps: { "data-slot": "select-content" },
    });

    const popperStyleVars: Record<string, string> =
      position === "popper"
        ? {
            "--radix-select-trigger-width": "var(--anchor-width)",
            width: "var(--anchor-width)",
            minWidth: "var(--anchor-width)",
          }
        : {
            "--radix-select-trigger-width": "var(--anchor-width)",
          };

    const mergedStyle = mergeCssVarStyle(style, popperStyleVars);

    return (
      <SelectPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
      >
        <SelectPrimitive.Positioner
          alignItemWithTrigger={position !== "popper"}
          className="z-[100]"
          {...(positionerProps as Partial<SelectPrimitive.Positioner.Props>)}
        >
          <SelectPrimitive.Popup
            ref={ref}
            render={resolved.render as SelectPrimitive.Popup.Props["render"]}
            className={cn(
              "relative z-[100] max-h-60 min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border",
              "bg-popover text-popover-foreground shadow-md",
              "data-[state=open]:animate-in data-[state=closed]:animate-out",
              "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
              "data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
              "data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2",
              "data-[side=right]:slide-in-from-left-2 data-[side=top]:-translate-y-1",
              position === "popper" &&
                "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
              className
            )}
            style={mergedStyle}
            {...restProps}
          >
            <SelectScrollUpButton />
            <SelectPrimitive.List
              className={cn("p-1", position === "popper" && "w-full min-w-[var(--anchor-width)]")}
            >
              {resolved.children}
            </SelectPrimitive.List>
            <SelectScrollDownButton />
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    );
  }
);
SelectContent.displayName = "SelectContent";

const SelectLabel = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => {
    const insideGroup = React.useContext(SelectGroupContext);
    const mergedClass = cn("px-2 py-1.5 text-sm font-semibold", className);
    if (insideGroup) {
      return <SelectPrimitive.GroupLabel ref={ref} className={mergedClass} {...props} />;
    }
    return <div ref={ref} className={mergedClass} {...props} />;
  }
);
SelectLabel.displayName = "SelectLabel";

export interface SelectItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>, "value" | "render">,
    AsChildRenderProps<Record<string, unknown>, SelectPrimitive.Item.State> {
  value: string;
}

function selectItemDataState(state: SelectPrimitive.Item.State): "checked" | "unchecked" {
  return state.selected ? "checked" : "unchecked";
}

const SelectItem = React.forwardRef<HTMLDivElement, SelectItemProps>(
  ({ className, children, asChild, render, nativeButton, ...props }, ref) => {
    const resolved = resolveBaseUiStateRender<
      Record<string, unknown>,
      SelectPrimitive.Item.State
    >({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: false,
      defaultTag: "div",
      getDataState: selectItemDataState,
    });
    return (
      <SelectPrimitive.Item
        ref={ref}
        render={resolved.render as SelectPrimitive.Item.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(
          "relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none",
          "transition-colors duration-100",
          "focus:bg-abeta-accent-hover focus:text-abeta-accent-hover-foreground",
          "data-[highlighted]:bg-abeta-accent-hover data-[highlighted]:text-abeta-accent-hover-foreground",
          "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
          "[&>span]:truncate",
          className
        )}
        {...props}
      >
        {asChild ? (
          resolved.children
        ) : (
          <>
            <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
              <SelectPrimitive.ItemIndicator>
                <Check className="h-4 w-4" aria-hidden="true" />
              </SelectPrimitive.ItemIndicator>
            </span>
            <SelectPrimitive.ItemText>
              <span className="block truncate w-full pr-1">{resolved.children}</span>
            </SelectPrimitive.ItemText>
          </>
        )}
      </SelectPrimitive.Item>
    );
  }
);
SelectItem.displayName = "SelectItem";

const SelectSeparator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
SelectSeparator.displayName = "SelectSeparator";

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
};
