"use client";

import * as React from "react";

import {
  composeRefs,
  getElementRef,
  mergeProps,
  useComposedRef,
  useIsomorphicLayoutEffect,
} from "./slot-utils";

const SLOTTABLE_SYMBOL = Symbol("abeta.slottable");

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
  useIsomorphicLayoutEffect,
  mergeProps,
};
