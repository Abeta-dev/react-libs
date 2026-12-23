"use client";

import * as React from "react";

import { composeRefs, getElementRef, mergeProps } from "./slot";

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

function inferNativeButton(element: React.ReactElement, fallback: boolean): boolean {
  if (typeof element.type === "string") {
    return element.type === "button";
  }
  const props = element.props as { asChild?: boolean; children?: React.ReactNode } | null | undefined;
  if (props?.asChild && React.isValidElement(props.children) && props.children.type !== React.Fragment) {
    return inferNativeButton(props.children, fallback);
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
 * Wraps a Base UI `render` target so `data-state` (e.g. `"open" | "closed"` or
 * `"checked" | "unchecked"`) is emitted alongside Base UI's native `data-open`,
 * `data-closed`, `data-checked`, `data-side`, and `data-align` attributes.
 * Preserves ref composition, className merging, style merging, and event chaining
 * for both `asChild` ReactElements and Base UI `render` functions.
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

/**
 * Adapts Base UI `(value: boolean, eventDetails) => void` callbacks to
 * Radix-compatible `(value: boolean) => void` callbacks while still forwarding
 * `eventDetails` when the consumer declares a 2-argument handler.
 */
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

/**
 * Adapts Base UI `(value: T, eventDetails) => void` callbacks to
 * Radix-compatible `(value: T) => void` callbacks while still forwarding
 * `eventDetails` when the consumer declares a 2-argument handler.
 */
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

/**
 * Bridges Radix `event.preventDefault()` semantics onto Base UI handlers
 * (such as `Dialog.Close` / `AlertDialog.Close` / `Menu.Item`) that check
 * `event.preventBaseUIHandler()` to cancel default close behavior.
 */
export function preventBaseUiIfDefaultPrevented(event: React.SyntheticEvent): void {
  if (
    event.defaultPrevented &&
    "preventBaseUIHandler" in event &&
    typeof (event as { preventBaseUIHandler?: unknown }).preventBaseUIHandler === "function"
  ) {
    (event as { preventBaseUIHandler: () => void }).preventBaseUIHandler();
  }
}

export function openDataState(state: { open: boolean }): "open" | "closed" {
  return state.open ? "open" : "closed";
}

export function checkedDataState(state: { checked: boolean }): "checked" | "unchecked" {
  return state.checked ? "checked" : "unchecked";
}
