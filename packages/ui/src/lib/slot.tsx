"use client";

import * as React from "react";

type PossibleRef<T> = React.Ref<T> | undefined;

function setRef<T>(ref: PossibleRef<T>, value: T): (() => void) | void {
  if (typeof ref === "function") {
    const cleanup = ref(value);
    if (typeof cleanup === "function") {
      return cleanup;
    }
    return undefined;
  }
  if (ref !== null && ref !== undefined) {
    (ref as React.RefObject<T>).current = value;
  }
  return undefined;
}

/**
 * Composes multiple React refs (callback refs with optional React 19 cleanup
 * functions and ref objects) into a single ref callback.
 */
export function composeRefs<T>(...refs: Array<PossibleRef<T>>): React.RefCallback<T> {
  return (node: T | null) => {
    let hasCleanup = false;
    const cleanups = refs.map((ref) => {
      const cleanup = setRef(ref, node as T);
      if (!hasCleanup && typeof cleanup === "function") {
        hasCleanup = true;
      }
      return cleanup;
    });

    if (hasCleanup) {
      return () => {
        for (let i = 0; i < cleanups.length; i += 1) {
          const cleanup = cleanups.at(i);
          if (typeof cleanup === "function") {
            cleanup();
          } else {
            setRef(refs.at(i), null as T);
          }
        }
      };
    }
    return undefined;
  };
}

/**
 * Memoized wrapper around `composeRefs` for two refs.
 */
export function useComposedRefs<T>(
  refA: PossibleRef<T>,
  refB: PossibleRef<T>
): React.RefCallback<T> {
  return React.useCallback(
    (node: T | null) => composeRefs(refA, refB)(node),
    [refA, refB]
  );
}

/**
 * Reads an element's ref safely across both React 18 and React 19 without
 * triggering React 19's `element.ref` deprecation warning.
 */
function getElementRef(element: React.ReactElement): React.Ref<unknown> | undefined {
  const propsObj = element.props as Record<string, unknown> | null;
  let getter = propsObj
    ? Object.getOwnPropertyDescriptor(propsObj, "ref")?.get
    : undefined;
  let mayWarn = Boolean(
    getter &&
      "isReactWarning" in getter &&
      (getter as { isReactWarning?: boolean }).isReactWarning
  );
  if (mayWarn) {
    return (element as unknown as { ref?: React.Ref<unknown> }).ref;
  }

  getter = Object.getOwnPropertyDescriptor(element, "ref")?.get;
  mayWarn = Boolean(
    getter &&
      "isReactWarning" in getter &&
      (getter as { isReactWarning?: boolean }).isReactWarning
  );
  if (mayWarn) {
    return propsObj?.ref as React.Ref<unknown> | undefined;
  }

  return (propsObj?.ref ??
    (element as unknown as { ref?: React.Ref<unknown> }).ref) as
    | React.Ref<unknown>
    | undefined;
}

const EVENT_HANDLER_RE = /^on[A-Z]/;

function mergeEventHandler(
  slotVal: unknown,
  childVal: unknown
): unknown {
  if (typeof slotVal === "function" && typeof childVal === "function") {
    return (...args: unknown[]) => {
      const result = (childVal as (...a: unknown[]) => unknown)(...args);
      (slotVal as (...a: unknown[]) => unknown)(...args);
      return result;
    };
  }
  if (typeof childVal === "function") {
    return childVal;
  }
  // Preserve slot handler when child explicitly sets handler to undefined
  return slotVal;
}

function mergeProps(
  slotProps: Record<string, unknown>,
  childProps: Record<string, unknown>
): Record<string, unknown> {
  const merged = new Map<string, unknown>(Object.entries(slotProps));
  merged.delete("ref");

  for (const [propName, childPropValue] of Object.entries(childProps)) {
    if (propName === "ref") continue;
    const slotPropValue = merged.get(propName);

    if (EVENT_HANDLER_RE.test(propName)) {
      merged.set(propName, mergeEventHandler(slotPropValue, childPropValue));
    } else if (propName === "style") {
      merged.set(propName, {
        ...(slotPropValue as React.CSSProperties | undefined),
        ...(childPropValue as React.CSSProperties | undefined),
      });
    } else if (propName === "className") {
      const joined = [slotPropValue, childPropValue].filter(Boolean).join(" ");
      merged.set(propName, joined || undefined);
    } else {
      merged.set(propName, childPropValue);
    }
  }

  return Object.fromEntries(merged);
}

const SLOTTABLE_SYMBOL = Symbol.for("abeta.ui.slottable");

export interface SlottableProps {
  children: React.ReactNode;
}

interface SlottableComponent extends React.FC<SlottableProps> {
  __abetaSlottable?: symbol;
}

const Slottable: SlottableComponent = ({ children }) => <>{children}</>;
Slottable.__abetaSlottable = SLOTTABLE_SYMBOL;
Slottable.displayName = "Slottable";

function isSlottable(
  child: React.ReactNode
): child is React.ReactElement<SlottableProps, SlottableComponent> {
  return (
    React.isValidElement(child) &&
    typeof child.type === "function" &&
    "__abetaSlottable" in child.type &&
    (child.type as SlottableComponent).__abetaSlottable === SLOTTABLE_SYMBOL
  );
}

interface SlotCloneProps extends Record<string, unknown> {
  children: React.ReactNode;
}

const SlotClone = React.forwardRef<unknown, SlotCloneProps>(
  ({ children, ...slotProps }, forwardedRef) => {
    if (React.isValidElement(children)) {
      const childRef = getElementRef(children);
      const merged = mergeProps(
        slotProps,
        children.props as Record<string, unknown>
      );
      if (children.type !== React.Fragment) {
        merged.ref = forwardedRef
          ? composeRefs(forwardedRef, childRef)
          : childRef;
      }
      return React.cloneElement(children, merged);
    }

    return React.Children.count(children) > 1 ? React.Children.only(null) : null;
  }
);
SlotClone.displayName = "SlotClone";

export interface SlotProps extends React.HTMLAttributes<HTMLElement> {
  children?: React.ReactNode | undefined;
}

/**
 * Zero-dependency polymorphic Slot component that merges props, className,
 * styles, event handlers, and refs onto its immediate child element.
 */
const Slot = React.forwardRef<HTMLElement, SlotProps>(
  ({ children, ...slotProps }, forwardedRef) => {
    const childrenArray = React.Children.toArray(children);
    const slottable = childrenArray.find(isSlottable);

    if (slottable) {
      const newElement = slottable.props.children;
      const newChildren = childrenArray.map((child) => {
        if (child !== slottable) return child;
        if (React.Children.count(newElement) > 1) {
          return React.Children.only(null);
        }
        return React.isValidElement<{ children?: React.ReactNode }>(newElement)
          ? newElement.props.children
          : null;
      });

      return (
        <SlotClone {...slotProps} ref={forwardedRef}>
          {React.isValidElement(newElement)
            ? React.cloneElement(newElement, undefined, newChildren)
            : null}
        </SlotClone>
      );
    }

    return (
      <SlotClone {...slotProps} ref={forwardedRef}>
        {children}
      </SlotClone>
    );
  }
);
Slot.displayName = "Slot";

export { Slot, Slottable, Slot as Root };
