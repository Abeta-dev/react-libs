"use client";

import * as React from "react";

import { cn } from "../lib/utils";

import {
  type AsChildRenderProps,
  type BaseUiCollisionAvoidance,
  type BaseUiRenderProp,
  type PositionerDefaults,
  checkedDataState,
  createPreventableClickHandler,
  extractPositionerProps,
  mergeCssVarStyle,
  openDataState,
  resolveActionBinding,
  resolveBaseUiStateRender,
  resolveOpenDivRender,
  resolveOpenTriggerRender,
  wrapBoolChange,
  wrapValueChange,
} from "../internal/base-ui-compat";
import {
  type OverlayDismissCompatProps,
  OverlayDismissGuardsContext,
  useOverlayDismissRoot,
  useOverlayPopupCompat,
} from "../internal/base-ui-dismiss";
import { MENU_INDICATOR_SLOT_CLASS } from "./menu-styles";

export {
  type AsChildRenderProps,
  OverlayDismissGuardsContext,
  mergeCssVarStyle,
  resolveOpenDivRender,
  resolveOpenTriggerRender,
  useOverlayDismissRoot,
  wrapBoolChange,
  wrapValueChange,
};

export function mergeBaseUiClassName<State>(
  baseClass: string,
  className: string | ((state: State) => string | undefined) | undefined
): string | ((state: State) => string | undefined) {
  if (typeof className === "function") {
    return (state: State) => cn(baseClass, className(state));
  }
  return cn(baseClass, className);
}

export type MenuPositionerDefaults = PositionerDefaults;

export type MenuPositionerCompatProps<
  P extends {
    side?: unknown;
    align?: unknown;
    sideOffset?: unknown;
    alignOffset?: unknown;
    collisionPadding?: unknown;
    collisionBoundary?: unknown;
    collisionAvoidance?: BaseUiCollisionAvoidance | undefined;
  },
> = Pick<
  P,
  | "side"
  | "align"
  | "sideOffset"
  | "alignOffset"
  | "collisionPadding"
  | "collisionBoundary"
  | "collisionAvoidance"
> & {
  /** Radix-compatible flag disabling collision flipping/shifting when `false`. */
  avoidCollisions?: boolean | undefined;
};

export type MenuContentCompatProps<
  P extends {
    side?: unknown;
    align?: unknown;
    sideOffset?: unknown;
    alignOffset?: unknown;
    collisionPadding?: unknown;
    collisionBoundary?: unknown;
    collisionAvoidance?: BaseUiCollisionAvoidance | undefined;
  },
> = MenuPositionerCompatProps<P> &
  OverlayDismissCompatProps & {
    keepMounted?: boolean | undefined;
    forceMount?: boolean | undefined;
  };

type PositionerPropKeys =
  | "side"
  | "align"
  | "sideOffset"
  | "alignOffset"
  | "collisionPadding"
  | "collisionBoundary"
  | "collisionAvoidance"
  | "avoidCollisions";

type ExtractMenuRenderState<R> =
  R extends BaseUiRenderProp<Record<string, unknown>, infer S>
    ? S extends { open: boolean }
      ? S
      : { open: boolean }
    : { open: boolean };

export function resolveMenuSubContentCompat<
  T extends {
    side?: unknown;
    align?: unknown;
    sideOffset?: unknown;
    alignOffset?: unknown;
    collisionPadding?: unknown;
    collisionBoundary?: unknown;
    collisionAvoidance?: BaseUiCollisionAvoidance | undefined;
    avoidCollisions?: boolean | undefined;
    asChild?: boolean | undefined;
    render?: unknown;
    children?: React.ReactNode;
  },
>(props: T, defaults: MenuPositionerDefaults = { side: "right", align: "start", sideOffset: 4 }) {
  const { positionerProps, restProps } = extractPositionerProps(props, defaults);
  type ResolvedState = ExtractMenuRenderState<NonNullable<T["render"]>>;
  const { asChild, render, children, ...popupProps } = restProps as {
    asChild?: boolean | undefined;
    render?: BaseUiRenderProp<Record<string, unknown>, ResolvedState> | undefined;
    children?: React.ReactNode;
    [key: string]: unknown;
  };
  return {
    positionerProps,
    resolved: resolveOpenDivRender<Record<string, unknown>, ResolvedState>({
      asChild,
      render,
      children,
    }),
    popupProps: popupProps as Omit<T, PositionerPropKeys | "asChild" | "render" | "children">,
  };
}

export function useMenuContentCompat<
  T extends OverlayDismissCompatProps & {
    side?: unknown;
    align?: unknown;
    sideOffset?: unknown;
    alignOffset?: unknown;
    collisionPadding?: unknown;
    collisionBoundary?: unknown;
    collisionAvoidance?: BaseUiCollisionAvoidance | undefined;
    avoidCollisions?: boolean | undefined;
    keepMounted?: boolean | undefined;
    forceMount?: boolean | undefined;
    asChild?: boolean | undefined;
    children?: React.ReactNode;
    render?: unknown;
    initialFocus?: unknown;
    finalFocus?: unknown;
  },
