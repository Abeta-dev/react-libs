"use client";

import * as React from "react";

import { composeRefs, getElementRef, mergeProps } from "./slot-utils";

export type BaseUiRenderFn<Props = Record<string, unknown>, State = Record<string, unknown>> = (
  props: Props,
  state: State
) => React.ReactElement;

export type BaseUiRenderProp<Props = Record<string, unknown>, State = Record<string, unknown>> =
  | React.ReactElement
  | BaseUiRenderFn<Props, State>;

export interface AsChildRenderProps<
  Props = Record<string, unknown>,
  State = Record<string, unknown>,
> {
  /**
   * Radix-compatible slot composition: merges props, refs, className, style,
   * and event handlers onto the single valid child React element.
   */
  asChild?: boolean | undefined;
  /**
   * Base UI native `render` prop for custom element / component composition.
   */
  render?: BaseUiRenderProp<Props, State> | undefined;
}

const NON_BUTTON_NAME_RE =
  /(?:Badge|Card|Avatar|Chip|Input|Textarea|Label|Separator|Skeleton|Pill|Sparkline|Link|SubButton|SubTrigger|ContextMenuTrigger)$/;
const NATIVE_BUTTON_NAME_RE = /(?:Button|Trigger|Close|Action|Cancel)$|^Toggle$/;

function getComponentDisplayName(type: unknown): string | undefined {
  if (typeof type === "function") {
    const fn = type as { displayName?: string; name?: string };
    return fn.displayName || fn.name || undefined;
  }
  if (typeof type === "object" && type !== null) {
    const exotic = type as {
      displayName?: string;
      render?: { displayName?: string; name?: string };
      type?: unknown;
    };
    if (exotic.displayName) return exotic.displayName;
    if (exotic.render) {
      return exotic.render.displayName || exotic.render.name || undefined;
    }
    if (exotic.type) {
      return getComponentDisplayName(exotic.type);
    }
  }
  return undefined;
}

function inferNativeButton(element: React.ReactElement, fallback: boolean): boolean {
  if (typeof element.type === "string") {
    return element.type === "button";
  }
  const props = element.props as
    | { asChild?: boolean; children?: React.ReactNode; href?: unknown; to?: unknown }
    | null
    | undefined;
  if (
    props?.asChild &&
    React.isValidElement(props.children) &&
    props.children.type !== React.Fragment
  ) {
    return inferNativeButton(props.children, fallback);
  }
  if (props && (props.href !== undefined || props.to !== undefined)) {
    return false;
  }
  const displayName = getComponentDisplayName(element.type);
  if (displayName) {
    if (NON_BUTTON_NAME_RE.test(displayName)) return false;
    if (NATIVE_BUTTON_NAME_RE.test(displayName)) return true;
  }
  return fallback;
}

export interface ResolvedBaseUiRender<
  Props = Record<string, unknown>,
  State = Record<string, unknown>,
> {
  render: BaseUiRenderProp<Props, State> | undefined;
  children: React.ReactNode;
  nativeButton?: boolean | undefined;
}

/**
 * Translates Radix `<Comp asChild><Child /></Comp>` seamlessly into Base UI's
 * `render` prop while passing Base UI's native `render` prop straight through.
 */
export function resolveBaseUiRender<
  Props = Record<string, unknown>,
  State = Record<string, unknown>,
>({
  asChild,
  render,
  children,
  nativeButton,
  defaultNativeButton = true,
}: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  defaultNativeButton?: boolean | undefined;
}): ResolvedBaseUiRender<Props, State> {
  if (render !== undefined) {
    const inferredNative =
      nativeButton ??
      (React.isValidElement(render) ? inferNativeButton(render, defaultNativeButton) : undefined);
    return {
      render,
      children,
      ...(inferredNative !== undefined ? { nativeButton: inferredNative } : {}),
    };
  }

  if (asChild && React.isValidElement(children) && children.type !== React.Fragment) {
    return {
      render: children,
      children: undefined,
      nativeButton: nativeButton ?? inferNativeButton(children, defaultNativeButton),
    };
  }

  return {
    render: undefined,
    children,
    ...(nativeButton !== undefined ? { nativeButton } : {}),
  };
}

/**
 * Wraps a Base UI `render` target so `data-state` is emitted alongside Base UI's
 * native state attributes while preserving ref composition, className/style merging,
 * and event chaining.
 */
export function createStateRender<
  Props extends Record<string, unknown>,
  State,
>({
  defaultTag,
  render,
  getDataState,
  defaultProps,
}: {
  defaultTag: keyof React.JSX.IntrinsicElements;
  render?: BaseUiRenderProp<Props, State> | undefined;
  getDataState: (state: State) => string | undefined;
  defaultProps?: Record<string, unknown> | undefined;
}): BaseUiRenderFn<Props, State> {
  return (props: Props, state: State) => {
    const dataState = getDataState(state);
    const enriched: Record<string, unknown> = {
      ...(defaultProps ?? {}),
      ...props,
    };
    if (dataState !== undefined && enriched["data-state"] === undefined) {
      enriched["data-state"] = dataState;
    }

    if (typeof render === "function") {
      return render(enriched as Props, state);
    }

    if (React.isValidElement(render)) {
      const childProps = (render.props ?? {}) as Record<string, unknown>;
      const merged = mergeProps(enriched, childProps);
      const baseRef = enriched.ref as React.Ref<unknown> | undefined;
      const childRef = getElementRef(render);
      if (baseRef && childRef) {
        merged.ref = composeRefs(baseRef, childRef);
      } else if (baseRef || childRef) {
        merged.ref = baseRef ?? childRef;
      }
      return React.cloneElement(render as React.ReactElement<Record<string, unknown>>, merged);
    }

    if (defaultTag === "button" && enriched.type === undefined) {
      enriched.type = "button";
    }
    return React.createElement(defaultTag, enriched);
  };
}

