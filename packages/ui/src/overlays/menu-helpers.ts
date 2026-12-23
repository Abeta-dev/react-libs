"use client";

import * as React from "react";

import {
  type BaseUiRenderProp,
  checkedDataState,
  createPreventableClickHandler,
  resolveActionBinding,
  resolveBaseUiStateRender,
  wrapBoolChange,
} from "../internal/base-ui-compat";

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
  const handleClick = createPreventableClickHandler(onClick, onSelect);
  const normalizedChecked = checked === "indeterminate" ? false : checked;
  return {
    itemProps: {
      render: resolved.render,
      ...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {}),
      ...(normalizedChecked !== undefined ? { checked: normalizedChecked } : {}),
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