>(
  props: T,
  defaults?: MenuPositionerDefaults,
  defaultProps?: Record<string, unknown>
) {
  const { keepMounted, forceMount, ...withoutMount } = props;
  const { positionerProps, restProps } = extractPositionerProps(withoutMount, defaults);
  const { focusBridge, resolved, popupProps } = useOverlayPopupCompat(restProps, defaultProps);
  return {
    keepMounted: keepMounted ?? forceMount,
    positionerProps,
    focusBridge,
    resolved,
    popupProps,
  };
}

export function resolveSubTriggerBinding<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State extends { open: boolean } = { open: boolean },
>(
  opts: {
    asChild?: boolean | undefined;
    render?: BaseUiRenderProp<Props, State> | undefined;
    children?: React.ReactNode;
    nativeButton?: boolean | undefined;
  },
  trailingIcon: React.ReactNode
) {
  const resolved = resolveBaseUiStateRender<Props, State>({
    ...opts,
    defaultNativeButton: false,
    defaultTag: "div",
    getDataState: openDataState,
  });
  return {
    triggerProps: {
      render: resolved.render,
      ...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {}),
    },
    content: opts.asChild
      ? resolved.children
      : React.createElement(React.Fragment, null, resolved.children, trailingIcon),
  };
}

export function buildMenuChoiceContent(
  asChild: boolean | undefined,
  children: React.ReactNode,
  indicator: React.ReactNode
): React.ReactNode {
  return asChild
    ? children
    : React.createElement(
        React.Fragment,
        null,
        React.createElement("span", { className: MENU_INDICATOR_SLOT_CLASS }, indicator),
        children
      );
}

export function resolveMenuItemBinding<
  Props extends Record<string, unknown> = Record<string, unknown>,
  State = Record<string, unknown>,
  E extends React.SyntheticEvent = React.MouseEvent<HTMLDivElement>,
>(opts: {
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Props, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
  onClick?: ((event: E) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}) {
  return resolveActionBinding<Props, State, E>({ ...opts, defaultNativeButton: false });
}

export function useCheckboxMenuItemBinding<
  State extends { checked: boolean },
  Details,
  E extends React.SyntheticEvent = React.MouseEvent<HTMLDivElement>,
>({
  checked,
  onCheckedChange,
  onClick,
  onSelect,
  asChild,
  render,
  children,
  nativeButton,
}: {
  checked?: boolean | "indeterminate" | undefined;
  onCheckedChange?: ((checked: boolean, eventDetails?: Details) => void) | undefined;
  onClick?: ((event: E) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Record<string, unknown>, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
}) {
  const handleCheckedChange = React.useMemo(
    () => wrapBoolChange(onCheckedChange),
    [onCheckedChange]
  );
  const resolved = resolveBaseUiStateRender<Record<string, unknown>, State>({
    asChild,
    render,
    children,
    nativeButton,
    defaultNativeButton: false,
    defaultTag: "div",
    getDataState: (state) =>
      checked === "indeterminate" ? "indeterminate" : checkedDataState(state),
  });
  const isIndeterminate = checked === "indeterminate";
  const handleClick = createPreventableClickHandler(onClick, onSelect);
  const normalizedChecked = isIndeterminate ? false : checked;
  return {
    isIndeterminate,
    itemProps: {
      render: resolved.render,
      ...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {}),
      ...(normalizedChecked !== undefined ? { checked: normalizedChecked } : {}),
      ...(isIndeterminate ? { "aria-checked": "mixed" as const } : {}),
      ...(handleCheckedChange !== undefined ? { onCheckedChange: handleCheckedChange } : {}),
      onClick: handleClick,
    },
    children: resolved.children,
  };
}

export function resolveRadioMenuItemBinding<
  State extends { checked: boolean },
  E extends React.SyntheticEvent = React.MouseEvent<HTMLDivElement>,
>({
  onClick,
  onSelect,
  asChild,
  render,
  children,
  nativeButton,
}: {
  onClick?: ((event: E) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
  asChild?: boolean | undefined;
  render?: BaseUiRenderProp<Record<string, unknown>, State> | undefined;
  children?: React.ReactNode;
  nativeButton?: boolean | undefined;
}) {
  const resolved = resolveBaseUiStateRender<Record<string, unknown>, State>({
    asChild,
    render,
    children,
    nativeButton,
    defaultNativeButton: false,
    defaultTag: "div",
    getDataState: checkedDataState,
  });
  return {
    itemProps: {
      render: resolved.render,
      ...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {}),
      onClick: createPreventableClickHandler(onClick, onSelect),
    },
    children: resolved.children,
  };
}