export function resolveBaseUiStateRender<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State = Record<string, unknown>,
>({
  asChild,
  render,
  children,
  nativeButton,
  defaultNativeButton = true,
  defaultTag,
  getDataState,
  defaultProps,
}: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  defaultNativeButton?: boolean | undefined;
  defaultTag: keyof React.JSX.IntrinsicElements;
  getDataState: (state: State) => string | undefined;
  defaultProps?: Record<string, unknown> | undefined;
}): {
  render: BaseUiRenderFn<Props, State>;
  children: React.ReactNode;
  nativeButton?: boolean | undefined;
} {
  const resolved = resolveBaseUiRender<Props, State>({
    asChild,
    render,
    children,
    nativeButton,
    defaultNativeButton,
  });
  return {
    render: createStateRender<Props, State>({
      defaultTag,
      render: resolved.render,
      getDataState,
      defaultProps,
    }),
    children: resolved.children,
    ...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {}),
  };
}

export function wrapBoolChange<Details = unknown>(
  handler?: ((value: boolean, eventDetails?: Details) => void) | undefined
): ((value: boolean, eventDetails: Details) => void) | undefined {
  if (!handler) return undefined;
  return (value: boolean, eventDetails: Details) => {
    if (handler.length >= 2) {
      handler(value, eventDetails);
    } else {
      handler(value);
    }
  };
}

export function wrapValueChange<T, Details = unknown>(
  handler?: ((value: T, eventDetails?: Details) => void) | undefined
): ((value: T, eventDetails: Details) => void) | undefined {
  if (!handler) return undefined;
  return (value: T, eventDetails: Details) => {
    if (handler.length >= 2) {
      handler(value, eventDetails);
    } else {
      handler(value);
    }
  };
}

export function preventBaseUiIfDefaultPrevented(event: React.SyntheticEvent): void {
  const isPrevented =
    event.defaultPrevented || Boolean(event.nativeEvent?.defaultPrevented);
  if (
    isPrevented &&
    "preventBaseUIHandler" in event &&
    typeof (event as { preventBaseUIHandler?: unknown }).preventBaseUIHandler === "function"
  ) {
    (event as { preventBaseUIHandler: () => void }).preventBaseUIHandler();
  }
}

export function createPreventableClickHandler<E extends React.SyntheticEvent>(
  onClick?: ((event: E) => void) | undefined,
  onSelect?: ((event: Event) => void) | undefined
): (event: E) => void {
  return (event: E) => {
    onClick?.(event);
    onSelect?.(event.nativeEvent);
    preventBaseUiIfDefaultPrevented(event);
  };
}

export function resolveOpenTriggerRender<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State extends { open: boolean } = { open: boolean },
>(opts: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
}) {
  return resolveBaseUiStateRender<Props, State>({
    ...opts,
    defaultNativeButton: true,
    defaultTag: "button",
    getDataState: openDataState,
  });
}

export function resolveOpenDivRender<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State extends { open: boolean } = { open: boolean },
>(opts: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  defaultProps?: Record<string, unknown> | undefined;
}) {
  return resolveBaseUiStateRender<Props, State>({
    ...opts,
    defaultNativeButton: false,
    defaultTag: "div",
    getDataState: openDataState,
  });
}

export function resolveActionBinding<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State = Record<string, unknown>,
  E extends React.SyntheticEvent = React.MouseEvent<HTMLElement>,
>({
  asChild,
  render,
  children,
  nativeButton,
  defaultNativeButton = true,
  onClick,
  onSelect,
}: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  defaultNativeButton?: boolean | undefined;
  onClick?: ((event: E) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}) {
  const resolved = resolveBaseUiRender<Props, State>({
    asChild,
    render,
    children,
    nativeButton,
    defaultNativeButton,
  });
  return {
    bindingProps: {
      onClick: createPreventableClickHandler(onClick, onSelect),
      ...(resolved.render !== undefined ? { render: resolved.render } : {}),
      ...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {}),
    },
    children: resolved.children,
  };
}

export function resolveCloseButtonBinding<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State = Record<string, unknown>,
  E extends React.SyntheticEvent = React.MouseEvent<HTMLButtonElement>,
>(opts: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  onClick?: ((event: E) => void) | undefined;
}) {
  return resolveActionBinding<Props, State, E>({ ...opts, defaultNativeButton: true });
}

export function openDataState(state: { open: boolean }): "open" | "closed" {
  return state.open ? "open" : "closed";
}

export function checkedDataState(state: { checked: boolean }): "checked" | "unchecked" {
  return state.checked ? "checked" : "unchecked";
}
