"use client";

import * as React from "react";

import { cn } from "../lib/utils";
import { composeRefs, getElementRef, mergeProps, useIsomorphicLayoutEffect } from "./slot-utils";

export { useIsomorphicLayoutEffect };

export interface BaseUiCollisionAvoidance {
  side?: "flip" | "shift" | "none" | undefined;
  align?: "flip" | "shift" | "none" | undefined;
  fallbackAxisSide?: "start" | "end" | "none" | undefined;
}

const NO_COLLISION_AVOIDANCE = {
  side: "none",
  align: "none",
  fallbackAxisSide: "none",
} as const;

export function resolveCollisionAvoidance<T extends BaseUiCollisionAvoidance>(
  avoidCollisions?: boolean | undefined,
  collisionAvoidance?: T | undefined
): { collisionAvoidance?: T | typeof NO_COLLISION_AVOIDANCE } {
  if (collisionAvoidance !== undefined) {
    return { collisionAvoidance };
  }
  if (avoidCollisions === false) {
    return { collisionAvoidance: NO_COLLISION_AVOIDANCE };
  }
  return {};
}

export interface PositionerDefaults {
  side?: unknown;
  align?: unknown;
  sideOffset?: unknown;
  alignOffset?: unknown;
}

type PositionerExtractKeys =
  | "side"
  | "align"
  | "sideOffset"
  | "alignOffset"
  | "collisionPadding"
  | "collisionBoundary"
  | "collisionAvoidance"
  | "avoidCollisions"
  | "sticky";

export function extractPositionerProps<
  T extends {
    side?: unknown;
    align?: unknown;
    sideOffset?: unknown;
    alignOffset?: unknown;
    collisionPadding?: unknown;
    collisionBoundary?: unknown;
    collisionAvoidance?: BaseUiCollisionAvoidance | undefined;
    avoidCollisions?: boolean | undefined;
    sticky?: unknown;
  },
>(
  props: T,
  defaults?: PositionerDefaults
): {
  positionerProps: Record<string, unknown>;
  restProps: Omit<T, PositionerExtractKeys>;
} {
  const {
    side = defaults?.side,
    align = defaults?.align,
    sideOffset = defaults?.sideOffset,
    alignOffset = defaults?.alignOffset,
    collisionPadding,
    collisionBoundary,
    collisionAvoidance,
    avoidCollisions,
    sticky,
    ...restProps
  } = props;
  const positionerProps: Record<string, unknown> = resolveCollisionAvoidance(
    avoidCollisions,
    collisionAvoidance
  );
  if (side !== undefined) positionerProps.side = side;
  if (align !== undefined) positionerProps.align = align;
  if (sideOffset !== undefined) positionerProps.sideOffset = sideOffset;
  if (alignOffset !== undefined) positionerProps.alignOffset = alignOffset;
  if (collisionPadding !== undefined) positionerProps.collisionPadding = collisionPadding;
  if (collisionBoundary !== undefined) positionerProps.collisionBoundary = collisionBoundary;
  if (sticky !== undefined) positionerProps.sticky = sticky;
  return { positionerProps, restProps };
}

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
  getExtraProps,
  defaultProps,
}: {
  defaultTag: keyof React.JSX.IntrinsicElements;
  render?: BaseUiRenderProp<Props, State> | undefined;
  getDataState: (state: State) => string | undefined;
  getExtraProps?: ((state: State) => Record<string, unknown> | undefined) | undefined;
  defaultProps?: Record<string, unknown> | undefined;
}): BaseUiRenderFn<Props, State> {
  return (props: Props, state: State) => {
    const dataState = getDataState(state);
    const extraStateProps = getExtraProps?.(state);
    const baseWithDefaults = defaultProps
      ? mergeProps(defaultProps, props)
      : { ...props };
    const enriched: Record<string, unknown> = extraStateProps
      ? { ...extraStateProps, ...baseWithDefaults }
      : baseWithDefaults;
    if (dataState !== undefined && enriched["data-state"] === undefined) {
      enriched["data-state"] = dataState;
    }

    if (typeof render === "function") {
      return render(enriched as Props, state);
    }

    if (React.isValidElement(render)) {
      const childProps = (render.props ?? {}) as Record<string, unknown>;
      const merged = mergeProps(enriched, childProps, true);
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
  getExtraProps,
  defaultProps,
}: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  defaultNativeButton?: boolean | undefined;
  defaultTag: keyof React.JSX.IntrinsicElements;
  getDataState: (state: State) => string | undefined;
  getExtraProps?: ((state: State) => Record<string, unknown> | undefined) | undefined;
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
      getExtraProps,
      defaultProps,
    }),
    children: resolved.children,
    ...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {}),
  };
}

export function mergeCssVarStyle<State>(
  style: React.CSSProperties | ((state: State) => React.CSSProperties | undefined) | undefined,
  vars: Record<string, string>
): React.CSSProperties | ((state: State) => React.CSSProperties | undefined) {
  return typeof style === "function"
    ? (state) => ({ ...vars, ...style(state) } as React.CSSProperties)
    : ({ ...vars, ...style } as React.CSSProperties);
}

export function mergeBaseUiClassName<State>(
  baseClass: string,
  className: string | ((state: State) => string | undefined) | undefined
): string | ((state: State) => string | undefined) {
  return typeof className === "function"
    ? (state: State) => cn(baseClass, className(state))
    : cn(baseClass, className);
}

export function wrapBoolChange<Details = unknown>(
  handler?: ((value: boolean, eventDetails?: Details) => void) | undefined
): ((value: boolean, eventDetails: Details) => void) | undefined {
  return wrapValueChange(handler);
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
  E extends React.SyntheticEvent = React.MouseEvent<HTMLButtonElement>,
>({
  onClick,
  ...opts
}: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  onClick?: ((event: E) => void) | undefined;
}) {
  const resolved = resolveBaseUiStateRender<Props, State>({
    ...opts,
    defaultNativeButton: true,
    defaultTag: "button",
    getDataState: openDataState,
  });
  return {
    ...resolved,
    onClick: createPreventableClickHandler(onClick),
  };
}

export function resolveOpenDivRender<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State extends { open: boolean } = { open: boolean },
>({
  asChild,
  render,
  children,
  defaultProps,
}: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  defaultProps?: Record<string, unknown> | undefined;
}): {
  render: BaseUiRenderFn<Props, State>;
  children: React.ReactNode;
} {
  const isSlotted =
    render === undefined &&
    Boolean(asChild) &&
    React.isValidElement(children) &&
    children.type !== React.Fragment;
  return {
    render: createStateRender<Props, State>({
      defaultTag: "div",
      render: isSlotted ? (children as React.ReactElement) : render,
      getDataState: openDataState,
      defaultProps,
    }),
    children: isSlotted ? undefined : children,
  };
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
