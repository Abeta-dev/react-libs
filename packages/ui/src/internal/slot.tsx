"use client";

import * as React from "react";

import { cn } from "../lib/utils";

const SLOTTABLE_SYMBOL = Symbol("abeta.slottable");
const EVENT_HANDLER_RE = /^on[A-Z]/;
const BLOCKED_PROP_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type PossibleRef<T> = React.Ref<T> | undefined;
type CleanupFn = () => void;
type GenericEventHandler = (...args: unknown[]) => unknown;

function setRef<T>(ref: PossibleRef<T>, value: T): CleanupFn | void {
  if (typeof ref === "function") {
    const cleanup = ref(value);
    if (typeof cleanup === "function") {
      return cleanup;
    }
    return undefined;
  }
  if (ref !== null && ref !== undefined) {
    (ref as { current: T }).current = value;
  }
  return undefined;
}

function runRefCleanups<T>(
  refs: ReadonlyArray<PossibleRef<T>>,
  cleanups: ReadonlyArray<CleanupFn | void>
): void {
  for (let i = 0; i < cleanups.length; i++) {
    const cleanup = cleanups.at(i);
    if (typeof cleanup === "function") {
      cleanup();
    } else {
      setRef(refs.at(i), null as T);
    }
  }
}

function applyRefs<T>(
  refs: ReadonlyArray<PossibleRef<T>>,
  node: T
): CleanupFn | void {
  let hasCleanup = false;
  const cleanups: Array<CleanupFn | void> = [];

  for (const ref of refs) {
    const cleanup = setRef(ref, node);
    if (node !== null && typeof cleanup === "function") {
      hasCleanup = true;
    }
    cleanups.push(cleanup);
  }

  // React 18 warns if a callback ref returns anything other than undefined;
  // only return a cleanup function when at least one composed ref returned one.
  if (hasCleanup) {
    return () => {
      runRefCleanups(refs, cleanups);
    };
  }
  return undefined;
}

/**
 * Composes multiple React 18/19 refs (callback refs, RefObjects, and React 19
 * ref cleanup return functions) into a single callback ref.
 */
function composeRefs<T>(...refs: Array<PossibleRef<T>>): React.RefCallback<T> {
  return (node: T | null) => applyRefs(refs, node as T);
}

function useComposedRef<T>(
  refA: PossibleRef<T>,
  refB: PossibleRef<T>
): PossibleRef<T> {
  const composed = React.useCallback(
    (node: T | null) => applyRefs([refA, refB], node as T),
    [refA, refB]
  );

  if (refA && refB) {
    return composed;
  }
  return refA ?? refB;
}

function getOwnPropValue(
  obj: Record<string, unknown>,
  key: string
): unknown {
  return Object.getOwnPropertyDescriptor(obj, key)?.value;
}

function isPlainStyleObject(value: unknown): value is React.CSSProperties {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeEventHandlers(
  slotHandler: GenericEventHandler,
  childHandler: GenericEventHandler
): GenericEventHandler {
  return (...args: unknown[]) => {
    const result = childHandler(...args);
    slotHandler(...args);
    return result;
  };
}

function mergeEventProp(slotValue: unknown, childValue: unknown): unknown {
  if (typeof slotValue === "function" && typeof childValue === "function") {
    return mergeEventHandlers(
      slotValue as GenericEventHandler,
      childValue as GenericEventHandler
    );
  }
  return childValue !== undefined ? childValue : slotValue;
}

function mergeStyleProp(slotValue: unknown, childValue: unknown): unknown {
  if (isPlainStyleObject(slotValue) && isPlainStyleObject(childValue)) {
    return { ...slotValue, ...childValue };
  }
  return childValue !== undefined ? childValue : slotValue;
}

function mergeClassNameProp(slotValue: unknown, childValue: unknown): unknown {
  const slotClass = typeof slotValue === "string" ? slotValue : undefined;
  const childClass = typeof childValue === "string" ? childValue : undefined;
  return cn(slotClass, childClass) || undefined;
}

function mergeSingleProp(
  propName: string,
  slotValue: unknown,
  childValue: unknown
): unknown {
  if (EVENT_HANDLER_RE.test(propName)) {
    return mergeEventProp(slotValue, childValue);
  }
  if (propName === "style") {
    return mergeStyleProp(slotValue, childValue);
  }
  if (propName === "className") {
    return mergeClassNameProp(slotValue, childValue);
  }
  return childValue !== undefined ? childValue : slotValue;
}

/**
 * Merges Slot props with child props matching `@radix-ui/react-slot` semantics:
 * - `on*` event handlers chain child first, then slot.
 * - `style` shallow-merges `{ ...slotStyle, ...childStyle }`.
 * - `className` merges cleanly via `cn(slotClassName, childClassName)`.
 * - Other props prefer defined child props over slot props.
 */
function mergeProps(
  slotProps: Record<string, unknown>,
  childProps: Record<string, unknown>
): Record<string, unknown> {
  const keys = new Set<string>([
    ...Object.keys(slotProps),
    ...Object.keys(childProps),
  ]);
  const entries: Array<[string, unknown]> = [];

  for (const propName of keys) {
    if (BLOCKED_PROP_KEYS.has(propName)) continue;
    const slotValue = getOwnPropValue(slotProps, propName);
    const childValue = getOwnPropValue(childProps, propName);
    entries.push([propName, mergeSingleProp(propName, slotValue, childValue)]);
  }

  return Object.fromEntries(entries);
}

function isReactWarningGetter(getter: (() => unknown) | undefined): boolean {
  return Boolean(
    getter &&
      "isReactWarning" in getter &&
      (getter as { isReactWarning?: boolean }).isReactWarning
  );
}

/**
 * Extracts `ref` from a ReactElement without triggering React 18 or React 19
 * dev-mode deprecation warnings.
 */
function getElementRef(
  element: React.ReactElement
): React.Ref<unknown> | undefined {
  const propsObj = element.props as Record<string, unknown> | null | undefined;
  const propsRefGetter = propsObj
    ? Object.getOwnPropertyDescriptor(propsObj, "ref")?.get
    : undefined;
  if (isReactWarningGetter(propsRefGetter)) {
    return (element as unknown as { ref?: React.Ref<unknown> }).ref;
  }

  const elementRefGetter = Object.getOwnPropertyDescriptor(element, "ref")?.get;
  if (isReactWarningGetter(elementRefGetter)) {
    return propsObj?.ref as React.Ref<unknown> | undefined;
  }

  return (
    (propsObj?.ref as React.Ref<unknown> | undefined) ??
    (element as unknown as { ref?: React.Ref<unknown> }).ref
  );
}

export interface SlottableProps {
  children: React.ReactNode;
}

interface SlottableComponent extends React.FC<SlottableProps> {
  __abetaSlottable?: symbol;
}

const Slottable: SlottableComponent = ({ children }) => {
  return <>{children}</>;
};
Slottable.__abetaSlottable = SLOTTABLE_SYMBOL;
Slottable.displayName = "Slottable";

function isSlottable(
  child: React.ReactNode
): child is React.ReactElement<SlottableProps, SlottableComponent> {
  return (
    React.isValidElement(child) &&
    typeof child.type === "function" &&
    (child.type as SlottableComponent).__abetaSlottable === SLOTTABLE_SYMBOL
  );
}

export interface SlotProps extends React.HTMLAttributes<HTMLElement> {
  children?: React.ReactNode | undefined;
}

const SlotClone = React.forwardRef<HTMLElement, SlotProps>(
  ({ children, ...slotProps }, forwardedRef) => {
    const isValidChild =
      React.isValidElement(children) && children.type !== React.Fragment;
    const childRef = isValidChild
      ? (getElementRef(children) as React.Ref<HTMLElement> | undefined)
      : undefined;
    const combinedRef = useComposedRef(forwardedRef, childRef);

    if (!isValidChild) {
      return null;
    }

    const childProps = (children.props ?? {}) as Record<string, unknown>;
    const mergedProps = mergeProps(
      slotProps as Record<string, unknown>,
      childProps
    );

    if (combinedRef) {
      mergedProps.ref = combinedRef;
    }

    return React.cloneElement(
      children as React.ReactElement<Record<string, unknown>>,
      mergedProps
    );
  }
);
SlotClone.displayName = "SlotClone";

const Slot = React.forwardRef<HTMLElement, SlotProps>(
  ({ children, ...slotProps }, forwardedRef) => {
    const childrenArray = React.Children.toArray(children);
    const slottable = childrenArray.find(isSlottable);

    if (slottable) {
      const newElement = slottable.props.children;
      if (
        !React.isValidElement<{ children?: React.ReactNode }>(newElement) ||
        newElement.type === React.Fragment
      ) {
        return null;
      }

      const newChildren = childrenArray.map((child) =>
        child === slottable ? newElement.props.children : child
      );

      return (
        <SlotClone {...slotProps} ref={forwardedRef}>
          {React.cloneElement(newElement, undefined, newChildren)}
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

export {
  Slot,
  Slot as Root,
  Slottable,
  composeRefs,
  getElementRef,
  useComposedRef,
  useComposedRef as useComposedRefs,
  mergeProps,
};
